/**
 * Copy (prosa fixa) das respostas do agente que NAO sao redigidas pelo LLM: acks, nudges,
 * fallbacks e perguntas deterministicas do fluxo. Antes vivia espalhada como constantes no topo
 * do orquestrador e como strings inline nos branches — separar a prosa da logica deixa o fluxo
 * legivel e a copy facil de revisar/ajustar de tom num lugar so.
 */

/** Ack ao iniciar o calculo da cotacao. */
export const ACK_QUOTING = 'Perfeito! Só um momento que já calculo sua cotação… ⏳';

/** Reack quando ja ha uma cotacao em voo (mensagem chegou na janela). */
export const REACK_IN_FLIGHT = 'Já estou calculando sua cotação, só um instante 🙏';

/** Nudge quando o caso ja foi para um humano (estado terminal, R5.3). */
export const HANDED_OFF_NUDGE =
  'Já encaminhei seu caso — um(a) atendente vai te responder por aqui em breve 🙏';

/** Fallback do gate quando faltam dados e o modelo nao sugeriu pergunta. */
export const GENERIC_FALLBACK =
  'Pode me confirmar sua idade, o ano do veículo e o seu CEP? Assim já consigo cotar 🙂';

/** Fallback da frase de abertura da cotacao, se o draft-agent falhar. */
export const COTADO_INTRO_FALLBACK = 'Prontinho! Segue sua cotação 👇';

/** Erro generico quando a extracao (LLM) falha — tranquiliza sem expor o erro. */
export const LLM_ERROR =
  'Tive um probleminha aqui do meu lado. Já estou verificando e te respondo em instantes 🙏';

/** Pergunta o CEP antes de cotar (R1.1). */
export const CEP_ASK =
  'Pra fechar a cotação certinha, qual é o seu CEP? O CEP ajusta o valor conforme a ' +
  'região (se preferir não informar, sigo mesmo assim).';

/** Volta para coleta quando o /quote acusou payload inconsistente (R4). */
export const PAYLOAD_INCONSISTENTE =
  'Acho que algum dado ficou inconsistente. Pode confirmar pra mim sua idade e o ano ' +
  'do veículo? Assim refaço a cotação certinha 🙂';

/** Fallback da mensagem de recusa, se o draft-agent falhar (motivo do sistema). */
export function recusaFallback(motivo: string): string {
  return `Pelas regras de aceitação não consigo seguir com esta cotação: ${motivo}`;
}
