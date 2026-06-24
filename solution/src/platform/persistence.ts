import { PostgresStore } from '@mastra/pg';

/**
 * Persistencia em autopg (pgserve) — Postgres 18 embarcado, binario nativo, sem docker e sem
 * credenciais (socket unix com trust). Vide spec/architecture.md §3.1.
 *
 * Conexao via socket unix => auth `trust` (zero credenciais). O socket-dir e a porta sao
 * fixados pelo script `pnpm db:up` (scripts/db.mjs); o default abaixo precisa casar com ele.
 * Suba o banco com `pnpm db:up` antes de `pnpm dev`.
 */
export const connectionString =
  process.env.OMNI_PG_URL ??
  'postgresql://postgres@/autoseguro?host=/tmp/pgserve-autoseguro&port=5544';

/**
 * Uma unica instancia (um pool) compartilhada entre o storage do Mastra e a memoria do agente
 * — o mesmo engine autopg serve os dois stores (R7.1).
 */
export const store = new PostgresStore({ id: 'autoseguro-pg', connectionString });
