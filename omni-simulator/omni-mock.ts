import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";

/**
 * Emulador do omni. NAO conecta no WhatsApp — fica no lugar do omni e fala o MESMO formato
 * de fio do omni real, nos dois sentidos:
 *
 *   1. Inbound:  monta um WebhookPayload identico ao do omni e faz POST no webhook do agente,
 *               depois imprime os `parts` retornados (as bolhas que iriam pro WhatsApp).
 *   2. Outbound: sobe um HTTP server que implementa POST /api/v2/messages/send, capturando
 *               os envios PROATIVOS do agente (handoff, cotacao tardia) como o omni faria.
 *
 * Trocar este emulador por um omni de verdade = mudar URLs no .env. O agente nao percebe.
 */

const AGENT_WEBHOOK_URL =
  process.env.AGENT_WEBHOOK_URL ?? "http://localhost:4111/omni/webhook";

/** Identidade de um lead na "conversa" emulada (vira chat/sender no payload). */
export interface Lead {
  chatId: string; // JID do WhatsApp
  personId: string; // UUID interno (identity graph)
  name: string;
  phone: string; // numero E.164
}

/** Cria um lead sintetico com JID plausivel a partir de um numero. */
export function makeLead(phone: string, name: string): Lead {
  const digits = phone.replace(/\D/g, "");
  return {
    chatId: `${digits}@s.whatsapp.net`,
    personId: randomUUID(),
    name,
    phone,
  };
}

/** Monta o WebhookPayload exatamente como o webhook provider do omni faria. */
export function buildPayload(lead: Lead, text: string) {
  const instanceId = process.env.OMNI_INSTANCE_ID ?? "whatsapp-default";
  const messageId = randomUUID();
  const traceId = `trace-${randomUUID()}`;
  const channel = "whatsapp-baileys";
  // Estrategia default emulada = per_user: a chave de sessao deriva do remetente.
  const sessionId = `per_user:${instanceId}:${lead.phone}`;

  return {
    event: {
      id: randomUUID(),
      type: "message.received",
      timestamp: Date.now(),
    },
    instance: {
      id: instanceId,
      channelType: channel,
      name: "AutoSeguro WhatsApp",
    },
    chat: { id: lead.chatId },
    sender: { id: lead.chatId, name: lead.name, personId: lead.personId },
    content: { text, emoji: null },
    traceId,
    headers: {},
    executionContext: {
      identity: {
        userId: lead.personId,
        personId: lead.personId,
        platformUserId: lead.chatId,
        displayName: lead.name,
      },
      source: { channel, instanceId, chatId: lead.chatId, messageId },
      session: { id: sessionId, strategy: "per_user" },
      trace: { id: traceId },
    },
    replyEndpoint: "POST /api/v2/messages/send",
  };
}

/**
 * Entrega uma mensagem do lead ao agente (fire-and-forget). Espera so o ACK (202) — as
 * respostas do agente NAO vem no corpo; chegam de forma assincrona via /api/v2/messages/send,
 * capturadas pelo `startSendReceiver`/`ReplyInbox`.
 */
export async function deliverToAgent(lead: Lead, text: string): Promise<void> {
  const payload = buildPayload(lead, text);
  const res = await fetch(AGENT_WEBHOOK_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-omni-provider": "webhook",
      // Bearer = secret que o omni envia (OMNI_WEBHOOK_SECRET), validado pelo handler.
      authorization: `Bearer ${process.env.OMNI_WEBHOOK_SECRET ?? process.env.OMNI_API_KEY ?? "dev-key"}`,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`webhook ${res.status}: ${body}`);
  }
}

/**
 * Caixa de entrada das respostas assincronas do agente. O receptor /api/v2/messages/send
 * empurra cada envio pra ca; `drain` espera o fluxo "assentar" (silencio por `quietMs`) e
 * devolve o que chegou — util pro replay paginar turno a turno.
 */
export class ReplyInbox {
  private buf: Array<{ to: string; text: string }> = [];
  private resolvers: Array<() => void> = [];

  push(msg: { to: string; text: string }) {
    this.buf.push(msg);
    const r = this.resolvers.shift();
    if (r) r();
  }

  /** Espera respostas chegarem e assentarem; devolve e limpa o buffer. */
  async drain(
    quietMs = 1200,
    maxMs = 60_000,
  ): Promise<Array<{ to: string; text: string }>> {
    const deadline = Date.now() + maxMs;
    // Espera a 1a resposta (ate maxMs).
    if (this.buf.length === 0) {
      await new Promise<void>((resolve) => {
        const t = setTimeout(
          resolve,
          Math.max(0, Math.min(quietMs * 4, deadline - Date.now())),
        );
        this.resolvers.push(() => {
          clearTimeout(t);
          resolve();
        });
      });
    }
    // Janela de silencio: enquanto chegar coisa, estende ate ficar quieto por quietMs.
    let lastLen = -1;
    while (this.buf.length !== lastLen && Date.now() < deadline) {
      lastLen = this.buf.length;
      await new Promise((r) => setTimeout(r, quietMs));
    }
    const out = this.buf;
    this.buf = [];
    return out;
  }
}

/**
 * Sobe o receptor de envios proativos do agente: POST /api/v2/messages/send.
 * Cada envio capturado e repassado para `onSend` (ex.: imprimir como bolha do operador/lead).
 */
export function startSendReceiver(
  port: number,
  onSend: (msg: { to: string; text: string; instanceId: string }) => void,
): Server {
  const server = createServer((req, res) => {
    if (req.method === "POST" && req.url === "/api/v2/messages/send") {
      let raw = "";
      req.on("data", (chunk) => (raw += chunk));
      req.on("end", () => {
        try {
          const body = JSON.parse(raw || "{}");
          onSend({ to: body.to, text: body.text, instanceId: body.instanceId });
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              id: randomUUID(),
              status: "sent",
              timestamp: new Date().toISOString(),
            }),
          );
        } catch {
          res.writeHead(400).end('{"error":"bad_request"}');
        }
      });
      return;
    }
    res.writeHead(404).end('{"error":"not_found"}');
  });
  server.listen(port);
  return server;
}
