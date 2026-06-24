import { mergeState, type FlowState } from '../lead/flow-state';
import { tryAcquireQuoteLock, releaseQuoteLock } from '../lead/quote-lock';
import { caseSummary } from '../lead/profile';
import { requestQuote, type QuoteProfile } from '../quoting/quote-service';
import { renderPriceBlock } from '../quoting/price-block';
import { executeHandoff } from '../handoff/handoff-service';
import { push, type TurnKeys } from '../channels/omni/keys';
import {
  cotadoIntroPrompt,
  recusaPrompt,
  draftOrFallback,
} from '../language/drafting/prompts';
import {
  ACK_QUOTING,
  REACK_IN_FLIGHT,
  COTADO_INTRO_FALLBACK,
  PAYLOAD_INCONSISTENTE,
  recusaFallback,
} from './copy';

/**
 * O caminho de cotacao (arquitetura §6) — onde a instabilidade e tratada (R3/R4). Assume o
 * gate ja passou. Pega o lock atomico (R9.1), faz o ack, chama o /quote e ramifica no
 * resultado. Libera o lock ao final, em qualquer desfecho.
 *
 * Cada branch e CODIGO lendo o status estruturado do QuoteResult; o LLM (draft) so escreve a
 * frase de abertura/empatia, nunca um numero (R2.2). O bloco de preco e imutavel por codigo.
 */
export async function quotePath(state: FlowState, keys: TurnKeys): Promise<void> {
  // Lock atomico: se outro turno ja cota, bufferiza e sai (defesa extra; o guard de topo ja cobre).
  const got = await tryAcquireQuoteLock(keys.chatId);
  if (!got) {
    await push(keys, REACK_IN_FLIGHT);
    return;
  }

  try {
    await push(keys, ACK_QUOTING);

    const profile: QuoteProfile = {
      plano_id: state.plano_id ?? 'essencial',
      idade: state.idade as number,
      veiculo_ano: state.veiculo_ano as number,
      ...(state.cep ? { cep: state.cep } : {}),
      ...(state.data_inicio ? { data_inicio: state.data_inicio } : {}),
    };

    const result = await requestQuote(profile);

    switch (result.status) {
      case 'cotado': {
        // Bloco imutavel por codigo (R2.3); o draft so escreve a frase de abertura (sem numeros).
        const block = renderPriceBlock(result.payload);
        const intro = await draftOrFallback(
          cotadoIntroPrompt(state.plano_id ?? 'essencial'),
          COTADO_INTRO_FALLBACK,
        );
        await mergeState(keys.chatId, { status: 'quoted' });
        await push(keys, `${intro}\n\n${block}`);
        break;
      }
      case 'recusado': {
        const motivo = result.motivo ?? 'regras de aceitação';
        const msg = await draftOrFallback(recusaPrompt(motivo), recusaFallback(motivo));
        await mergeState(keys.chatId, { status: 'refused' });
        await push(keys, msg); // soft close — nao e handoff (R4)
        break;
      }
      case 'payload_invalido': {
        // Volta para coleta: algum dado esta inconsistente (R4).
        await mergeState(keys.chatId, { status: 'collecting' });
        await push(keys, PAYLOAD_INCONSISTENTE);
        break;
      }
      case 'indisponivel': {
        // Esgotou os retries -> handoff deterministico (R5.1).
        await executeHandoff({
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
  } finally {
    await releaseQuoteLock(keys.chatId);
  }
}
