import type {
  LeadCaseSummary,
  MessagingGateway,
} from "../../../domain/ports/messaging-gateway";
import { trace } from "../../../platform/trace";
import type { ChannelAddressBook } from "./channel-address-book";

/** omni REST connection config — sourced from the validated `Config` at the composition root. */
export interface OmniClientConfig {
  apiUrl: string;
  apiKey: string;
  instanceId: string;
}

interface SendMessageBody {
  instanceId: string;
  to: string; // phone, JID or chatId
  text: string;
  replyTo?: string;
}

interface SendResult {
  ok: boolean;
  id?: string;
  status?: string;
  error?: string;
}

interface SendOpts {
  instanceId?: string;
  replyTo?: string;
}

/**
 * MessagingGateway adapter — pushes lead-facing bubbles and operator handoff notifications
 * out via omni and traces them (R7.2, R5).
 */
export class OmniMessagingGateway implements MessagingGateway {
  constructor(
    private readonly config: OmniClientConfig,
    private readonly operatorNumber: string | undefined,
    private readonly addressBook: ChannelAddressBook,
  ) {}

  async send(leadId: string, text: string): Promise<void> {
    if (!text.trim()) return;
    const route = await this.addressBook.resolve(leadId);
    if (!route) {
      trace({
        kind: "error",
        chatId: leadId,
        error: "sem rota de canal para o lead",
      });
      return;
    }
    const res = await this.handleRequest(route.address, text, {
      instanceId: route.instanceId,
      replyTo: route.replyTo,
    });
    trace({
      kind: "message",
      direction: "outbound",
      chatId: leadId,
      text,
      sent: res.ok,
      ...(res.error ? { send_error: res.error } : {}),
    });
  }

  async notifyOperator(
    summary: LeadCaseSummary,
    reason: string,
  ): Promise<void> {
    let operatorNotified = false;
    if (this.operatorNumber) {
      const msg =
        `🔔 Handoff (${reason})\n` +
        `Lead: ${summary.id} | status: ${summary.status}\n\n` +
        caseLine(summary);
      const res = await this.handleRequest(this.operatorNumber, msg);
      operatorNotified = res.ok;
    }
    trace({
      kind: "handoff",
      chatId: summary.id,
      motivo: reason,
      operador_notificado: operatorNotified,
    });
  }

  /** Send a message to a destination (JID/phone/chatId) via omni. */
  private async handleRequest(
    to: string,
    text: string,
    opts: SendOpts = {},
  ): Promise<SendResult> {
    const body: SendMessageBody = {
      instanceId: opts.instanceId ?? this.config.instanceId,
      to,
      text,
      ...(opts.replyTo ? { replyTo: opts.replyTo } : {}),
    };
    try {
      const res = await fetch(`${this.config.apiUrl}/api/v2/messages/send`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": this.config.apiKey,
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
      const data = (await res.json().catch(() => ({}))) as {
        id?: string;
        status?: string;
      };
      return { ok: true, id: data.id, status: data.status };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "erro de rede",
      };
    }
  }
}

/** Non-PII collected-data line for the operator. */
function caseLine(s: LeadCaseSummary): string {
  const parts = [
    `idade=${s.age ?? "?"}`,
    `ano=${s.carYear ?? "?"}`,
    `cep=${s.cep ?? "?"}`,
  ];
  return `Dados coletados: ${parts.join(" | ")}.`;
}
