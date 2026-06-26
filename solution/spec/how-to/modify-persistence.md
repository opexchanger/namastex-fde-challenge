# How to modify persistence and state

You want to add a new database column, change how history is saved, or swap the database.

1. **Understand the Storage map:** Read [Storage Reference](../reference/storage.md) first.
2. **To alter the structured profile (Database):**
   - Update the Domain Entity [lead.ts](../../src/domain/models/lead.ts).
   - Update the Infra Adapter [lead-repository.ts](../../src/infra/pg/lead-repository.ts).
   - Update the schema: add the column/table DDL to [schema.ts](../../src/infra/pg/schema.ts) — the single source of schema truth, applied once at boot. Adapters do **not** carry DDL. NOTE: `migrate()` is create-only (`IF NOT EXISTS`); an `ALTER`/new column on an existing DB needs an explicit migration statement added there.
3. **To alter conversation history:**
   - Do not write manual `saveMessages` in the perception run. History auto-saving is owned by the voice agent run [voice-agent.ts](../../src/infra/llm/voice-agent.ts).
