import type { WebhookPayload } from '../channels/omni/types';
import { deriveKeys } from '../channels/omni/keys';
import { trace } from '../platform/trace';
import { runWithOmniContext } from '../platform/request-context';
import { getState, mergeState } from '../lead/flow-state';
import { mergeProfile, caseSummary } from '../lead/profile';
import { bufferInbound, drainBuffer } from '../concurrency/inbound-buffer';
import { isMediaMarker } from '../media/media';
import { runExtraction } from '../language/extraction/run-extraction';
import { type Extraction } from '../language/extraction/extraction-schema';
import { executeHandoff } from '../handoff/handoff-service';
import { speak, SpeakError, startTurn, type Turn } from '../language/voice/speak';
import { quotePath } from './quote-path';

/**
 * O ORQUESTRADOR (arquitetura §5) — a camada de aplicacao. O unico modulo do dominio que conhece
 * o canal (consome WebhookPayload, fala via speak/handoff).
 *
 * O backend e a maquina de estado: cada decisao de fluxo (guard de concorrencia R9, midia R8,
 * gate R1, branch de resultado R4, handoff R5) e CODIGO lendo campos estruturados do flow-state.
 * O LLM entra so como dois pensamentos finos: PERCEPCAO (extracao, readOnly) e VOZ (speak). O
 * codigo computa a `situacao`; a voz escreve TODA fala ao lead, incluindo as cifras (R2). NENHUMA
 * fala ao lead nasce em codigo (hard rule); o unico texto estatico que sobra e ops-facing
 * (caseSummary, notificacao ao operador no handoff).
 */

/** Campos minimos que ainda faltam para cotar (computados pelo codigo, nao pela percepcao). */
function faltantes(state: { idade: number | null; veiculo_ano: number | null; cep: string | null; cep_asked: boolean }): string[] {
  const out: string[] = [];
  if (state.idade == null) out.push('idade');
  if (state.veiculo_ano == null) out.push('veiculo_ano');
  if (state.cep == null && !state.cep_asked) out.push('cep');
  return out;
}

/** Roda o pipeline de um turno para um payload (texto JA redatado no ingresso, R6.1). */
async function runPipeline(payload: WebhookPayload): Promise<void> {
  const keys = deriveKeys(payload);
  const text = payload.content.text?.trim() || '';
  const turn = startTurn(keys, text, payload.event.id);

  let state = await getState(keys.chatId);

  // Helper: fala uma situacao; se a voz cair (SpeakError) -> handoff operator-only (sem string
  // estatica ao lead, hard rule). Retorna true se a voz falou; false se degradou para handoff.
  const trySpeak = async (
    situacao: Parameters<typeof speak>[1],
    ctx?: Parameters<typeof speak>[2],
  ): Promise<boolean> => {
    try {
      await speak(turn, situacao, ctx);
      return true;
    } catch (err) {
      if (err instanceof SpeakError) {
        await executeHandoff({
          chatId: keys.chatId,
          to: keys.to,
          motivo: 'cotacao_indisponivel',
          resumo: caseSummary(state, 'Voz indisponivel ao falar a situacao: ' + situacao),
          instanceId: keys.instanceId,
          replyTo: keys.replyTo,
          operatorOnly: true,
        });
        return false;
      }
      throw err;
    }
  };

  // --- Guard de concorrencia (R9): cotacao em andamento? bufferiza e re-ack contextual. ---
  if (state.quote_in_flight) {
    await bufferInbound(keys.chatId, payload);
    await trySpeak('cotando', { perfil: state });
    return;
  }

  // --- Estado terminal: handed_off nao re-loopa (R5.3). ---
  if (state.status === 'handed_off') {
    await trySpeak('ja_encaminhado', { perfil: state });
    return;
  }
  // quoted/refused: reabre a coleta para follow-ups (ex.: trocar de plano).
  if (state.status === 'quoted' || state.status === 'refused') {
    state = await mergeState(keys.chatId, { status: 'collecting' });
  }

  // --- Guard de midia (R8): marcador? pede texto, nao avanca o perfil. ---
  if (isMediaMarker(text)) {
    await trySpeak('pedir_texto', { perfil: state });
    return;
  }

  // --- PERCEPCAO (LLM estruturado, readOnly) + merge no perfil. ---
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
    // Percepcao falhou mas a voz pode estar de pe -> a voz pede desculpas/repetir (situacao=erro).
    // Se a voz tambem cair, trySpeak degrada para handoff operator-only.
    await trySpeak('erro', { perfil: state });
    return;
  }
  state = await mergeProfile(keys.chatId, ex);

  // --- Handoff flagrado pelo modelo (R5.2). A reassurance e FALADA pela voz (turn). ---
  if (ex.precisa_humano) {
    await executeHandoff({
      turn,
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
    await trySpeak('coletar', { perfil: state, faltantes: faltantes(state) });
    return;
  }
  if (state.cep == null && !state.cep_asked) {
    // Pergunta o CEP antes de cotar (R1.1) e marca cep_asked — cotar sem cep so depois disso.
    state = await mergeState(keys.chatId, { cep_asked: true });
    await trySpeak('coletar', { perfil: state, faltantes: ['cep'] });
    return;
  }

  // --- Gate passou: caminho de cotacao (R4). ---
  await quotePath(state, turn);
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

export type { Turn };
