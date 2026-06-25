# Storage & Persistence Map

The project uses three distinct storage mechanisms for three distinct concerns:

| Concern | Engine / Location | Purpose & Rules | Code Entrypoints |
|---------|-------------------|-----------------|------------------|
| **Conversation History** | Mastra Memory on Autopg (`@mastra/pg`) | Holds the context for LLM runs. **Redacted** (no PII). Written exclusively by the Voice agent; Perception runs read-only. | [persistence.ts](../../src/platform/persistence.ts) & [agents.ts](../../src/infra/llm/agents.ts#L20-L23) |
| **Lead Profile & Status (State)** | Autopg (Embedded Postgres 18) | The structured data (`Lead` aggregate + `status`). Read by code for gating and branching. **No prose, no PII**. | [lead-repository.ts](../../src/infra/pg/lead-repository.ts) & [lead.ts](../../src/domain/models/lead.ts) |
| **Audit Trace** | Append-only `JSONL` file | The deliverable log of the run. Correlated by `traceId` + `chatId`. **Redacted**. | [trace.ts](../../src/platform/trace.ts) |

Nothing sensitive lives at rest. `autopg` is a zero-config local Postgres engine without external docker dependencies.
