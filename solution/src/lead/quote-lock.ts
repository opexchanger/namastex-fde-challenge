import { store } from '../platform/persistence';
import { ensureSchema } from '../platform/schema';
import { getState } from './flow-state';

/**
 * Lock atomico de cotacao em andamento (R9.1), sobre a linha de flow-state do lead.
 *
 * Concern de concorrencia separado do CRUD do perfil: o guard de topo do orquestrador (R9) e o
 * caminho de cotacao (R4) usam estas duas funcoes para garantir uma cotacao por chat por vez.
 */

/**
 * Vira `quote_in_flight=true` + `status=quoting` SO se ainda estava livre. O UPDATE condicional
 * e atomico no Postgres — duas mensagens concorrentes nao disparam dois `/quote`. Retorna true
 * se ESTE turno pegou o lock.
 */
export async function tryAcquireQuoteLock(chatId: string): Promise<boolean> {
  await getState(chatId);
  const row = await store.db.oneOrNone<{ chat_id: string }>(
    `UPDATE flow_state SET quote_in_flight = true, status = 'quoting', updated_at = now()
     WHERE chat_id = $1 AND quote_in_flight = false
     RETURNING chat_id`,
    [chatId],
  );
  return row !== null;
}

/** Libera o lock (R9.3). O status final ja foi setado pelo branch de resultado. */
export async function releaseQuoteLock(chatId: string): Promise<void> {
  await ensureSchema();
  await store.db.none(
    `UPDATE flow_state SET quote_in_flight = false, updated_at = now() WHERE chat_id = $1`,
    [chatId],
  );
}
