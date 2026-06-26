import { trace } from "../trace";

/**
 * Resilient client for the external /quote service (R3) — a pure backend function, NOT an LLM tool
 * (there is no model path to a price, R2.2). The legacy /quote service simulates an unstable legacy
 * system (~20% 5xx, ~10% slow ~8s). Strategy:
 * - short per-attempt timeout (< 8s) to cut the slow call before it hangs the turn (R3.1);
 * - retry ONLY transient failures (5xx / timeout / network) (R3.2);
 * - NEVER retry a business error (422 refused, 400 payload) — deterministic (R3.3);
 * - on exhaustion return `unavailable` (R3.4) — never invent a price.
 *
 * QuoteStatus values are English (our labels for the HTTP outcomes); only the request body
 * (QuoteProfile) and 200 payload keys stay PT — that is the /quote service's wire (glossary.md).
 * Each resolution is traced (status + attempts + premio). The QuoteGateway adapter maps the
 * QuoteResult into the domain QuoteOutcome.
 */

// QUOTE_API_URL is INJECTED via `requestQuote(apiUrl, ...)` from the validated `Config` at the
// composition root (HttpQuoteGateway holds it) — never read from env here.
const PER_ATTEMPT_TIMEOUT_MS = 5000;
const MAX_ATTEMPTS = 3;
const BACKOFF_MS = [400, 1200];

export interface QuoteProfile {
  plano_id: string;
  idade: number;
  veiculo_ano: number;
  cep: string;
  data_inicio?: string;
}

export type QuoteStatus = "quoted" | "refused" | "unavailable" | "invalid_data";

export interface QuoteResult {
  status: QuoteStatus;
  attempts: number;
  /** Raw 200 payload — stays in the backend; never reaches any agent.generate (R2.2). */
  payload?: unknown;
  reason?: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function requestQuote(
  apiUrl: string,
  profile: QuoteProfile,
  traceId?: string,
): Promise<QuoteResult> {
  const body = JSON.stringify(profile);
  let lastError = "unknown";

  const done = (result: QuoteResult): QuoteResult => {
    const cot = result.payload as { premio_mensal?: number } | undefined;
    trace({
      kind: "quote",
      traceId,
      status: result.status,
      attempts: result.attempts,
      plano_id: profile.plano_id,
      premio_mensal: cot?.premio_mensal,
      reason: result.reason,
    });
    return result;
  };

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PER_ATTEMPT_TIMEOUT_MS);
    try {
      const res = await fetch(`${apiUrl}/quote`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        const payload = await res.json();
        return done({ status: "quoted", attempts: attempt, payload });
      }
      // Business errors: deterministic, no point repeating (R3.3).
      if (res.status === 422) {
        const data = await res.json().catch(() => ({}));
        // `reason` feeds the voice's refused message — keep it PT-BR (voice context).
        return done({
          status: "refused",
          attempts: attempt,
          reason: data?.motivo ?? "Cotacao recusada pelas regras de aceitacao.",
        });
      }
      if (res.status === 400) {
        const data = await res.json().catch(() => ({}));
        return done({
          status: "invalid_data",
          attempts: attempt,
          reason: data?.detalhe ?? "Dados invalidos para cotacao.",
        });
      }
      // 5xx and others: transient -> retry (R3.2).
      lastError = `HTTP ${res.status}`;
    } catch (e: unknown) {
      clearTimeout(timer);
      lastError =
        e instanceof Error && e.name === "AbortError"
          ? `timeout (${PER_ATTEMPT_TIMEOUT_MS}ms)`
          : e instanceof Error
            ? e.message
            : "network error";
    }

    if (attempt < MAX_ATTEMPTS) await sleep(BACKOFF_MS[attempt - 1] ?? 1000);
  }

  // Transient attempts exhausted -> unavailable (R3.4 -> handoff R5.1).
  return done({
    status: "unavailable",
    attempts: MAX_ATTEMPTS,
    reason: `quote service unavailable after ${MAX_ATTEMPTS} attempts (last error: ${lastError})`,
  });
}
