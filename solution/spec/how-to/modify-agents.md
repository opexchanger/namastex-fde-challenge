# How to modify agents

You want to change what the agent perceives or speaks.

1. **Find the right slot:** Look at [Agent Slots](../reference/agent-slots.md). You MUST place your instruction in the correct slot:
   - Fixed personality/rules → [agents.ts](../../src/infra/llm/agents.ts) (Slot 1)
   - Situational context → [situations.ts](../../src/infra/llm/situations.ts) (Slot 2)
   - Field extraction shape → [extraction-schema.ts](../../src/infra/llm/extraction-schema.ts)
2. **Never add lead-facing prose to code.** The voice agent must generate all text.
3. **Never duplicate instructions.** Do not put the same rule in Slot 1 and Slot 2.
4. **Test your change.** Ensure the agent still respects [Domain Rules](../reference/domain-rules.md).
