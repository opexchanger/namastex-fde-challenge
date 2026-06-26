import type { DbClient } from "@mastra/pg";

/**
 * The ONE schema source of truth — all DDL for the tables the application owns on the shared pool,
 * applied once at boot (`mastra/index.ts`) before the server serves. Repositories/adapters assume
 * the schema exists and never touch DDL: querying and schema lifecycle are separate concerns (SRP).
 *
 * Why centralized + explicit (not lazy `ensure()` per adapter): one place to read the whole shape,
 * no per-method bootstrap tax on the hot path, no boot-order guessing. `IF NOT EXISTS` keeps it
 * idempotent; the single tx makes the bootstrap all-or-nothing. NOTE: this is create-only — it does
 * NOT evolve columns. A schema change (new/altered column) needs an explicit migration added here.
 *
 * Tables (see spec/reference/storage.md):
 *  - `leads`        — Lead aggregate + flow status/flags. No PII, no prose (R6.2).
 *  - `lead_channel` — C3 address book: leadId → channel address. Channel vocabulary, off `leads`.
 */
export async function migrate(db: DbClient): Promise<void> {
  await db.tx(async (t) => {
    await t.none(`
      CREATE TABLE IF NOT EXISTS leads (
        id                        text PRIMARY KEY,
        status                    text NOT NULL DEFAULT 'collecting',
        age                       text,
        cep                       text,
        car_model                 text,
        car_year                  text,
        quoted_at                 timestamptz,
        quote_figures             jsonb,
        refused_at                timestamptz,
        refused_reason            text,
        invalid_at                timestamptz,
        invalid_reason            text,
        escalated_to_human_at     timestamptz,
        escalated_to_human_reason text,
        updated_at                timestamptz NOT NULL DEFAULT now()
      );
    `);
    // Evolve existing tables (create-only CREATE above won't add columns to a pre-existing `leads`).
    await t.none(`
      ALTER TABLE leads
        ADD COLUMN IF NOT EXISTS quote_figures  jsonb,
        ADD COLUMN IF NOT EXISTS invalid_at     timestamptz,
        ADD COLUMN IF NOT EXISTS invalid_reason text;
    `);
    await t.none(`
      CREATE TABLE IF NOT EXISTS lead_channel (
        lead_id     text PRIMARY KEY,
        instance_id text NOT NULL,
        address     text NOT NULL,
        reply_to    text,
        updated_at  timestamptz NOT NULL DEFAULT now()
      );
    `);
  });
}
