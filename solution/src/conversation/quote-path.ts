import { mergeState, type FlowState } from '../lead/flow-state';
import { tryAcquireQuoteLock, releaseQuoteLock } from '../lead/quote-lock';
import { caseSummary } from '../lead/profile';
import { requestQuote, type QuoteProfile } from '../quoting/quote-service';
import { executeHandoff } from '../handoff/handoff-service';
import { speak, SpeakError, type Turn } from '../language/voice/speak';

/**
 * O caminho de cotacao (arquitetura §6) — onde a instabilidade e tratada (R3/R4). Assume o
 * gate ja passou. Pega o lock atomico (R9.1), faz o ack (voz), chama o /quote e ramifica no
 * resultado. Libera o lock ao final, em qualquer desfecho.
 *
 * Cada branch e CODIGO lendo o status estruturado do QuoteResult; quem FALA e a voz (speak),
 * dirigida pela `situacao` do branch. Nao ha bloco de preco renderizado: em `cotado` as figuras
 * do payload 200 sao interpoladas no contexto da voz, que escreve a mensagem inteira COM os
 * numeros (proveniencia R2.1 — preco so sai em status=cotado). Se a voz cair (SpeakError) ->
 * handoff operator-only (sem string estatica ao lead, hard rule).
 */
export async function quotePath(state: FlowState, turn: Turn): Promise<void> {
  const { keys } = turn;

  const onSpeakError = async (situacao: string): Promise<void> => {
    await executeHandoff({
      chatId: keys.chatId,
      to: keys.to,
      motivo: 'cotacao_indisponivel',
      resumo: caseSummary(state, 'Voz indisponivel no caminho de cotacao: ' + situacao),
      instanceId: keys.instanceId,
      replyTo: keys.replyTo,
      operatorOnly: true,
    });
  };

  // Lock atomico: se outro turno ja cota, re-ack contextual e sai (defesa extra; o guard de topo cobre).
  const got = await tryAcquireQuoteLock(keys.chatId);
  if (!got) {
    try {
      await speak(turn, 'cotando', { perfil: state });
    } catch (err) {
      if (err instanceof SpeakError) await onSpeakError('cotando');
      else throw err;
    }
    return;
  }

  try {
    // Ack falado (situacao=cotando). status=quoting enquanto cota.
    await mergeState(keys.chatId, { status: 'quoting' });
    try {
      await speak(turn, 'cotando', { perfil: state });
    } catch (err) {
      if (err instanceof SpeakError) {
        await onSpeakError('cotando');
        return;
      }
      throw err;
    }

    const profile: QuoteProfile = {
      plano_id: state.plano_id ?? 'essencial',
      idade: state.idade as number,
      veiculo_ano: state.veiculo_ano as number,
      ...(state.cep ? { cep: state.cep } : {}),
      ...(state.data_inicio ? { data_inicio: state.data_inicio } : {}),
    };

    const result = await requestQuote(profile);

    try {
      switch (result.status) {
        case 'cotado': {
          // Preco FALADO pela voz, com as figuras do payload 200 (R2.1). Sem price-block.
          await mergeState(keys.chatId, { status: 'quoted' });
          await speak(turn, 'cotacao_pronta', {
            perfil: { ...state, plano_id: state.plano_id ?? 'essencial' },
            figuras: result.payload,
          });
          break;
        }
        case 'recusado': {
          const motivo = result.motivo ?? 'regras de aceitação';
          await mergeState(keys.chatId, { status: 'refused' });
          await speak(turn, 'recusado', { perfil: state, motivo }); // soft close — nao e handoff (R4)
          break;
        }
        case 'payload_invalido': {
          // Volta para coleta ANTES de falar: algum dado esta inconsistente (R4 — reabre o gate).
          state = await mergeState(keys.chatId, { status: 'collecting' });
          await speak(turn, 'dado_inconsistente', { perfil: state });
          break;
        }
        case 'indisponivel': {
          // Esgotou os retries -> handoff deterministico (R5.1). A reassurance e FALADA (turn).
          await executeHandoff({
            turn,
            chatId: keys.chatId,
            to: keys.to,
            motivo: 'cotacao_indisponivel',
            resumo: caseSummary(state, 'Sistema de cotação indisponível após retries.'),
            instanceId: keys.instanceId,
            replyTo: keys.replyTo,
          });
          break;
        }
      }
    } catch (err) {
      if (err instanceof SpeakError) await onSpeakError(result.status);
      else throw err;
    }
  } finally {
    await releaseQuoteLock(keys.chatId);
  }
}
