# How to modify agents

You want to change what the agent perceives or speaks.

1. **Find the right slot:** Look at [Agent Slots](../reference/agent-slots.md). You MUST place your instruction in the correct slot:
   - Persona, product knowledge, behaviour, hard rules → [agents/voice-agent.ts](../../src/infra/llm/agents/voice-agent.ts) (Slot 1). **This is the default home for anything about how the agent acts.**
   - A new piece of *state* the agent should be aware of → expose it on `LeadContext` and render it as a fact in [context-note.ts](../../src/infra/llm/context-note.ts) (Slot 2).
   - Field extraction shape → [schemas/extraction-schema.ts](../../src/infra/llm/schemas/extraction-schema.ts)
2. **Slot 2 is context, not a script.** The per-turn note states WHAT IS TRUE (`status`, `faltam: …`, the figures), never WHAT TO SAY. Don't write lead-facing sentences there — let the agent compose. If you feel the urge to script a turn, the rule belongs in Slot 1 as a principle, or it's an invariant that belongs in code (the use case / `Lead`).
3. **Never add lead-facing prose to code.** The voice agent must generate all text.
4. **Never duplicate instructions.** Persona/rules live once in Slot 1; do not echo them in the Slot 2 note.
5. **Test your change.** Ensure the agent still respects [Domain Rules](../reference/domain-rules.md).
