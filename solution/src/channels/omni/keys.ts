import type { WebhookPayload } from './types';

/**
 * Lado de ENTRADA do adapter de canal: traduz o payload de fio do omni nas chaves do turno
 * (identidade/sessao/destino). Funcao pura — sem IO. O envio de volta vive em `outbound.ts`.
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
