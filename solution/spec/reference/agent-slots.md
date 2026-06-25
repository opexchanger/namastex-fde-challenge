# Agent Slots Reference

The LLM is a stateless function with two roles: **Voice** (speaks) and **Perception** (extracts).

## Voice Agent Slots
- **Slot 1 (Base System):** [agents.ts](../../src/infra/llm/agents.ts) (`voiceAgent`). Fixed persona, hard rules.
- **Slot 2 (Per-call System):** [situations.ts](../../src/infra/llm/situations.ts). The computed `situation` context (adds to Slot 1, does NOT replace).
- **Slot 5 (User Turn):** The lead's message.

## Perception Agent Slots
- **Slot 1 (Base System):** [agents.ts](../../src/infra/llm/agents.ts) (`extractionAgent`). Extraction task, `needsHuman` policy.
- **Schema Hints:** [extraction-schema.ts](../../src/infra/llm/extraction-schema.ts). Field shapes only (no flow policy).
- **Slot 5 (User Turn):** Lead's message.

## Read/Write Model
- Both read `lastMessages` from Mastra Memory.
- **Voice** auto-saves to memory.
- **Perception** is `readOnly` (never saves).
