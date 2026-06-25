# Storage & Persistence Map

## The connection

One pool, owned by [db.ts](../../src/platform/db.ts) — **the application's database handle**. Everything that touches Postgres derives from it: the domain repositories/adapters query `db` directly, and the Mastra store ([persistence.ts](../../src/platform/persistence.ts)) is built as a *consumer* of the same `pool` (it does NOT own it). Ownership flows pool → Mastra, never the reverse — adapters must not reach through a vendor object to borrow its pool. `autopg` (pgserve) is a zero-config embedded Postgres 18, no docker.

## The concerns

| Concern | Engine / Location | Purpose & Rules | Code Entrypoints |
|---------|-------------------|-----------------|------------------|
| **Conversation History** | Mastra Memory on the shared pool (`@mastra/pg`) | Holds the context for LLM runs. **Redacted** (no PII). Written exclusively by the Voice agent; Perception runs read-only. | [persistence.ts](../../src/platform/persistence.ts) & [agents.ts](../../src/infra/llm/agents.ts#L20-L23) |
| **Lead Profile & Status (State)** | `leads` table on the shared pool | The structured data (`Lead` aggregate + `status`). Read by code for gating and branching. **No prose, no PII** (R6.2). | [lead-repository.ts](../../src/infra/pg/lead-repository.ts) & [lead.ts](../../src/domain/models/lead.ts) |
| **Inbound Buffer** | `inbound_buffer` table on the shared pool | R9 — messages arriving mid-quote, drained in arrival order once the quote resolves. **Redacted**. | [inbound-buffer.ts](../../src/infra/pg/inbound-buffer.ts) |
| **Channel Address Book** | `lead_channel` table on the shared pool | C3 — maps domain `leadId` → channel address (JID + instance + replyTo) so the gateway can reach the lead. **Channel vocabulary, kept off the domain `leads` table** (R6.2). NOT a domain port: written by the inbound webhook, read by the outbound gateway. | [channel-address-book.ts](../../src/infra/channels/outbound/channel-address-book.ts) |
| **Audit Trace** | Append-only `JSONL` file | The deliverable log of the run. Correlated by `traceId` + `chatId`. **Redacted**. | [trace.ts](../../src/platform/trace.ts) |

Nothing sensitive lives at rest.
