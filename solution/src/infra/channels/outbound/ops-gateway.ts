import type {
  LeadCaseSummary,
  OpsGateway,
} from "../../../domain/ports/ops-gateway";
import { trace } from "../../../platform/trace";
import { type OmniClientConfig, sendMessage } from "./omni-client";

/**
 * OpsGateway adapter — the ops-facing side of a handoff (R5). Pushes a non-PII case summary to the
 * human operator (OPERATOR_NUMBER via omni REST) and traces the handoff. This text is ops-facing
 * (addressed to the operator, not the lead) — OUTSIDE the hard rule, so it is code-authored.
 *
 * The use case owns the lead-facing reassurance (spoken by the voice) and the terminal state; this
 * adapter only notifies the operator. If no operator is configured, it still traces (audit trail).
 *
 * Config (omni connection + operator number) is INJECTED from the validated `Config` at the
 * composition root — never read from env here.
 */
export class OmniOpsGateway implements OpsGateway {
  constructor(
    private readonly config: OmniClientConfig,
    private readonly operatorNumber: string | undefined,
  ) {}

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
      const res = await sendMessage(this.config, this.operatorNumber, msg);
      operatorNotified = res.ok;
    }
    trace({
      kind: "handoff",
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
