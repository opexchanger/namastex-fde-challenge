# How to modify ingress, webhooks, or redaction

You want to change how messages arrive, deduplication, or PII masking.

1. **Locate the Channel:** Ingress logic lives in [webhook.ts](../../src/infra/channels/inbound/webhook.ts). This is where fire-and-forget and deduplication happen before the usecase is called.
2. **To alter PII rules:**
   - The redaction logic is a pure platform/utility function in [redact.ts](../../src/platform/redact.ts).
   - Ensure you respect [Domain Rule R6](../reference/domain-rules.md) (Redact at ingress).
   - If adding a new PII type, update the regexes inside [redact.ts](../../src/platform/redact.ts).
