# Agent Slots Reference

The LLM is a stateless function with two roles: **Voice** (speaks) and **Perception** (extracts).

## Voice Agent Slots
- **Slot 1 (Base System):** [agents/voice-agent.ts](../../src/infra/llm/agents/voice-agent.ts) (`voiceAgent`). The rich, stable core: persona, product knowledge (the four mandatory quote fields), hard rules, and how to read the per-turn state note. This is where behaviour lives.
- **Slot 2 (Per-call System):** [context-note.ts](../../src/infra/llm/context-note.ts) (`buildContextNote`). A compact **state note** built from the `LeadContext` — facts the agent can't see on its own (status + data), NOT a script. Adds to Slot 1, does NOT replace. The agent decides what to say.
- **Slot 5 (User Turn):** The lead's message.

## Perception Agent Slots
- **Slot 1 (Base System):** [agents/perception-agent.ts](../../src/infra/llm/agents/perception-agent.ts) (`perceptionAgent`). Extraction task, `needsHuman` policy.
- **Schema Hints:** [schemas/extraction-schema.ts](../../src/infra/llm/schemas/extraction-schema.ts). Field shapes only (no flow policy).
- **Slot 5 (User Turn):** Lead's message.

## Read/Write Model
- Both read `lastMessages` from Mastra Memory.
- **Voice** auto-saves to memory (the sole writer; redacts before persist via the output processor, R6.3).
- **Perception** is `readOnly` (never saves) — so it carries no output processor.
