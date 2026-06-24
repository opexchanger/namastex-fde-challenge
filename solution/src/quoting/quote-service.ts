import { trace } from '../platform/trace';
import { currentOmniContext } from '../platform/request-context';

/**
 * Servico de cotacao (R3) — funcao pura do backend, NAO uma tool do LLM.
 *
 * O nucleo de resiliencia (timeout por tentativa, retry com backoff, "nunca repetir 422/400")
 * veio da antiga `quote-tool.ts`. Tiramos o wrapper `createTool`: o modelo nao tem mais nenhum
 * caminho para uma cotacao (R2.2). Quem chama isto e o branch de codigo do pipeline (R4).
 *
 * A API simula um sistema legado instavel (~20% de 5xx, ~10% lenta ~8s). Estrategia:
 * - timeout curto por tentativa (< 8s) p/ cortar a chamada lenta antes de travar o turno (R3.1);
 * - retry SO de falha transitoria (5xx / timeout / rede) (R3.2);
 * - NUNCA faz retry de erro de negocio (422 recusa, 400 payload) — deterministicos (R3.3);
 * - se esgotar, devolve `indisponivel` (R3.4) — jamais inventa preco.
 */

const QUOTE_API_URL = process.env.QUOTE_API_URL ?? 'http://localhost:8000';

/** Tempo maximo por tentativa. A /quote "lenta" dorme ~8s; cortamos antes p/ nao travar o chat. */
const PER_ATTEMPT_TIMEOUT_MS = 5000;
const MAX_ATTEMPTS = 3;
const BACKOFF_MS = [400, 1200]; // espera entre tentativas (1->2 e 2->3)

export interface QuoteProfile {
  plano_id: string;
  idade: number;
  veiculo_ano: number;
  cep?: string;
  data_inicio?: string;
}

export type QuoteStatus = 'cotado' | 'recusado' | 'indisponivel' | 'payload_invalido';

export interface QuoteResult {
  status: QuoteStatus;
  attempts: number;
  /** Payload bruto do 200 — fica SO no backend; nunca vai pra nenhum agent.generate (R2.2). */
  payload?: unknown;
  motivo?: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function requestQuote(profile: QuoteProfile): Promise<QuoteResult> {
  const body = JSON.stringify(profile);
  let lastError = 'desconhecido';

  // Registra cada resultado de cotacao no trace (status + tentativas + premio), correlacionado.
  const done = (result: QuoteResult): QuoteResult => {
    const ctx = currentOmniContext();
    const cot = result.payload as { premio_mensal?: number } | undefined;
    trace({
      kind: 'quote',
      traceId: ctx?.traceId,
      chatId: ctx?.chatId,
      status: result.status,
      attempts: result.attempts,
      plano_id: profile.plano_id,
      premio_mensal: cot?.premio_mensal,
      motivo: result.motivo,
    });
    return result;
  };

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PER_ATTEMPT_TIMEOUT_MS);
    try {
      const res = await fetch(`${QUOTE_API_URL}/quote`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        const payload = await res.json();
        return done({ status: 'cotado', attempts: attempt, payload });
      }

      // Erros de negocio: deterministicos, nao adianta repetir (R3.3).
      if (res.status === 422) {
        const data = await res.json().catch(() => ({}));
        return done({
          status: 'recusado',
          attempts: attempt,
          motivo: data?.motivo ?? 'Cotacao recusada pelas regras de aceitacao.',
        });
      }
      if (res.status === 400) {
        const data = await res.json().catch(() => ({}));
        return done({
          status: 'payload_invalido',
          attempts: attempt,
          motivo: data?.detalhe ?? 'Dados invalidos para cotacao.',
        });
      }

      // 5xx (500/502/503) e demais: transitorio -> tenta de novo (R3.2).
      lastError = `HTTP ${res.status}`;
    } catch (err: unknown) {
      clearTimeout(timer);
      lastError =
        err instanceof Error && err.name === 'AbortError'
          ? `timeout (${PER_ATTEMPT_TIMEOUT_MS}ms)`
          : err instanceof Error
            ? err.message
            : 'erro de rede';
    }

    if (attempt < MAX_ATTEMPTS) {
      await sleep(BACKOFF_MS[attempt - 1] ?? 1000);
    }
  }

  // Esgotou as tentativas transitorias -> indisponivel (R3.4 -> handoff R5.1).
  return done({
    status: 'indisponivel',
    attempts: MAX_ATTEMPTS,
    motivo: `Servico de cotacao indisponivel apos ${MAX_ATTEMPTS} tentativas (ultimo erro: ${lastError}).`,
  });
}
