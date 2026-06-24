import type { SendMessageBody } from './types';

/**
 * Cliente fino para a REST do omni — caminho de envio PROATIVO (fora do ciclo de resposta
 * sincrona do webhook): aviso de handoff para um atendente, ou "a cotacao saiu" depois de
 * um retry assincrono.
 *
 * Contrato: POST {OMNI_API_URL}/api/v2/messages/send  (header x-api-key).
 * Em producao aponta para o omni real; no emulador aponta para o mock que captura os envios.
 */

const OMNI_API_URL = process.env.OMNI_API_URL ?? 'http://localhost:8882';
const OMNI_API_KEY = process.env.OMNI_API_KEY ?? 'dev-key';
const OMNI_INSTANCE_ID = process.env.OMNI_INSTANCE_ID ?? 'whatsapp-default';

export interface SendResult {
  ok: boolean;
  id?: string;
  status?: string;
  error?: string;
}

export interface SendOpts {
  instanceId?: string; // qual instance/conexao envia (default: env)
  replyTo?: string; // messageId que esta sendo respondido (opcional)
}

/** Envia uma mensagem para um destino (JID/telefone/chatId) via omni. */
export async function sendMessage(to: string, text: string, opts: SendOpts = {}): Promise<SendResult> {
  const body: SendMessageBody = {
    instanceId: opts.instanceId ?? OMNI_INSTANCE_ID,
    to,
    text,
    ...(opts.replyTo ? { replyTo: opts.replyTo } : {}),
  };
  try {
    const res = await fetch(`${OMNI_API_URL}/api/v2/messages/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': OMNI_API_KEY },
      body: JSON.stringify(body),
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const data = (await res.json().catch(() => ({}))) as { id?: string; status?: string };
    return { ok: true, id: data.id, status: data.status };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'erro de rede' };
  }
}
