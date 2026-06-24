import { mergeState, type FlowState } from './flow-state';
import type { Extraction } from '../language/extraction/extraction-schema';

/**
 * Vistas derivadas do perfil do lead: aplicar o resultado da extracao no estado, e resumir o
 * caso (nao-PII) para o operador no handoff. Antes viviam soltas no orquestrador; sao logica de
 * lead, nao de fluxo.
 */

/** Mescla os campos extraidos no perfil do flow-state (so os preenchidos). */
export async function mergeProfile(chatId: string, ex: Extraction): Promise<FlowState> {
  const c = ex.campos ?? {};
  return mergeState(chatId, {
    ...(c.idade != null ? { idade: c.idade } : {}),
    ...(c.veiculo_ano != null ? { veiculo_ano: c.veiculo_ano } : {}),
    ...(c.cep != null ? { cep: c.cep } : {}),
    ...(c.plano_id != null ? { plano_id: c.plano_id } : {}),
    ...(c.data_inicio != null ? { data_inicio: c.data_inicio } : {}),
  });
}

/** Resumo nao-PII do caso para o operador no handoff. */
export function caseSummary(state: FlowState, extra?: string): string {
  const parts = [
    `idade=${state.idade ?? '?'}`,
    `ano=${state.veiculo_ano ?? '?'}`,
    `cep=${state.cep ?? '?'}`,
    `plano=${state.plano_id ?? 'essencial'}`,
    `status=${state.status}`,
  ];
  return `Dados coletados: ${parts.join(' | ')}.` + (extra ? ` ${extra}` : '');
}
