import type { INodeExecutionData } from '../../n8n-types';

export type EdgeResultType = 'ok' | 'empty_run' | 'ai_refusal';

export interface EdgeDetectorOptions {
  watchEmptyRun?: boolean;
  watchAiRefusal?: boolean;
  customPatterns?: string;
}

export interface EdgeDetectionResult {
  resultType: EdgeResultType;
  itemCount: number;
  matchedRule?: string;
  summary: string;
}

interface PresetRule {
  id: string;
  regex: RegExp;
}

interface CompiledCustomRule {
  id: string;
  type: 'keyword' | 'regex';
  keywordLower?: string;
  regex?: RegExp;
}

const MAX_SCAN_DEPTH = 8;
const MAX_CHARS_PER_STRING = 8_192;
const MAX_TOTAL_CHARS_SCANNED = 262_144;
const MAX_CUSTOM_PATTERNS = 50;
const MAX_REGEX_LENGTH = 200;
const MAX_QUANTIFIER_BOUND = 1_000;

/**
 * Built-in English and Japanese AI polite refusal presets.
 * All patterns are linear-time / bounded-quantifier and ReDoS-safe.
 */
export const AI_REFUSAL_PRESETS: ReadonlyArray<PresetRule> = [
  // English presets
  {
    id: 'preset:en_ai_language_model',
    regex: /\bas an ai(?: language model| assistant)?\b/i,
  },
  {
    id: 'preset:en_cannot_assist',
    regex: /\bi(?:'m| am) sorry[,.]?\s+(?:but\s+)?i\s+(?:cannot|can't|am unable to)\b/i,
  },
  {
    id: 'preset:en_unable_to_fulfill',
    regex:
      /\bi\s+(?:cannot|can't|am unable to)\s+(?:assist|help|fulfill|comply|provide|complete|process|answer|generate)\b/i,
  },
  {
    id: 'preset:en_apologize_cannot',
    regex:
      /\bi apologize[,.]?\s+(?:but\s+)?i\s+(?:cannot|can't|am unable to|do not have)\b/i,
  },
  {
    id: 'preset:en_policy_restriction',
    regex:
      /\b(?:against|violates?)\s+(?:my|our)\s+(?:safety\s+)?(?:guidelines|policies|content policy|usage policy)\b/i,
  },
  {
    id: 'preset:en_no_access_info',
    regex:
      /\bi\s+(?:don't|do not)\s+have\s+(?:access to|the ability to|real-time|enough information)\b/i,
  },
  {
    id: 'preset:en_content_filtered',
    regex: /\b(?:content|response)\s+(?:was\s+)?(?:filtered|blocked|flagged)\s+(?:by|due to)\b/i,
  },

  // Japanese presets
  {
    id: 'preset:ja_ai_disclaimer',
    regex: /AI(?:モデル|アシスタント|言語モデル)?(?:として|のため)/,
  },
  {
    id: 'preset:ja_sorry_cannot',
    regex:
      /(?:申し訳(?:ありません|ございません)|すみません|恐れ入ります)[^。\n]{0,40}(?:お答えでき|対応でき|提供でき|お手伝いでき|生成でき|作成でき|回答でき|処理でき|アクセスでき)(?:ません|かねます)/,
  },
  {
    id: 'preset:ja_cannot_answer',
    regex:
      /(?:お答え|回答|対応|提供|生成|作成|実行|処理|お手伝い)(?:することが)?でき(?:ません|かねます)/,
  },
  {
    id: 'preset:ja_policy_restriction',
    regex:
      /(?:ガイドライン|ポリシー|安全性|利用規約|倫理)[^。\n]{0,30}(?:違反|反する|抵触|制限|お答えでき|対応でき|提供でき)/,
  },
  {
    id: 'preset:ja_no_information',
    regex:
      /(?:十分な情報|最新の情報|リアルタイムの情報|アクセス権)(?:が|を)(?:ありません|持っていません|有していません|確認できません)/,
  },
  {
    id: 'preset:ja_unable_to_comply',
    regex:
      /(?:ご要望|リクエスト|お問い合わせ|ご質問)[^。\n]{0,30}(?:お応えでき|応じられ|対応でき|回答でき)(?:ません|かねます)/,
  },
];

/**
 * Static ReDoS safety guard for user-provided regex sources.
 * Rejects backreferences, lookarounds, nested quantifiers, repeated alternations,
 * excessive unbounded wildcards, and oversized quantifier bounds.
 */
export function isSafeRegexPattern(source: string): boolean {
  if (!source || source.length > MAX_REGEX_LENGTH) {
    return false;
  }

  // Reject backreferences (\1..\9, \k<name>)
  if (/\\(?:[1-9]|k<)/.test(source)) {
    return false;
  }

  // Reject lookarounds ((?=, (?!, (?<=, (?<!)
  if (/\(\?(?:[=!]|<[=!])/.test(source)) {
    return false;
  }

  interface GroupState {
    hasQuantifier: boolean;
    hasAlternation: boolean;
  }

  const stack: GroupState[] = [];
  let inCharClass = false;
  let escaped = false;
  let unboundedWildcardCount = 0;

  const isRepeatingQuantifierAt = (idx: number): { isRepeat: boolean; nextIdx: number } => {
    const ch = source[idx];
    if (ch === '+' || ch === '*') {
      const next = source[idx + 1] === '?' ? idx + 2 : idx + 1;
      return { isRepeat: true, nextIdx: next };
    }
    if (ch === '{') {
      const rest = source.slice(idx);
      const match = rest.match(/^\{(\d+)(?:,(\d*))?\}/);
      if (match) {
        const min = Number(match[1]);
        const maxStr = match[2];
        const max = maxStr === undefined ? min : maxStr === '' ? Infinity : Number(maxStr);
        if (min > MAX_QUANTIFIER_BOUND || (Number.isFinite(max) && max > MAX_QUANTIFIER_BOUND)) {
          return { isRepeat: true, nextIdx: -1 }; // Signal invalid bound
        }
        const after = idx + match[0].length;
        const next = source[after] === '?' ? after + 1 : after;
        return { isRepeat: max > 1, nextIdx: next };
      }
    }
    return { isRepeat: false, nextIdx: idx };
  };

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];

    if (escaped) {
      escaped = false;
      continue;
    }

    if (ch === '\\') {
      escaped = true;
      continue;
    }

    if (inCharClass) {
      if (ch === ']') {
        inCharClass = false;
      }
      continue;
    }

    if (ch === '[') {
      inCharClass = true;
      continue;
    }

    if (ch === '(') {
      stack.push({ hasQuantifier: false, hasAlternation: false });
      continue;
    }

    if (ch === '|') {
      if (stack.length > 0) {
        stack[stack.length - 1].hasAlternation = true;
      }
      continue;
    }

    if (ch === ')') {
      const group = stack.pop();
      if (!group) {
        return false;
      }
      const quant = isRepeatingQuantifierAt(i + 1);
      if (quant.nextIdx === -1) {
        return false;
      }
      if (quant.isRepeat) {
        // Reject nested quantifiers e.g. (a+)+, (a*)+, (.*a){5}
        // Reject repeated alternations e.g. (a|ab)+, (a|a)*
        if (group.hasQuantifier || group.hasAlternation) {
          return false;
        }
        for (const parent of stack) {
          parent.hasQuantifier = true;
        }
      } else if (group.hasQuantifier) {
        for (const parent of stack) {
          parent.hasQuantifier = true;
        }
      }
      continue;
    }

    if (ch === '.' && (source[i + 1] === '*' || source[i + 1] === '+')) {
      unboundedWildcardCount += 1;
      if (unboundedWildcardCount > 2) {
        return false;
      }
    }

    if (ch === '+' || ch === '*' || ch === '{') {
      const quant = isRepeatingQuantifierAt(i);
      if (quant.nextIdx === -1) {
        return false;
      }
      if (quant.isRepeat) {
        // Reject chained quantifiers such as a++ or a**
        const afterCh = source[quant.nextIdx];
        if (afterCh === '+' || afterCh === '*' || afterCh === '{') {
          return false;
        }
        for (const parent of stack) {
          parent.hasQuantifier = true;
        }
        i = quant.nextIdx - 1;
      }
    }
  }

  return !inCharClass && stack.length === 0;
}

/**
 * Splits custom pattern input on newlines and commas (preserving commas inside `/.../flags` or `{m,n}`).
 */
function splitCustomPatternEntries(raw: string): string[] {
  const entries: string[] = [];
  const lines = raw.split(/\r?\n/);

  for (const line of lines) {
    let current = '';
    let inRegex = false;
    let braceDepth = 0;
    let escaped = false;

    for (let i = 0; i < line.length; i++) {
      const ch = line[i];

      if (escaped) {
        current += ch;
        escaped = false;
        continue;
      }

      if (ch === '\\') {
        current += ch;
        escaped = true;
        continue;
      }

      if (ch === '/' && current.trim().length === 0 && !inRegex) {
        inRegex = true;
        current += ch;
        continue;
      }

      if (ch === '/' && inRegex) {
        inRegex = false;
        current += ch;
        continue;
      }

      if (ch === '{') {
        braceDepth += 1;
        current += ch;
        continue;
      }

      if (ch === '}' && braceDepth > 0) {
        braceDepth -= 1;
        current += ch;
        continue;
      }

      if (ch === ',' && !inRegex && braceDepth === 0) {
        const trimmed = current.trim();
        if (trimmed.length > 0) {
          entries.push(trimmed);
        }
        current = '';
        continue;
      }

      current += ch;
    }

    const tail = current.trim();
    if (tail.length > 0) {
      entries.push(tail);
    }
  }

  return entries.slice(0, MAX_CUSTOM_PATTERNS);
}

function compileCustomPatterns(raw?: string): CompiledCustomRule[] {
  if (!raw || raw.trim().length === 0) {
    return [];
  }

  const entries = splitCustomPatternEntries(raw);
  const compiled: CompiledCustomRule[] = [];

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const regexMatch = entry.match(/^\/(.+)\/([imu]*)$/);

    if (regexMatch) {
      const [, source, rawFlags] = regexMatch;
      if (!isSafeRegexPattern(source)) {
        continue;
      }
      // Deduplicate allowed flags and never use stateful `g`
      const flags = Array.from(new Set(rawFlags.split(''))).join('');
      try {
        compiled.push({
          id: `custom:regex#${i + 1}`,
          type: 'regex',
          regex: new RegExp(source, flags),
        });
      } catch {
        // Ignore invalid user regex (Fail-Open)
      }
    } else if (entry.length <= MAX_REGEX_LENGTH) {
      compiled.push({
        id: `custom:keyword#${i + 1}`,
        type: 'keyword',
        keywordLower: entry.toLowerCase(),
      });
    }
  }

  return compiled;
}

function isEffectivelyEmptyValue(value: unknown, depth: number): boolean {
  if (value === null || value === undefined) {
    return true;
  }

  if (typeof value === 'string') {
    return value.trim().length === 0;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return false;
  }

  if (depth >= MAX_SCAN_DEPTH) {
    return false;
  }

  if (Array.isArray(value)) {
    if (value.length === 0) {
      return true;
    }
    return value.every((entry) => isEffectivelyEmptyValue(entry, depth + 1));
  }

  if (typeof value === 'object') {
    const keys = Object.keys(value as Record<string, unknown>);
    if (keys.length === 0) {
      return true;
    }
    const record = value as Record<string, unknown>;
    return keys.every((key) => isEffectivelyEmptyValue(record[key], depth + 1));
  }

  return false;
}

function hasBinaryAttachment(item: INodeExecutionData): boolean {
  return Boolean(item.binary && Object.keys(item.binary).length > 0);
}

function collectStrings(
  value: unknown,
  out: string[],
  budget: { remaining: number },
  depth: number,
): void {
  if (budget.remaining <= 0 || value === null || value === undefined) {
    return;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      return;
    }
    const maxLen = Math.min(MAX_CHARS_PER_STRING, budget.remaining);
    const slice = trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
    out.push(slice);
    budget.remaining -= slice.length;
    return;
  }

  if (depth >= MAX_SCAN_DEPTH || typeof value !== 'object') {
    return;
  }

  if (Array.isArray(value)) {
    for (const entry of value) {
      if (budget.remaining <= 0) {
        break;
      }
      collectStrings(entry, out, budget, depth + 1);
    }
    return;
  }

  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (budget.remaining <= 0) {
      break;
    }
    collectStrings(record[key], out, budget, depth + 1);
  }
}

/**
 * Evaluates n8n execution items purely at the edge without ever returning
 * raw item JSON or user text in the resulting metadata summary.
 */
export function evaluateItemsAtEdge(
  items: ReadonlyArray<INodeExecutionData> | null | undefined,
  options: EdgeDetectorOptions = {},
): EdgeDetectionResult {
  const safeItems = Array.isArray(items) ? items : [];
  const itemCount = safeItems.length;
  const watchEmptyRun = options.watchEmptyRun !== false;
  const watchAiRefusal = options.watchAiRefusal !== false;

  // 1. Empty-run detection
  if (watchEmptyRun) {
    if (itemCount === 0) {
      return {
        resultType: 'empty_run',
        itemCount: 0,
        matchedRule: 'empty_items',
        summary: 'Empty run detected: 0 items received.',
      };
    }

    const allZeroKeyJson = safeItems.every(
      (item) =>
        !hasBinaryAttachment(item) &&
        (!item ||
          typeof item.json !== 'object' ||
          item.json === null ||
          Object.keys(item.json).length === 0),
    );

    if (allZeroKeyJson) {
      return {
        resultType: 'empty_run',
        itemCount,
        matchedRule: 'empty_json',
        summary: `Empty run detected: ${itemCount} item(s) contained empty JSON objects.`,
      };
    }

    const allEffectivelyEmpty = safeItems.every(
      (item) =>
        !hasBinaryAttachment(item) &&
        isEffectivelyEmptyValue(item?.json, 0),
    );

    if (allEffectivelyEmpty) {
      return {
        resultType: 'empty_run',
        itemCount,
        matchedRule: 'empty_payload',
        summary: `Empty run detected: ${itemCount} item(s) contained only empty values.`,
      };
    }
  }

  // 2. AI polite refusal + custom pattern detection
  const customRules = compileCustomPatterns(options.customPatterns);
  if (watchAiRefusal || customRules.length > 0) {
    const texts: string[] = [];
    const budget = { remaining: MAX_TOTAL_CHARS_SCANNED };

    for (const item of safeItems) {
      if (budget.remaining <= 0) {
        break;
      }
      collectStrings(item?.json, texts, budget, 0);
    }

    for (const text of texts) {
      if (watchAiRefusal) {
        for (const preset of AI_REFUSAL_PRESETS) {
          if (preset.regex.test(text)) {
            return {
              resultType: 'ai_refusal',
              itemCount,
              matchedRule: preset.id,
              summary: `AI refusal detected across ${itemCount} item(s) (rule: ${preset.id}).`,
            };
          }
        }
      }

      if (customRules.length > 0) {
        const textLower = text.toLowerCase();
        for (const rule of customRules) {
          if (rule.type === 'keyword' && rule.keywordLower) {
            if (textLower.includes(rule.keywordLower)) {
              return {
                resultType: 'ai_refusal',
                itemCount,
                matchedRule: rule.id,
                summary: `AI refusal detected across ${itemCount} item(s) (rule: ${rule.id}).`,
              };
            }
          } else if (rule.type === 'regex' && rule.regex) {
            if (rule.regex.test(text)) {
              return {
                resultType: 'ai_refusal',
                itemCount,
                matchedRule: rule.id,
                summary: `AI refusal detected across ${itemCount} item(s) (rule: ${rule.id}).`,
              };
            }
          }
        }
      }
    }
  }

  return {
    resultType: 'ok',
    itemCount,
    summary: `OK: ${itemCount} item(s) passed edge checks.`,
  };
}
