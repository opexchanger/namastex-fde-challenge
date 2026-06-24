import { sendMessage } from '../channels/omni/omni-client';
import { trace } from '../platform/trace';
import { currentOmniContext } from '../platform/request-context';
import { mergeState } from '../lead/flow-state';

/**
 * Handoff para atendente humano (R5) — funcao pura do backend, nao uma tool do LLM.
 *
 * Dois caminhos de entrada, uma execucao (arquitetura §7):
 * - deterministico: `/quote` `indisponivel` apos os retries (R5.1) — branch de codigo;
 * - flagrado pelo modelo: extraction devolve `precisa_humano` (R5.2) — casos de intencao.
 *
 * Execucao: para o loop, tranquiliza o lead, empurra um resumo do caso para o operador
 * (OPERATOR_NUMBER via REST do omni) e fixa status=handed_off. Sem re-loop (R5.3).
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
  chatId: string;
  /** Destino do lead (chat). */
  to: string;
  motivo: HandoffMotivo | string;
  /** Resumo do caso para o operador (dados coletados + contexto). */
  resumo: string;
  instanceId?: string;
  replyTo?: string;
}

const LEAD_REASSURANCE =
  'Vou te conectar com um(a) atendente da nossa equipe pra cuidar disso com você. ' +
  'Já passei seu caso e em breve alguém assume por aqui 🙏';

export async function executeHandoff(args: HandoffArgs): Promise<void> {
  const ctx = currentOmniContext();

  // 1. Tranquiliza o lead (R5.3).
  await sendMessage(args.to, LEAD_REASSURANCE, {
    instanceId: args.instanceId,
    replyTo: args.replyTo,
  });

  // 2. Empurra o resumo do caso para o operador (push proativo), se configurado.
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
    operador_notificado,
  });

  await mergeState(args.chatId, { status: 'handed_off' });
}
