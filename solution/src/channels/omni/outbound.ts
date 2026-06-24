import type { TurnKeys } from './keys';
import { sendMessage } from './omni-client';
import { trace } from '../../platform/trace';

/**
 * Lado de SAIDA do adapter de canal: empurra uma bolha de volta ao lead e registra no trace.
 * Mapeia TurnKeys -> parametros de envio e delega o transporte ao `omni-client`.
 *
 * E o UNICO ponto de trace de outbound: o `speak` (a voz) confia nisto e nao traceia em dobro.
 * `situacao` (opcional) e a situacao da voz que originou a bolha — entra no trace por mensagem
 * para rastreabilidade (R7.2).
 */

/** Envia uma bolha de resposta ao lead e registra no trace (R7.2). */
export async function sendReply(keys: TurnKeys, text: string, situacao?: string): Promise<void> {
  if (!text.trim()) return;
  const res = await sendMessage(keys.to, text, {
    instanceId: keys.instanceId,
    replyTo: keys.replyTo,
  });
  trace({
    kind: 'message',
    direction: 'outbound',
    chatId: keys.chatId,
    text,
    sent: res.ok,
    ...(situacao ? { situacao } : {}),
    ...(res.error ? { send_error: res.error } : {}),
  });
}
