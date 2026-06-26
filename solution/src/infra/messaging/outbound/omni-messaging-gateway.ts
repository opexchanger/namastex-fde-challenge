import type {
  LeadCaseSummary,
  MessagingGateway,
} from "../../../domain/ports/messaging-gateway";
import type { ChannelAddressBook } from "../../database/pg-channel-address-book";
import { trace } from "../../trace";
import { handleRequest, type OmniClientConfig } from "./omni-client";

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

  async send(leadId: string, text: string, traceId?: string): Promise<void> {
    if (!text.trim()) return;
    const route = await this.addressBook.resolve(leadId);
    if (!route) {
      trace({
        kind: "error",
        traceId,
        chatId: leadId,
        error: "sem rota de canal para o lead",
      });
      return;
    }
    const res = await handleRequest(this.config, route.address, text, {
      instanceId: route.instanceId,
      replyTo: route.replyTo,
    });
    trace({
      kind: "message",
      direction: "outbound",
      traceId,
      chatId: leadId,
      text,
      sent: res.ok,
      ...(res.error ? { send_error: res.error } : {}),
    });
  }

  async notifyOperator(
    summary: LeadCaseSummary,
    reason: string,
    traceId?: string,
  ): Promise<void> {
    let operatorNotified = false;
    if (this.operatorNumber) {
      const msg =
        `🔔 Handoff (${reason})\n` +
        `Lead: ${summary.id} | status: ${summary.status}\n\n` +
        caseLine(summary);
      const res = await handleRequest(this.config, this.operatorNumber, msg);
      operatorNotified = res.ok;
    }
    trace({
      kind: "handoff",
      traceId,
      chatId: summary.id,
      motivo: reason,
      operador_notificado: operatorNotified,
    });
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
