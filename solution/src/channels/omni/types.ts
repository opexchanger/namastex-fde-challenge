import { z } from 'zod';

/**
 * Contrato de fio (wire format) do omni — espelha exatamente o que o *webhook provider*
 * do omni (schema `webhook`, modo round-trip) envia/espera.
 *
 * O objetivo: nosso backend fala este formato hoje contra o EMULADOR; no dia em que
 * apontarem um omni de verdade para a mesma URL, nada muda.
 */

/** Contexto de execucao que o omni ja resolveu (identidade, fonte, SESSAO, trace). */
export const executionContextSchema = z.object({
  identity: z
    .object({
      userId: z.string().optional(),
      personId: z.string().optional(),
      platformUserId: z.string().optional(),
      displayName: z.string().optional(),
    })
    .optional(),
  source: z
    .object({
      channel: z.string().optional(),
      instanceId: z.string().optional(),
      chatId: z.string().optional(),
      messageId: z.string().optional(),
      threadId: z.string().optional(),
    })
    .optional(),
  // session.id = chave de sessao JA calculada pela strategy da instance (per_user/per_chat/...).
  // Use-a como chave de memoria/contexto da conversa — nao invente a sua.
  session: z.object({ id: z.string(), strategy: z.string().optional() }).optional(),
  trace: z.object({ id: z.string() }).optional(),
});

export type OmniExecutionContext = z.infer<typeof executionContextSchema>;

/** Payload que o omni faz POST no nosso webhook a cada mensagem recebida no WhatsApp. */
export const webhookPayloadSchema = z.object({
  event: z.object({
    id: z.string(),
    type: z.string(), // "message.received"
    // timestamp vem como epoch (number); aceitamos string por robustez.
    timestamp: z.union([z.number(), z.string()]),
  }),
  instance: z.object({
    id: z.string(),
    channelType: z.string(), // "whatsapp-baileys"
    name: z.string().optional(),
  }),
  chat: z.object({
    id: z.string(),
  }),
  sender: z.object({
    id: z.string(), // JID do remetente, ex.: "5511999999999@s.whatsapp.net"
    name: z.string().optional(),
    personId: z.string().optional(), // UUID interno (identity graph) ou undefined
  }),
  content: z.object({
    text: z.string().default(''),
    emoji: z.string().nullish(),
  }),
  traceId: z.string(),
  headers: z.record(z.string(), z.unknown()).optional(),
  executionContext: executionContextSchema.optional(),
  replyEndpoint: z.string().optional(), // "POST /api/v2/messages/send"
});

export type WebhookPayload = z.infer<typeof webhookPayloadSchema>;

/**
 * Resposta do modo round-trip. O omni faz: `parts ?? (reply ? [reply] : [])`.
 * Quebra `parts` em bolhas separadas no WhatsApp. `parts: []` => nao responde nada.
 */
export const webhookResponseSchema = z.object({
  parts: z.array(z.string()),
});

export type WebhookResponse = z.infer<typeof webhookResponseSchema>;

/** Corpo do POST /api/v2/messages/send do omni (envio proativo: handoff, cotacao tardia). */
export interface SendMessageBody {
  instanceId: string;
  to: string; // telefone, JID ou chatId
  text: string;
  replyTo?: string;
}
