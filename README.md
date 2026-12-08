# n8n-nodes-flowshield

Zero-dependency MIT-licensed n8n Community Node for **FlowShield** — detect silent workflow failures (**Empty Runs** and **AI Polite Refusals**) locally at the edge with strict **Fail-Open** pass-through.

n8n ワークフローのサイレント障害（**空実行 / Empty Run**・**AI の丁寧な拒否応答 / AI Polite Refusal**）をエッジ側でローカル検知し、**Fail-Open パススルー**で本番ワークフローを止めずに監視するゼロ依存コミュニティノードです。

---

## Key Guarantees / 主な特徴

1. **Zero Runtime Dependencies (`dependencies: {}`)**
   - Uses built-in `fetch` and `AbortSignal.timeout` only; built to meet n8n Verified Community Node standards.
   - ランタイム依存パッケージ 0 個（標準 `fetch` + `AbortSignal.timeout` のみ使用）。
2. **Pass-Through Execution / パススルー設計**
   - Returns input items `[items]` completely unmodified so you can drop **FlowShield Monitor** inline after any AI, HTTP, or transform node.
   - 入力アイテム `[items]` を一切変更せずにそのまま下流へ通過させます。
3. **Edge Detection & Zero Raw Payload Transmission / エッジ検知・生データ非送信**
   - Empty-run checks, EN + JA AI refusal presets, and ReDoS-safe custom keyword/regex rules all run inside your n8n worker.
   - Only metadata (`workflowId`, `workflowName`, `executionId`, `nodeName`, `resultType`, `itemCount`, `matchedRule`, `summary`, `checkedAt`) is sent to `POST /api/v1/ingest`. Raw item JSON and user text are **never** transmitted.
   - 空実行検知・日英 AI 拒否プリセット・ReDoS 対策済みカスタムルールをすべて n8n ワーカー内で評価し、メタデータのみ送信します。生 JSON やユーザー本文は一切外部送信しません。
4. **Strict Fail-Open Guarantee / 厳格な Fail-Open 保証**
   - Network failures, non-2xx responses, invalid credentials, or timeouts (`500–10000 ms`, default `3000 ms`) are caught and silenced so your production workflow never fails because of monitoring.
   - 通信障害・タイムアウト・認証情報不備が発生しても例外を握りつぶし、本番ワークフローを中断しません。

---

## Quick Start / クイックスタート

### 1. Install / インストール

In n8n (**Settings → Community Nodes → Install**):

```text
n8n-nodes-flowshield
```

### 2. Configure Credentials / 認証情報の設定

Create a **FlowShield API** (`flowShieldApi`) credential:

- **Base URL**: Your FlowShield endpoint (default: `https://flowshield-app.gajml84460.workers.dev`)
- **Ingest Token**: Bearer token for `/api/v1/ingest`

> **Free Browser-Only JSON Risk Scanner**: Inspect your n8n workflow JSON locally in your browser (zero upload) at [https://flowshield-app.gajml84460.workers.dev/scanner](https://flowshield-app.gajml84460.workers.dev/scanner).

### 3. Add Node / ノードの配置

Insert **FlowShield Monitor** immediately after an AI Agent / LLM / HTTP Request node:

| Parameter | Default | Description |
| --- | --- | --- |
| `Watch Empty Runs` | `true` | Flag 0-item runs or items containing only empty JSON / blank values. |
| `Watch AI Refusals` | `true` | Detect built-in English & Japanese AI polite refusals locally. |
| `Custom Patterns` | `""` | Optional comma- or newline-separated keywords or safe `/regex/i` patterns. |
| `Timeout (ms)` | `3000` | Abort timeout (`500`–`10000` ms) before failing open. |

---

## Development / 開発

```bash
npm install
npm run typecheck
npm run build
```

## License

MIT — see [LICENSE](./LICENSE).
