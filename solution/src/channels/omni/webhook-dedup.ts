/**
 * Idempotencia do webhook do omni. O contrato entrega at-least-once (NATS) + retry em 5xx, entao
 * deduplicamos por `event.id`: o mesmo evento pode chegar mais de uma vez e nao deve reprocessar.
 *
 * LIMITACAO (durabilidade): o Set vive na memoria do processo — nao sobrevive a restart nem e
 * compartilhado entre instancias. Suficiente para single-process. Para HA, mover a marca de
 * "visto" para um store compartilhado com TTL (a propria Memory/Postgres, ou um SET no Redis).
 * TODO(durabilidade): trocar o Set in-memory por um store compartilhado quando for escalar.
 */
const SEEN_MAX = 2000;
const seen = new Set<string>();

/**
 * Registra o `eventId` e retorna `true` se ele JA tinha sido visto (duplicata a ignorar).
 * Check-and-mark atomico: na primeira vez marca e retorna `false`.
 */
export function seenBefore(eventId: string): boolean {
  if (seen.has(eventId)) return true;
  seen.add(eventId);
  if (seen.size > SEEN_MAX) seen.delete(seen.values().next().value as string);
  return false;
}
