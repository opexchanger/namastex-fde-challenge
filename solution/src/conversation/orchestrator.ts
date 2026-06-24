import type { WebhookPayload } from '../channels/omni/types';
import { deriveKeys, push } from '../channels/omni/keys';
import { trace } from '../platform/trace';
import { runWithOmniContext } from '../platform/request-context';
import { getState, mergeState } from '../lead/flow-state';
import { mergeProfile, caseSummary } from '../lead/profile';
import { bufferInbound, drainBuffer } from '../concurrency/inbound-buffer';
import { isMediaMarker, ASK_FOR_TEXT } from '../media/media';
import { runExtraction } from '../language/extraction/run-extraction';
import { type Extraction } from '../language/extraction/extraction-schema';
import { executeHandoff } from '../handoff/handoff-service';
import { quotePath } from './quote-path';
import { REACK_IN_FLIGHT, HANDED_OFF_NUDGE, GENERIC_FALLBACK, CEP_ASK, LLM_ERROR } from './copy';

/**
 * O ORQUESTRADOR (arquitetura §5) — a camada de aplicacao. Substitui o antigo `agent.generate`
 * do webhook e e o unico modulo do dominio que conhece o canal (consome WebhookPayload, empurra
 * bolhas via push).
 *
 * O backend e a maquina de estado: cada decisao de fluxo (guard de concorrencia R9, midia R8,
 * gate R1, branch de resultado R4, handoff R5) e CODIGO lendo campos estruturados do
 * flow-state. O LLM entra so como duas funcoes finas (language/): extracao e redacao. O preco
 * nunca passa pelo modelo (R2). Os concerns de cada decisao moram nos seus modulos; aqui fica
 * so a SEQUENCIA do turno.
 */

/** Roda o pipeline de um turno para um payload (texto JA redatado no ingresso, R6.1). */
async function runPipeline(payload: WebhookPayload): Promise<void> {
  const keys = deriveKeys(payload);
  const text = payload.content.text?.trim() || '';

  let state = await getState(keys.chatId);

  // --- Guard de concorrencia (R9): cotacao em andamento? bufferiza e sai. ---
  if (state.quote_in_flight) {
    await bufferInbound(keys.chatId, payload);
    await push(keys, REACK_IN_FLIGHT);
    return;
  }

  // --- Estado terminal: handed_off nao re-loopa (R5.3). ---
  if (state.status === 'handed_off') {
    await push(keys, HANDED_OFF_NUDGE);
    return;
  }
  // quoted/refused: reabre a coleta para follow-ups (ex.: trocar de plano).
  if (state.status === 'quoted' || state.status === 'refused') {
    state = await mergeState(keys.chatId, { status: 'collecting' });
  }

  // --- Guard de midia (R8): marcador? pede texto, nao avanca o perfil. ---
  if (isMediaMarker(text)) {
    await push(keys, ASK_FOR_TEXT);
    return;
  }

  // --- Extraction-run (LLM estruturado) + merge no perfil. ---
  let ex: Extraction;
  try {
    ex = await runExtraction(text || '[mensagem sem texto]', {
      thread: keys.thread,
      resource: keys.resource,
    });
  } catch (err) {
    trace({
      kind: 'error',
      chatId: keys.chatId,
      error: err instanceof Error ? err.message : 'erro na extracao',
    });
    await push(keys, LLM_ERROR);
    return;
  }
  state = await mergeProfile(keys.chatId, ex);

  // --- Handoff flagrado pelo modelo (R5.2). ---
  if (ex.precisa_humano) {
    await executeHandoff({
      chatId: keys.chatId,
      to: keys.to,
      motivo: 'pedido_humano',
      resumo: caseSummary(state, ex.motivo_humano ? `Motivo: ${ex.motivo_humano}` : undefined),
      instanceId: keys.instanceId,
      replyTo: keys.replyTo,
    });
    return;
  }

  // --- Gate R1: idade ∧ ano ∧ (cep presente ∨ cep_asked). ---
  const hasIdade = state.idade != null;
  const hasAno = state.veiculo_ano != null;
  if (!hasIdade || !hasAno) {
    await push(keys, ex.mensagem_sugerida?.trim() || GENERIC_FALLBACK);
    return;
  }
  if (state.cep == null && !state.cep_asked) {
    // Pergunta o CEP antes de cotar (R1.1) e marca cep_asked — cotar sem cep so depois disso.
    await mergeState(keys.chatId, { cep_asked: true });
    await push(keys, CEP_ASK);
    return;
  }

  // --- Gate passou: caminho de cotacao (R4). ---
  await quotePath(state, keys);
}

/**
 * Ponto de entrada do turno. Roda dentro do contexto omni (traceId/chatId) para o trace e
 * os servicos (quote/handoff) correlacionarem. Ao final do caminho de cotacao, drena o buffer
 * de mensagens que chegaram durante a janela (R9.3), em ordem, pelo pipeline normal.
 */
export async function handleTurn(payload: WebhookPayload): Promise<void> {
  const chatId = payload.chat.id;
  await runWithOmniContext(
    { traceId: payload.traceId, chatId, sender: payload.sender.name },
    async () => {
      try {
        await runPipeline(payload);
      } catch (err) {
        trace({
          kind: 'error',
          traceId: payload.traceId,
          chatId,
          error: err instanceof Error ? err.message : 'erro no pipeline',
        });
      }
    },
  );

  // Drena o buffer FORA do contexto deste turno: cada payload bufferizado tem o seu proprio
  // traceId e abre seu proprio contexto via handleTurn. Roda em ordem.
  const buffered = await drainBuffer(chatId).catch(() => [] as WebhookPayload[]);
  for (const next of buffered) {
    await handleTurn(next);
  }
}
