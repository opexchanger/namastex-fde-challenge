# How to add or edit a domain rule

You want to add a business invariant or change how the `Lead` behaves.

1. **Find the Aggregate:** Open [lead.ts](../../src/domain/models/lead.ts). All invariants live here as methods (e.g., `canReceiveQuote()`, `mergeData()`).
2. **Do not put business rules in the use case.** The [process-incoming-message.ts](../../src/usecase/process-incoming-message.ts) use case should only orchestrate.
3. **If adding a new state:**
   - Add it to `LeadStatus` in [lead.ts](../../src/domain/models/lead.ts), with the data it carries and the transition method that sets it. The lead's status machine is the single source of truth — there is no separate `Situation` type.
   - Surface whatever the voice needs to know about it on `LeadContext` ([voice-agent.ts](../../src/domain/ports/voice-agent.ts)) and render it as a fact in [context-note.ts](../../src/infra/llm/context-note.ts).
   - Update [glossary.md](../reference/glossary.md) so the vocabulary matches.
4. **Document the rule:** Add it to [Domain Rules](../reference/domain-rules.md) with an `R-number`. Cite the `R-number` in your code comments.
