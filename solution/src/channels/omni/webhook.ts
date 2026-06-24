import type { ContextWithMastra } from '@mastra/core/server';
import { webhookPayloadSchema, type WebhookPayload } from './types';
import { trace } from '../../platform/trace';
import { redact } from '../../platform/redact';
import { handleTurn } from '../../conversation/orchestrator';

/**
 * Handler do webhook do omni (o "seam" da integracao), modo FIRE-AND-FORGET.
 *
 * Fluxo:
 *   omni recebe msg no WhatsApp  ->  POST /omni/webhook (WebhookPayload)
 *   ACK imediato (202)            ->  o omni retorna na hora e IGNORA o corpo
 *   processamos no nosso tempo    ->  o pipeline (conversation/orchestrator) decide e devolve
 *                                     cada bolha via REST do omni (POST /api/v2/messages/send)
 *
 * O webhook NAO orquestra: ele autentica, deduplica, REDATA no ingresso (R6.1) e dispara
 * `void handleTurn(payload)`. Toda decisao de fluxo vive no orquestrador de codigo.
 *
 * Pontos do contrato tratados:
 * - Idempotencia: NATS entrega at-least-once + retry em 5xx -> deduplicamos por `event.id`.
 * - Auth: se OMNI_WEBHOOK_SECRET setado, exige Authorization: Bearer <secret>.
 */

const WEBHOOK_SECRET = process.env.OMNI_WEBHOOK_SECRET; // se setado, valida o Bearer

/** Set LRU de event.id ja vistos (idempotencia). */
const seen = new Set<string>();
const SEEN_MAX = 2000;
function markSeen(eventId: string) {
  seen.add(eventId);
  if (seen.size > SEEN_MAX) seen.delete(seen.values().next().value as string);
}

function authOk(c: ContextWithMastra): boolean {
  if (!WEBHOOK_SECRET) return true; // sem secret configurado = aberto (dev)
  return (c.req.header('authorization') ?? '') === `Bearer ${WEBHOOK_SECRET}`;
}

/**
 * Redata o texto no INGRESSO (R6.1): a partir daqui nenhuma copia em claro de CPF/e-mail/
 * telefone/placa toca a Memory, o trace ou o buffer. O `cep` e preservado (R6.4).
 */
function sanitize(payload: WebhookPayload): WebhookPayload {
  const safeText = redact(payload.content.text ?? '');
  return { ...payload, content: { ...payload.content, text: safeText } };
}

export async function omniWebhookHandler(c: ContextWithMastra): Promise<Response> {
  if (!authOk(c)) {
    trace({ kind: 'error', error: 'unauthorized' });
    return c.json({ error: 'unauthorized' }, 401);
  }

  const raw = await c.req.json().catch(() => null);
  const parsed = webhookPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    trace({ kind: 'error', error: 'payload_invalido', detail: parsed.error.message });
    return c.json({ error: 'payload_invalido', detail: parsed.error.flatten() }, 400);
  }

  const payload = sanitize(parsed.data);
  const { traceId } = payload;
  const chatId = payload.chat.id;
  const eventId = payload.event.id;

  // Idempotencia: ja processado => ACK sem reprocessar (nao reenvia a resposta).
  if (seen.has(eventId)) {
    trace({ kind: 'message', direction: 'inbound', traceId, chatId, dedup: eventId });
    return c.json({ status: 'duplicate_ignored' }, 202);
  }
  markSeen(eventId);

  // Trace de entrada ja com texto redatado (R6.1).
  trace({
    kind: 'message',
    direction: 'inbound',
    traceId,
    chatId,
    sender: payload.sender.name,
    text: payload.content.text,
  });

  // Fire-and-forget: dispara o pipeline e responde JA. Erros nao derrubam o ACK.
  void handleTurn(payload).catch((err) => {
    trace({
      kind: 'error',
      traceId,
      chatId,
      error: err instanceof Error ? err.message : 'erro no background',
    });
  });

  return c.json({ status: 'accepted' }, 202);
}

/** HEAD/GET healthcheck: o omni bate um HEAD na webhookUrl. Responde 200. */
export function omniWebhookHealth(c: ContextWithMastra): Response {
  return c.body(null, 200);
}
