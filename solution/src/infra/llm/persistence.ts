import { Memory } from "@mastra/memory";
import { PostgresStore } from "@mastra/pg";
import { pool } from "../db";

/**
 * Mastra's storage backend — a CONSUMER of the shared pool (./db owns it). This serves only the
 * framework: the Mastra `storage` slot (src/mastra/index.ts) and the agent conversation Memory
 * (src/infra/llm/agents.ts). It is NOT the application's database handle — domain repositories
 * query `db` from ./db directly. Both ride the same autopg engine / one pool (R7.1).
 *
 * Passing a pre-built `pool` (instead of a connectionString) makes the sharing explicit and keeps
 * Mastra from opening a second connection. `store.close()` will NOT close this pool — ./db owns it.
 */
export const store = new PostgresStore({
  id: "autoseguro-pg",
  pool,
});

export const conversationMemory = new Memory({
  storage: store,
  options: { lastMessages: 12 },
});
