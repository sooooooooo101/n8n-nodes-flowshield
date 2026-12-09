# n8n-nodes-flowshield

Zero-dependency MIT-licensed n8n Community Node for **FlowShield** — detect silent workflow failures (**Empty Runs** and **AI Polite Refusals**) locally at the edge with strict **Fail-Open** pass-through.

## Key Guarantees

1. **Zero Runtime Dependencies (`dependencies: {}`)**
   - Uses built-in `fetch` and `AbortSignal.timeout` only; built to meet n8n Verified Community Node standards.
2. **Pass-Through Execution**
   - Returns input items `[items]` completely unmodified so you can drop **FlowShield Monitor** inline after any AI, HTTP, or transform node.
3. **Edge Detection & Zero Raw Payload Transmission**
   - Empty-run checks, English and Japanese AI refusal presets, and ReDoS-safe custom keyword/regex rules all run locally inside your n8n worker.
   - Only metadata (`workflowId`, `workflowName`, `executionId`, `nodeName`, `resultType`, `itemCount`, `matchedRule`, `summary`, `checkedAt`) is sent to `POST /api/v1/ingest`. Raw item JSON and user text are **never** transmitted.
4. **Strict Fail-Open Guarantee**
   - Network failures, non-2xx responses, invalid credentials, or timeouts (`500–10000 ms`, default `3000 ms`) are caught and silenced so your production workflow never fails because of monitoring.

## Quick Start

### 1. Install

In n8n (**Settings → Community Nodes → Install**):

```text
n8n-nodes-flowshield
```

### 2. Configure Credentials

Create a **FlowShield API** (`flowShieldApi`) credential:

- **Base URL**: Your FlowShield endpoint (default: `https://flowshield-app.gajml84460.workers.dev`)
- **Ingest Token**: Bearer token for `/api/v1/ingest`

### 3. Add Node

Insert **FlowShield Monitor** immediately after an AI Agent / LLM / HTTP Request node:

| Parameter | Default | Description |
| --- | --- | --- |
| `Watch Empty Runs` | `true` | Flag 0-item runs or items containing only empty JSON / blank values. |
| `Watch AI Refusals` | `true` | Detect built-in English and Japanese AI polite refusals locally. |
| `Custom Patterns` | `""` | Optional comma- or newline-separated keywords or safe `/regex/i` patterns. |
| `Timeout (ms)` | `3000` | Abort timeout (`500`–`10000` ms) before failing open. |

### Free Browser-Only JSON Risk Scanner

Audit exported n8n workflow JSONs locally in your browser for hardcoded secrets and silent-failure risks (nothing leaves your machine):
https://flowshield-app.gajml84460.workers.dev/scanner

## Development

```bash
npm install
npm run typecheck
npm run build
```

## License

MIT — see [LICENSE](./LICENSE).
