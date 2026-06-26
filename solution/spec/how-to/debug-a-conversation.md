# How to debug a conversation

A reply looks wrong and you need to know why. Two sources, both keyed by `chatId` (the leadId) and
`traceId` (the inbound turn).

1. **The trace** — append-only JSONL, one event per line. Live file lands in `logs/trace.jsonl`
   relative to the dev process cwd (recent `mastra dev` runs: `src/mastra/public/logs/trace.jsonl`;
   `LOG_DIR` overrides — [trace.ts](../../src/infra/trace.ts)). Filter one chat, read by `ts`:

   ```
   jq -c 'select(.chatId=="<leadId>")' trace.jsonl
   ```

   Each line has a `kind` (`message` / `quote` / `handoff` / `error` / `turn`) — see
   [storage map](../reference/storage.md) and [the schema](./modify-observability.md). A `turn`
   record precedes every reply and shows the state it acted on.

2. **Bug signals in the trace:**
   - **Orphan outbound** — a `message`/`outbound` with no `traceId`: not driven by a fresh inbound.
   - **One inbound → two outbounds** with no inbound between: turn overlap.
   - **`statusAtLoad` regression** — a `turn` with `statusAtLoad=collecting` landing *after* a
     `quoted` turn for the same chat: it ran on a stale lead snapshot.

3. **LLM spans (tokens, latency, tool calls, model errors)** — Mastra AI tracing, wired in
   [index.ts](../../src/mastra/index.ts). View in Mastra Studio (`pnpm dev` → http://localhost:4111).
   Not yet correlated to the app `traceId` — Studio and the JSONL trace are read side by side.
