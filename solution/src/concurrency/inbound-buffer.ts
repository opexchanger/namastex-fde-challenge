import { store } from '../platform/persistence';
import { ensureSchema } from '../platform/schema';
import type { WebhookPayload } from '../channels/omni/types';

/**
 * Buffer de mensagens recebidas enquanto uma cotacao esta em andamento (R9.2/R9.3).
 *
 * Um turno de cotacao pode levar 20s+ (retries + backoff). Se o lead manda outra mensagem
 * nesse meio, o webhook a recebe como um novo POST. Em vez de disparar um segundo `/quote`
 * (R9.1), persistimos a mensagem aqui e a drenamos depois que a cotacao resolve.
 */

/** Persiste uma mensagem recebida durante a janela de cotacao em andamento. */
export async function bufferInbound(chatId: string, payload: WebhookPayload): Promise<void> {
  await ensureSchema();
  // node-pg serializa objeto -> json automaticamente para coluna jsonb.
  await store.db.none('INSERT INTO inbound_buffer (chat_id, payload) VALUES ($1, $2)', [
    chatId,
    payload,
  ]);
}

/**
 * Remove e devolve as mensagens bufferizadas do chat, em ordem de chegada. Atomico (tx):
 * le-ordena-deleta numa transacao para nao perder nem duplicar na drenagem.
 */
export async function drainBuffer(chatId: string): Promise<WebhookPayload[]> {
  await ensureSchema();
  return store.db.tx(async (t) => {
    const rows = await t.manyOrNone<{ payload: WebhookPayload }>(
      'SELECT payload FROM inbound_buffer WHERE chat_id = $1 ORDER BY id',
      [chatId],
    );
    if (rows.length > 0) {
      await t.none('DELETE FROM inbound_buffer WHERE chat_id = $1', [chatId]);
    }
    return rows.map((r) => r.payload);
  });
}
