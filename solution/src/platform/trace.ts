import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadPlatformConfig } from "../config";
import { redact } from "./redact";

/**
 * Trace estruturado append-only (JSONL) — concern transversal de observabilidade. Atende o
 * criterio do desafio: "da pra rastrear o que aconteceu? cada mensagem/cotacao, com id e
 * status". Tudo correlacionado por `traceId` (vindo do omni) e `chatId`. Texto livre passa por
 * redacao de PII antes de gravar. Consumido por canal, cotacao e handoff — nao e de canal.
 */

// Default ancorado na raiz do pacote (agent/logs), independente do cwd do processo
// (o mastra dev roda com cwd diferente do emulador). Override via OMNI_LOG_DIR.
// O caminho relativo ../../ (src/platform/ -> agent/) precisa apontar para a raiz do pacote.
//
// `LOG_DIR` e lido em import-time (antes do entrypoint validar a config completa). O override
// vem de `loadPlatformConfig()` — parse de subconjunto que nunca lanca; o default NAO mora no
// schema (e computado de `import.meta.url`), entao OMNI_LOG_DIR fica opcional la e o fallback
// (join(AGENT_ROOT, "logs")) e aplicado aqui.
const AGENT_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const LOG_DIR = loadPlatformConfig().OMNI_LOG_DIR ?? join(AGENT_ROOT, "logs");
const LOG_FILE = join(LOG_DIR, "trace.jsonl");

export type TraceDirection = "inbound" | "outbound";

export interface TraceRecord {
  ts: string;
  kind: "message" | "quote" | "handoff" | "error";
  traceId?: string;
  chatId?: string;
  sender?: string;
  direction?: TraceDirection;
  /** Texto da mensagem (sera redatado). */
  text?: string;
  /** Campos livres por tipo de evento (status de cotacao, motivo de handoff, etc.). */
  [k: string]: unknown;
}

let ensured = false;
function ensureDir() {
  if (ensured) return;
  mkdirSync(LOG_DIR, { recursive: true });
  ensured = true;
}

/** Grava um registro no trace e tambem ecoa no console para acompanhamento ao vivo. */
export function trace(rec: Omit<TraceRecord, "ts">): void {
  ensureDir();
  const safe = {
    ts: new Date().toISOString(),
    ...rec,
    ...(typeof rec.text === "string" ? { text: redact(rec.text) } : {}),
  } as TraceRecord;
  appendFileSync(LOG_FILE, JSON.stringify(safe) + "\n", "utf8");
  // eslint-disable-next-line no-console
  console.log(`[trace] ${safe.kind}`, {
    traceId: safe.traceId,
    chatId: safe.chatId,
    ...(safe.status ? { status: safe.status } : {}),
  });
}
