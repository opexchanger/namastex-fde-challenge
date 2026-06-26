import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { loadPlatformConfig } from "../config";
import { redact } from "../domain/models/redact";

/**
 * Trace estruturado append-only (JSONL) — concern transversal de observabilidade. Atende o
 * criterio do desafio: "da pra rastrear o que aconteceu? cada mensagem/cotacao, com id e
 * status". Tudo correlacionado por `traceId` (vindo do omni) e `chatId`. Texto livre passa por
 * redacao de PII antes de gravar. Consumido por canal, cotacao e handoff — nao e de canal.
 */

// Default ancorado no cwd do processo. `pnpm dev` (mastra dev) roda com cwd = raiz do pacote
// `solution/`, entao o default cai em `solution/logs` de forma deterministica — sem depender do
// layout do bundle (`import.meta.url` apontava pra dentro de `.mastra/output` e o `../../` caia
// numa pasta errada). Override explicito via LOG_DIR (config), unica fonte de verdade.
//
// `LOG_DIR` e lido em import-time (antes do entrypoint validar a config completa). O override vem
// de `loadPlatformConfig()` — parse de subconjunto que nunca lanca; o default NAO mora no schema,
// entao LOG_DIR fica opcional la e o fallback (cwd/logs) e aplicado aqui.
const LOG_DIR = loadPlatformConfig().LOG_DIR ?? join(process.cwd(), "logs");
const LOG_FILE = join(LOG_DIR, "trace.jsonl");

export type TraceDirection = "inbound" | "outbound";

export interface TraceRecord {
  ts: string;
  kind: "message" | "quote" | "handoff" | "error" | "turn";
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
