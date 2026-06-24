import { sendMessage } from '../channels/omni/omni-client';
import { trace } from '../platform/trace';
import { currentOmniContext } from '../platform/request-context';
import { mergeState } from '../lead/flow-state';
import { speak, SpeakError, type Turn } from '../language/voice/speak';

/**
 * Handoff para atendente humano (R5) — funcao pura do backend, nao uma tool do LLM.
 *
 * Dois caminhos de entrada, uma execucao (arquitetura §7):
 * - deterministico: `/quote` `indisponivel` apos os retries (R5.1) — branch de codigo;
 * - flagrado pelo modelo: extraction devolve `precisa_humano` (R5.2) — casos de intencao.
 *
 * Execucao: para o loop, a VOZ tranquiliza o lead (situacao=handoff), o codigo empurra um resumo
 * do caso para o operador (OPERATOR_NUMBER via REST do omni) e fixa status=handed_off. Sem
 * re-loop (R5.3).
 *
 * HARD RULE — zero fala ao lead em codigo. A reassurance e FALADA pela voz; nao ha string
 * estatica de reassurance. Se a voz cair (SpeakError) OU `operatorOnly` estiver setado (a voz ja
 * caiu antes, ou e handoff puramente deterministico de outage), o lead NAO recebe nada — so o
 * operador e notificado (operator-only). A notificacao ao operador e o caseSummary sao ops-facing
 * (fora da hard rule) e PERMANECEM em codigo. NAO ha recursao: a falha da voz aqui nunca chama
 * handoff de novo, so vira operator-only.
 */

const OPERATOR_NUMBER = process.env.OPERATOR_NUMBER; // JID/numero do atendente humano

export type HandoffMotivo =
  | 'cotacao_indisponivel'
  | 'pedido_humano'
  | 'negociacao_preco'
  | 'fora_das_regras'
  | 'reclamacao_ou_juridico'
  | 'baixa_confianca';

export interface HandoffArgs {
  /**
   * O turno em andamento — necessario para a voz falar a reassurance (speak). Opcional: um
   * handoff puramente deterministico sem turno (ou ja sem voz) roda operator-only.
   */
  turn?: Turn;
  chatId: string;
  /** Destino do lead (chat). */
  to: string;
  motivo: HandoffMotivo | string;
  /** Resumo do caso para o operador (dados coletados + contexto). Ops-facing. */
  resumo: string;
  instanceId?: string;
  replyTo?: string;
  /** Se true, NAO fala ao lead — so notifica o operador (voz indisponivel ou outage puro). */
  operatorOnly?: boolean;
}

export async function executeHandoff(args: HandoffArgs): Promise<void> {
  const ctx = currentOmniContext();

  // 1. Reassurance ao lead — FALADA pela voz (R5.3). Pulada se operatorOnly ou se a voz cair.
  let lead_avisado = false;
  if (!args.operatorOnly && args.turn) {
    try {
      await speak(args.turn, 'handoff', {});
      lead_avisado = true;
    } catch (err) {
      // Voz caiu na reassurance -> segue operator-only (sem string estatica). Sem recursao.
      if (!(err instanceof SpeakError)) throw err;
    }
  }

  // 2. Empurra o resumo do caso para o operador (push proativo), se configurado. Ops-facing.
  let operador_notificado = false;
  if (OPERATOR_NUMBER) {
    const msg =
      `🔔 Handoff (${args.motivo})\n` +
      `Chat: ${args.chatId} | trace: ${ctx?.traceId ?? '-'}\n\n` +
      args.resumo;
    const res = await sendMessage(OPERATOR_NUMBER, msg);
    operador_notificado = res.ok;
  }

  // 3. Registra no trace e fecha o estado (terminal).
  trace({
    kind: 'handoff',
    traceId: ctx?.traceId,
    chatId: args.chatId,
    motivo: args.motivo,
    resumo: args.resumo, // redatado pelo logger
    lead_avisado,
    operator_only: args.operatorOnly ?? false,
    operador_notificado,
  });

  await mergeState(args.chatId, { status: 'handed_off' });
}
