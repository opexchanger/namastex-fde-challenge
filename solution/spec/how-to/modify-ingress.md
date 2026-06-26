# How to modify ingress, webhooks, or redaction

You want to change how messages arrive, deduplication, or PII masking.

1. **Locate the Channel:** Ingress logic lives in [webhook.ts](../../src/infra/messaging/inbound/webhook.ts). This is where fire-and-forget, deduplication, and per-lead serialization happen before the usecase is called.
2. **To alter PII rules:**
   - The redaction logic is a pure platform/utility function in [redact.ts](../../src/platform/redact.ts).
   - Ensure you respect [Domain Rule R6](../reference/domain-rules.md) (Redact at ingress).
   - If adding a new PII type, update the regexes inside [redact.ts](../../src/platform/redact.ts).
3. **Per-lead serialization (R9):**
   - Turns are serialized per-lead at the webhook layer via [serial-by-key.ts](../../src/infra/serial-by-key.ts).
   - The `enqueue(leadId, task)` call in [webhook.ts](../../src/infra/messaging/inbound/webhook.ts) ensures one turn at a time per chat. The ACK (202) is still immediate — only the background processing is serialized.
   - In-memory only — known boundaries: no crash durability, no cross-instance serialization.
   - If you need durability or multi-instance support, replace the in-memory lane with a DB-backed queue + worker pattern.
