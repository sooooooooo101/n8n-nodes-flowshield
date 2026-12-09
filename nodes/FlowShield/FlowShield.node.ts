import {
  NodeConnectionTypes,
  type IExecuteFunctions,
  type INodeExecutionData,
  type INodeType,
  type INodeTypeDescription,
} from 'n8n-workflow';
import {
  evaluateItemsAtEdge,
  type EdgeResultType,
} from './edge-detector';

export interface FlowShieldIngestPayload {
  workflowId: string;
  workflowName: string;
  executionId: string;
  nodeName: string;
  resultType: EdgeResultType;
  itemCount: number;
  matchedRule?: string;
  summary: string;
  checkedAt: string;
}

const DEFAULT_TIMEOUT_MS = 3000;
const MIN_TIMEOUT_MS = 500;
const MAX_TIMEOUT_MS = 10000;

function clampTimeoutMs(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return DEFAULT_TIMEOUT_MS;
  }
  return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.round(num)));
}

export class FlowShield implements INodeType {
  description: INodeTypeDescription = {
    displayName: 'FlowShield Monitor',
    name: 'flowShield',
    icon: {
      light: 'file:flowshield.svg',
      dark: 'file:flowshield.dark.svg',
    },
    group: ['transform'],
    version: 1,
    subtitle: '={{$parameter["operation"]}}',
    description:
      'Monitor n8n workflow output at the edge for empty runs and AI polite refusals with Fail-Open pass-through',
    defaults: {
      name: 'FlowShield Monitor',
    },
    usableAsTool: true,
    inputs: [NodeConnectionTypes.Main],
    outputs: [NodeConnectionTypes.Main],
    credentials: [
      {
        name: 'flowShieldApi',
        required: true,
      },
    ],
    properties: [
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        options: [
          {
            name: 'Check Output',
            value: 'check',
            action: 'Check workflow output for silent failures',
            description:
              'Detect empty runs and AI polite refusals at the edge and send metadata to FlowShield',
          },
        ],
        default: 'check',
      },
      {
        displayName: 'Options',
        name: 'options',
        type: 'collection',
        placeholder: 'Add Option',
        default: {},
        options: [
          {
            displayName: 'Custom Patterns',
            name: 'customPatterns',
            type: 'string',
            typeOptions: {
              rows: 4,
            },
            default: '',
            placeholder: 'e.g. cannot process, /policy violation/i',
            description:
              'Optional comma- or newline-separated keywords or ReDoS-safe /regex/i patterns evaluated locally',
          },
          {
            displayName: 'Request Timeout',
            name: 'timeoutMs',
            type: 'number',
            typeOptions: {
              minValue: MIN_TIMEOUT_MS,
              maxValue: MAX_TIMEOUT_MS,
            },
            default: DEFAULT_TIMEOUT_MS,
            description:
              'Maximum time in milliseconds to wait for the FlowShield ingest endpoint before failing open (500–10000 ms)',
          },
          {
            displayName: 'Watch AI Refusals',
            name: 'watchAiRefusal',
            type: 'boolean',
            default: true,
            description:
              'Whether to detect English and Japanese AI polite refusals locally at the edge',
          },
          {
            displayName: 'Watch Empty Runs',
            name: 'watchEmptyRun',
            type: 'boolean',
            default: true,
            description:
              'Whether to flag executions that produce zero items or empty JSON payloads',
          },
        ],
      },
    ],
  };

  async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
    const items = this.getInputData();

    try {
      const options =
        (this.getNodeParameter('options', 0, {}) as Record<string, unknown> | undefined) ??
        {};

      const watchEmptyRun =
        options.watchEmptyRun !== undefined
          ? Boolean(options.watchEmptyRun)
          : Boolean(this.getNodeParameter('watchEmptyRun', 0, true));

      const watchAiRefusal =
        options.watchAiRefusal !== undefined
          ? Boolean(options.watchAiRefusal)
          : Boolean(this.getNodeParameter('watchAiRefusal', 0, true));

      const rawCustomPatterns =
        options.customPatterns !== undefined
          ? options.customPatterns
          : this.getNodeParameter('customPatterns', 0, '');
      const customPatterns =
        typeof rawCustomPatterns === 'string' ? rawCustomPatterns : '';

      const rawTimeout =
        options.timeoutMs !== undefined
          ? options.timeoutMs
          : this.getNodeParameter('timeoutMs', 0, DEFAULT_TIMEOUT_MS);
      const timeoutMs = clampTimeoutMs(rawTimeout);

      const detection = evaluateItemsAtEdge(items, {
        watchEmptyRun,
        watchAiRefusal,
        customPatterns,
      });

      const credentials = await this.getCredentials('flowShieldApi');
      const baseUrl =
        typeof credentials?.baseUrl === 'string'
          ? credentials.baseUrl.trim()
          : '';
      const ingestToken =
        typeof credentials?.ingestToken === 'string'
          ? credentials.ingestToken.trim()
          : '';

      if (
        baseUrl.length > 0 &&
        /^https?:\/\//i.test(baseUrl) &&
        ingestToken.length > 0
      ) {
        const workflow =
          typeof this.getWorkflow === 'function' ? this.getWorkflow() : undefined;
        const node =
          typeof this.getNode === 'function' ? this.getNode() : undefined;
        const executionId =
          typeof this.getExecutionId === 'function'
            ? this.getExecutionId()
            : undefined;

        const payload: FlowShieldIngestPayload = {
          workflowId:
            workflow?.id !== undefined && workflow?.id !== null
              ? String(workflow.id)
              : 'unknown',
          workflowName:
            typeof workflow?.name === 'string' && workflow.name.length > 0
              ? workflow.name
              : 'unknown',
          executionId:
            typeof executionId === 'string' && executionId.length > 0
              ? executionId
              : 'unknown',
          nodeName:
            typeof node?.name === 'string' && node.name.length > 0
              ? node.name
              : 'FlowShield Monitor',
          resultType: detection.resultType,
          itemCount: detection.itemCount,
          matchedRule: detection.matchedRule,
          summary: detection.summary,
          checkedAt: new Date().toISOString(),
        };

        const endpoint = `${baseUrl.replace(/\/+$/, '')}/api/v1/ingest`;
        const signal =
          typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
            ? AbortSignal.timeout(timeoutMs)
            : undefined;

        await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ingestToken}`,
          },
          body: JSON.stringify(payload),
          signal,
        });
      }
    } catch {
      /* Fail-Open: never interrupt production workflow */
    }

    return [items];
  }
}
