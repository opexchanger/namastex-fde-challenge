import type { WebhookPayload } from './types';
import { sendMessage } from './omni-client';
import { trace } from '../../platform/trace';

/**
 * Traducao do canal omni: payload de fio -> chaves do turno, e bolha -> envio + trace.
 *
 * Estas duas funcoes sao o que o ADAPTER de canal faz por turno: derivar identidade/sessao do
 * payload do omni e empurrar uma bolha de volta. Antes viviam dentro do orquestrador, que entao
 * "sabia" o formato de fio do omni. Movidas para ca, o orquestrador depende destas funcoes do
 * adapter — nao do shape do payload. Trocar o canal = reescrever este arquivo, nao o fluxo.
 */

export interface TurnKeys {
  chatId: string;
  thread: string;
  resource: string;
  to: string;
  instanceId: string;
  replyTo?: string;
}

/** Deriva a chave de sessao (thread) e o dono (resource) do payload do omni. */
export function deriveKeys(payload: WebhookPayload): TurnKeys {
  const ec = payload.executionContext;
  const chatId = payload.chat.id;
  const thread = ec?.session?.id ?? chatId;
  const resource =
    ec?.identity?.personId ?? ec?.identity?.userId ?? payload.sender.personId ?? payload.sender.id;
  return {
    chatId,
    thread,
    resource,
    to: chatId,
    instanceId: payload.instance.id,
    replyTo: ec?.source?.messageId,
  };
}

/** Envia uma bolha ao lead e registra no trace (R7.2). */
export async function push(keys: TurnKeys, text: string): Promise<void> {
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
    ...(res.error ? { send_error: res.error } : {}),
  });
}
