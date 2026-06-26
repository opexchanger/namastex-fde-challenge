import type {
  QuoteFigures,
  QuoteGateway,
  QuoteOutcome,
  QuoteRequest,
} from "../../domain/ports/quote-gateway";
import { type QuoteResult, requestQuote } from "./quote-client";

/**
 * QuoteGateway adapter — pins the wire↔domain seam. Maps the domain QuoteRequest (English, strings)
 * onto the /quote profile, drives the resilient client (R3), and translates the HTTP-derived status
 * into the domain QuoteOutcome (R4). The R3 resilience itself lives in the client.
 *
 * Lean profile (project decision): plano_id defaults to 'essencial', no data_inicio; carModel is
 * collected for the gate but is NOT a /quote field, so it is not sent.
 */
export class HttpQuoteGateway implements QuoteGateway {
  constructor(private readonly apiUrl: string) {}

  async request(input: QuoteRequest): Promise<QuoteOutcome> {
    const result = await requestQuote(this.apiUrl, {
      plano_id: "essencial",
      idade: Number(input.age),
      veiculo_ano: Number(input.carYear),
      ...(input.cep ? { cep: input.cep } : {}),
    });
    return toOutcome(result);
  }
}

function toOutcome(r: QuoteResult): QuoteOutcome {
  switch (r.status) {
    case "quoted":
      return { status: "quoted", figures: toFigures(r.payload) };
    case "refused":
      return {
        status: "refused",
        refusedReason: r.reason ?? "regras de aceitação",
      };
    case "invalid_data":
      return {
        status: "invalid_data",
        reason: r.reason ?? "dados inválidos para cotação",
      };
    case "unavailable":
      return { status: "unavailable" };
  }
}

/** Map the raw 200 payload to domain QuoteFigures (the only legitimate source of a spoken price, R2.1). */
function toFigures(payload: unknown): QuoteFigures {
  const p = (payload ?? {}) as Record<string, unknown>;
  return {
    monthlyPremium: Number(p.premio_mensal ?? 0),
    plan: String(p.plano ?? "essencial"),
    deductible: Number(p.franquia ?? 0),
    coverages: Array.isArray(p.coberturas) ? (p.coberturas as string[]) : [],
    ...(p.carencia != null ? { waitingPeriod: String(p.carencia) } : {}),
    ...(p.pro_rata != null ? { proRata: Number(p.pro_rata) } : {}),
  };
}
