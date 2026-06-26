import type { QuoteRequiredField } from "../../domain/models/lead";
import type { QuoteFigures } from "../../domain/ports/quote-gateway";
import type { LeadContext } from "../../domain/ports/voice-agent";

/**
 * Renders the lead's state into the per-call `system` the voice reads like an attendant glancing at
 * their CRM notes. This is the WHOLE replacement for the old `situations.ts` script-switch: it emits
 * FACTS ("status: cotando", "faltam: idade, CEP"), never instructions ("diga ao lead que..."). The
 * persona, product rules and how-to-behave live ONCE in the agent's core instructions; here we only
 * hand it the live state it cannot see on its own. The agent composes the turn freely.
 *
 * Figures are the only legitimate source of a spoken price (R2.1) and reach the model solely through
 * the `quoted` note below — never fabricated.
 */

const STATUS_LABEL: Record<LeadContext["status"], string> = {
  collecting: "coletando dados para a cotação",
  quoting: "cotação em processamento",
  quoted: "cotação concluída",
  refused: "cotação recusada pelas regras de aceitação",
  invalid_data:
    "última tentativa de cotação rejeitada por dados inconsistentes",
  escalated: "caso encaminhado para um atendente humano",
};

const FIELD_LABEL: Record<QuoteRequiredField, string> = {
  age: "idade do condutor",
  carModel: "modelo do veículo",
  carYear: "ano do veículo",
  cep: "CEP",
};

function knownData(ctx: LeadContext): string {
  const parts: string[] = [];
  if (ctx.age != null) parts.push(`idade=${ctx.age}`);
  if (ctx.carModel != null) parts.push(`modelo=${ctx.carModel}`);
  if (ctx.carYear != null) parts.push(`ano=${ctx.carYear}`);
  if (ctx.cep != null) parts.push(`cep=${ctx.cep}`);
  return parts.join(", ");
}

function figuresBlock(f: QuoteFigures): string {
  return JSON.stringify({
    premio_mensal: f.monthlyPremium,
    plano: f.plan,
    franquia: f.deductible,
    coberturas: f.coverages,
    ...(f.waitingPeriod ? { carencia: f.waitingPeriod } : {}),
    ...(f.proRata != null ? { pro_rata: f.proRata } : {}),
  });
}

export function buildContextNote(ctx: LeadContext): string {
  const lines = [
    "## Anotações do sistema sobre este lead",
    `status: ${STATUS_LABEL[ctx.status]}`,
  ];

  const known = knownData(ctx);
  if (known) lines.push(`dados confirmados: ${known}`);

  if (ctx.status === "collecting" && ctx.missing.length)
    lines.push(
      `ainda faltam: ${ctx.missing.map((f) => FIELD_LABEL[f]).join(", ")}`,
    );

  if (ctx.status === "quoted" && ctx.figures)
    lines.push(`cotação (números oficiais): ${figuresBlock(ctx.figures)}`);

  if (ctx.status === "refused" && ctx.refusedReason)
    lines.push(`motivo da recusa: ${ctx.refusedReason}`);

  if (ctx.status === "invalid_data" && ctx.invalidReason)
    lines.push(`o que o sistema apontou: ${ctx.invalidReason}`);

  if (ctx.status === "escalated" && ctx.escalatedReason)
    lines.push(`motivo do encaminhamento: ${ctx.escalatedReason}`);

  return lines.join("\n");
}
