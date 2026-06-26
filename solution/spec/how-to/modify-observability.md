# How to modify observability and tracing

You want to add new logs, change the trace format, or alter the ops handoff payload.

1. **Locate the Trace:** Tracing is handled by appending to a JSONL file. See [Storage Reference](../reference/storage.md).
2. **To log new events:** Update the trace calls inside the usecase [process-incoming-message.ts](../../src/usecase/process-incoming-message.ts).
3. **To modify Ops Handoff:**
   - The payload sent to human operators is mapped in [messaging-gateway.ts](../../src/infra/channels/outbound/messaging-gateway.ts).
   - Remember that ops-facing text is exempt from the "LLM writes all text" rule. Code CAN generate ops summaries.
