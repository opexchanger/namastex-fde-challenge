# How to add or edit a domain rule

You want to add a business invariant or change how the `Lead` behaves.

1. **Find the Aggregate:** Open [lead.ts](../../src/domain/models/lead.ts). All invariants live here as methods (e.g., `canReceiveQuote()`, `mergeData()`).
2. **Do not put business rules in the use case.** The [process-incoming-message.ts](../../src/usecase/process-incoming-message.ts) use case should only orchestrate.
3. **If adding a new state or situation:**
   - Update `LeadStatus` in [lead.ts](../../src/domain/models/lead.ts) or `Situation` in [situation.ts](../../src/domain/models/situation.ts).
   - Update [glossary.md](../reference/glossary.md) so the vocabulary matches.
4. **Document the rule:** Add it to [Domain Rules](../reference/domain-rules.md) with an `R-number`. Cite the `R-number` in your code comments.
