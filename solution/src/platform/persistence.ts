import { PostgresStore } from "@mastra/pg";
import { loadPlatformConfig } from "../config";

/**
 * Persistencia em autopg (pgserve) — Postgres 18 embarcado, binario nativo, sem docker e sem
 * credenciais (socket unix com trust). Vide spec/architecture.md §3.1.
 *
 * Conexao via socket unix => auth `trust` (zero credenciais). O socket-dir e a porta sao
 * fixados pelo script `pnpm db:up` (scripts/db.mjs); o default abaixo precisa casar com ele.
 * Suba o banco com `pnpm db:up` antes de `pnpm dev`.
 *
 * `store` e um singleton de import-time: roda ANTES do entrypoint validar a config completa. Por
 * isso a URL (+ default) vem de `loadPlatformConfig()` — um parse de subconjunto que nunca lanca
 * (sem campos obrigatorios), mantendo a config como fonte unica dos defaults sem acoplar este
 * import ao `OPENAI_API_KEY` obrigatorio. A validacao fail-fast completa segue no entrypoint.
 */
export const connectionString = loadPlatformConfig().OMNI_PG_URL;

/**
 * Uma unica instancia (um pool) compartilhada entre o storage do Mastra e a memoria do agente
 * — o mesmo engine autopg serve os dois stores (R7.1).
 */
export const store = new PostgresStore({
  id: "autoseguro-pg",
  connectionString,
});
