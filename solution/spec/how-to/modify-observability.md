# How to modify observability and tracing

You want to add new logs, change the trace format, or alter the ops handoff payload.

1. **Locate the Trace:** Tracing appends one JSON object per event to a JSONL file. The core —
   `TraceRecord`, `trace()`, PII redaction, `LOG_DIR` — lives in [trace.ts](../../src/infra/trace.ts).
   See also the [Storage Reference](../reference/storage.md).

2. **The `kind` union.** Every record has a `kind`: `message` (inbound/outbound bubble), `quote`
   (a /quote resolution), `handoff` (operator notification), `error`, or `turn` (one record per
   lead-facing reply — see below). Adding an event type means extending the union in
   [trace.ts](../../src/infra/trace.ts) and updating this list.

3. **Correlation model (`traceId`).** `traceId` originates on the inbound omni webhook
   ([webhook.ts](../../src/infra/messaging/inbound/webhook.ts)) and is threaded end-to-end through the
   use case ([process-incoming-message.ts](../../src/usecase/process-incoming-message.ts)) into the
   adapters, so EVERY trace a turn emits carries it: the outbound send and operator handoff
   ([omni-messaging-gateway.ts](../../src/infra/messaging/outbound/omni-messaging-gateway.ts)), the
   quote resolution ([quote-client.ts](../../src/infra/quote/quote-client.ts)), and a perception
   error ([perception-agent.ts](../../src/infra/llm/perception-agent.ts)). The domain ports
   (`MessagingGateway`, `QuoteGateway`, `PerceptionAgent`) carry it as an optional `traceId?: string`
   param — plain data, no infra import. **An outbound with NO `traceId` = not driven by a fresh
   inbound = orphan = bug signal.**

4. **The `turn` record (what state a reply acted on).** Immediately before each lead-facing reply,
   `processIncomingMessage` emits a `turn` record via `traceTurn(...)` capturing: `traceId`, `chatId`,
   `statusAtLoad` (lead status at LOAD time, before any transition this turn applies), `status`
   (post-transition), `missing`, which `extractedFields` perception returned this turn, and the
   rendered `LeadContext` `note` the voice reads. This makes turn overlap self-evident: a `turn`
   record with `statusAtLoad=collecting` landing after a `quoted` record for the same chat means a
   turn acted on a stale lead snapshot. The note is built from non-PII facts (status/age/cep/model);
   never add CPF/email/phone/placa to it.

5. **To log new events:** add the `trace({ kind, traceId, chatId, ... })` call at the decision point.
   Thread the turn's `traceId` so the new event correlates. Free-text fields named `text` are
   re-redacted by `trace()`; any OTHER free text you log must already be PII-free or routed through
   `redact` yourself.

6. **To modify Ops Handoff:** the operator payload is mapped in
   [omni-messaging-gateway.ts](../../src/infra/messaging/outbound/omni-messaging-gateway.ts)
   (`notifyOperator` / `caseLine`). Ops-facing text is exempt from the "LLM writes all text" rule —
   code CAN generate ops summaries (non-PII fields only).
