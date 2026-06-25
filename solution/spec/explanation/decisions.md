# Architecture Decisions

Why the system is built this way. You do not need to read this to make changes to the code.

## 1. Why backend orchestrates (not agent-with-tools)
The flow is a **state machine in the backend**. The LLM is a component *inside* the pipeline, not the maestro. It does two things only: **perceive** and **speak**.
Why: The rubric's hardest axes are "what happens when /quote fails" and "is the handoff criterion defensável." An autonomous agent mitigates those by prompt. This design keeps them **structural where it counts** — the handoff is a code branch the model cannot skip, and the price reaches the lead only when `status=quoted`.

## 2. Why structured extraction, not prose
Every flow decision — gate, branch, handoff, quote call — is code reading structured fields (`perceive`). The model *flags and phrases*; it never *decides*.

## 3. Why Mastra & Autopg
- **Mastra:** gives the LLM-run primitive + Memory (history) out of the box. Both runs go `readOnly`, so the code owns thread writes.
- **Autopg:** One engine for both Memory + flow store. Zero-config local dev. Nothing sensitive lives at rest (history is redacted).

## 4. Why fire-and-forget
omni is configured in async mode — it POSTs the webhook and returns 200 immediately. Processing runs as an unawaited async function because LLM + retrying quote can exceed a sync round-trip.
