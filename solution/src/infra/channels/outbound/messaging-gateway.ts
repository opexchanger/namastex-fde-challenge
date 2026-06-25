import type { MessagingGateway } from "../../../domain/ports/messaging-gateway";
import { trace } from "../../../platform/trace";
import { getRoute } from "./channel-routing";
import { type OmniClientConfig, sendMessage } from "./omni-client";

/**
 * MessagingGateway adapter — pushes a lead-facing bubble out via omni and traces it (R7.2, the
 * single outbound trace point). Resolves leadId → channel address through the routing table (C3),
 * which the inbound channel adapter keeps fresh each turn.
 *
 * A missing route means we have no address to deliver to (e.g. first contact never ingressed here);
 * it is traced and swallowed rather than thrown — the use case treats send as fire-and-forget.
 */
export class OmniMessagingGateway implements MessagingGateway {
  constructor(private readonly config: OmniClientConfig) {}

  async send(leadId: string, text: string): Promise<void> {
    if (!text.trim()) return;
    const route = await getRoute(leadId);
    if (!route) {
      trace({
        kind: "error",
        chatId: leadId,
        error: "sem rota de canal para o lead",
      });
      return;
    }
    const res = await sendMessage(this.config, route.address, text, {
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
}
