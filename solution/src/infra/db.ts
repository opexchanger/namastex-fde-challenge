import type { DbClient } from "@mastra/pg";
import { PoolAdapter } from "@mastra/pg";
import { Pool } from "pg";
import { loadPlatformConfig } from "../config";

/**
 * The application's Postgres connection — the ONE pool, owned here. Everything that touches the
 * database derives from this module: the domain repositories/adapters query `db`, and the Mastra
 * storage (persistence.ts) is constructed FROM `pool` as a consumer. Ownership flows pool → Mastra,
 * never the reverse (repos must not reach through a vendor object to borrow its pool).
 *
 * Engine: autopg (pgserve) — Postgres 18 embarcado, binario nativo, sem docker e sem credenciais
 * (socket unix com trust). Vide spec/architecture.md §3.1. O socket-dir e a porta sao fixados pelo
 * script `pnpm db:up` (scripts/db.mjs); o default da URL precisa casar com ele. Suba o banco com
 * `pnpm db:up` antes de `pnpm dev`.
 *
 * Singleton de import-time: roda ANTES do entrypoint validar a config completa. Por isso a URL (+
 * default) vem de `loadPlatformConfig()` — um parse de subconjunto que nunca lanca (sem campos
 * obrigatorios), mantendo a config como fonte unica dos defaults sem acoplar este import ao
 * `OPENAI_API_KEY` obrigatorio. A validacao fail-fast completa segue no entrypoint.
 */
export const connectionString = loadPlatformConfig().DATABASE_URL;

/** The single shared pool. */
export const pool = new Pool({ connectionString });

/**
 * Query client over `pool` (none/oneOrNone/manyOrNone/tx). The repositories and channel adapters
 * depend on THIS, not on the Mastra store — same pool, no reach-through.
 */
export const db: DbClient = new PoolAdapter(pool);
