# How to modify the conversation flow

You want to change the pipeline, state machine, or handoff logic.

1. **Understand the Pipeline:** Read [Architecture & Pipeline Reference](../reference/architecture.md).
2. **Locate the Orchestrator:** The flow lives entirely in [process-incoming-message.ts](../../src/usecase/process-incoming-message.ts).
3. **To add a deterministic branch:**
   - Add the condition before the LLM calls (if it's a front-guard like media/concurrency).
   - Or add it after the perception run if it relies on extracted data.
4. **To change state transitions:**
   - Do it inside the `Lead` aggregate in [lead.ts](../../src/domain/models/lead.ts), not in the use case.
