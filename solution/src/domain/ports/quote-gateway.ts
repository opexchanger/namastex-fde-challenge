/** What the backend sends to the external /quote service (domain terms). */
export type QuoteRequest = {
  age: string;
  /** Mandatory: the gate (R1) requires cep before a quote is ever requested. */
  cep: string;
  carModel: string;
  carYear: string;
};

/**
 * Price figures from a successful (200) /quote response — the only legitimate
 * source of a price spoken to the lead (R2.1). English domain shape; the gateway
 * adapter (infra) pins the wire→domain mapping (premio_mensal, plano, franquia,
 * coberturas, carência, pro-rata) when it is built.
 */
export type QuoteFigures = {
  monthlyPremium: number;
  plan: string;
  deductible: number;
  coverages: string[];
  waitingPeriod?: string;
  proRata?: number;
};

/** Discriminated outcome — HTTP→status translation and R3 resilience live inside the adapter. */
export type QuoteOutcome =
  | { status: "quoted"; figures: QuoteFigures }
  | { status: "refused"; refusedReason: string }
  | { status: "invalid_data"; reason: string }
  | { status: "unavailable" };

export interface QuoteGateway {
  /** `traceId`: the inbound turn's correlation id, threaded so the quote trace maps to the turn. */
  request(input: QuoteRequest, traceId?: string): Promise<QuoteOutcome>;
}
