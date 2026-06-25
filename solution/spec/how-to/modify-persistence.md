# How to modify persistence and state

You want to add a new database column, change how history is saved, or swap the database.

1. **Understand the Storage map:** Read [Storage Reference](../reference/storage.md) first.
2. **To alter the structured profile (Database):**
   - Update the Domain Entity [lead.ts](../../src/domain/models/lead.ts).
   - Update the Infra Adapter [lead-repository.ts](../../src/infra/pg/lead-repository.ts).
3. **To alter conversation history:**
   - Do not write manual `saveMessages` in the perception run. History auto-saving is owned by the voice agent run [voice-agent.ts](../../src/infra/llm/voice-agent.ts).
