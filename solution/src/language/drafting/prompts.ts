import { draftAgent } from './draft-agent';

/**
 * Prompts e helper do draft-agent. Mantem a PROSA e o "como pedir" junto da funcao de redacao —
 * antes os prompts viviam inline no caminho de cotacao, misturando logica de fluxo com texto.
 *
 * O draft nunca recebe numeros: estes prompts pedem so frases (abertura/empatia). Os valores
 * sao colados por codigo (price-block).
 */

/** Pede UMA frase de abertura calorosa para uma cotacao que ja saiu (sem numeros). */
export function cotadoIntroPrompt(planoId: string): string {
  return (
    `Apresente em UMA frase curta e calorosa a cotação do plano "${planoId}" que já saiu. ` +
    `NÃO escreva nenhum número nem valor.`
  );
}

/** Pede uma mensagem curta e empatica explicando a recusa (sem citar precos nem alternativa). */
export function recusaPrompt(motivo: string): string {
  return (
    `O sistema recusou a cotação. Motivo (do sistema): "${motivo}". ` +
    `Escreva uma mensagem curta e empática explicando isso ao lead, sem citar preços ` +
    `nem oferecer alternativa de valor.`
  );
}

/**
 * Gera prosa com o draft-agent, degradando para `fallback` se o modelo falhar ou vier vazio.
 * Centraliza o padrao try/catch que antes se repetia em cada branch do caminho de cotacao.
 */
export async function draftOrFallback(prompt: string, fallback: string): Promise<string> {
  try {
    const draft = await draftAgent.generate(prompt);
    const text = draft.text?.trim();
    if (text) return text;
  } catch {
    /* mantem o fallback */
  }
  return fallback;
}
