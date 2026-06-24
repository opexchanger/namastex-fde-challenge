import { webhookPayloadSchema, type WebhookPayload } from './types';
import { isAuthorized } from './webhook-auth';
import { seenBefore } from './webhook-dedup';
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
 * O webhook NAO orquestra: ele autentica (webhook-auth), deduplica (webhook-dedup), REDATA no
 * ingresso (R6.1) e dispara `void handleTurn(payload)`. Toda decisao de fluxo vive no orquestrador.
 *
 * TRANSPORT-AGNOSTIC: este handler nao conhece Hono/Mastra. Fala uma `WebhookRequest` minima e
 * devolve uma `WebhookResult` ({status, body}). O bind ao server HTTP vive na composition root
 * (src/mastra/index.ts), o que mantem a camada de canal livre do framework de agentes e torna a
 * eventual troca por um server Hono proprio um swap de adapter, sem tocar nesta logica.
 */

/** O minimo que o handler precisa do transporte HTTP de entrada. */
export interface WebhookRequest {
  header(name: string): string | undefined;
  json(): Promise<unknown>;
}

/** Resultado neutro de transporte. `body` ausente => corpo vazio. */
export interface WebhookResult {
  status: number;
  body?: unknown;
}

/**
 * Redata o texto no INGRESSO (R6.1): a partir daqui nenhuma copia em claro de CPF/e-mail/
 * telefone/placa toca a Memory, o trace ou o buffer. O `cep` e preservado (R6.4).
 */
function sanitize(payload: WebhookPayload): WebhookPayload {
  const safeText = redact(payload.content.text ?? '');
  return { ...payload, content: { ...payload.content, text: safeText } };
}

export async function omniWebhookHandler(req: WebhookRequest): Promise<WebhookResult> {
  if (!isAuthorized(req.header('authorization'))) {
    trace({ kind: 'error', error: 'unauthorized' });
    return { status: 401, body: { error: 'unauthorized' } };
  }

  const raw = await req.json().catch(() => null);
  const parsed = webhookPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    trace({ kind: 'error', error: 'payload_invalido', detail: parsed.error.message });
    return { status: 400, body: { error: 'payload_invalido', detail: parsed.error.flatten() } };
  }

  const payload = sanitize(parsed.data);
  const { traceId } = payload;
  const chatId = payload.chat.id;
  const eventId = payload.event.id;

  // Idempotencia: ja processado => ACK sem reprocessar (nao reenvia a resposta).
  if (seenBefore(eventId)) {
    trace({ kind: 'message', direction: 'inbound', traceId, chatId, dedup: eventId });
    return { status: 202, body: { status: 'duplicate_ignored' } };
  }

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

  return { status: 202, body: { status: 'accepted' } };
}

/** HEAD/GET healthcheck: o omni bate um HEAD na webhookUrl. Responde 200 sem corpo. */
export function omniWebhookHealth(): WebhookResult {
  return { status: 200 };
}
