import { store } from '../platform/persistence';
import { ensureSchema } from '../platform/schema';

/**
 * Flow-state store — a fonte de verdade estruturada do backend (R7.1).
 *
 * A spec inverte a arquitetura: o backend e a maquina de estado; o LLM e uma funcao de
 * linguagem sem estado. Por isso o gate (R1), o branch de resultado (R4) e o guard de
 * concorrencia (R9) leem ESTA tabela — nunca a prosa do historico. Roda no mesmo engine
 * autopg da Memory do Mastra (um pool so), via `store.db` (pg-promise).
 *
 * Por construcao a tabela so guarda campos nao-PII (idade, ano, cep, plano) + flags de fluxo
 * (R6.2): nada sensivel em repouso. A DDL vive em platform/schema; o lock de cotacao em
 * lead/quote-lock — este modulo so modela o lead e faz o CRUD.
 */

export type FlowStatus = 'collecting' | 'quoting' | 'quoted' | 'refused' | 'handed_off';

export interface FlowState {
  chat_id: string;
  idade: number | null;
  veiculo_ano: number | null;
  cep: string | null;
  plano_id: string | null;
  data_inicio: string | null;
  cep_asked: boolean;
  quote_in_flight: boolean;
  status: FlowStatus;
  updated_at: string;
}

/** Campos que podem ser mesclados no estado. Whitelist tambem guarda contra SQL injection. */
export interface StatePatch {
  idade?: number | null;
  veiculo_ano?: number | null;
  cep?: string | null;
  plano_id?: string | null;
  data_inicio?: string | null;
  cep_asked?: boolean;
  quote_in_flight?: boolean;
  status?: FlowStatus;
}

const MERGEABLE = new Set([
  'idade',
  'veiculo_ano',
  'cep',
  'plano_id',
  'data_inicio',
  'cep_asked',
  'quote_in_flight',
  'status',
]);

/** Le o estado do chat, criando a linha (defaults) na primeira interacao. */
export async function getState(chatId: string): Promise<FlowState> {
  await ensureSchema();
  return store.db.one<FlowState>(
    `INSERT INTO flow_state (chat_id) VALUES ($1)
     ON CONFLICT (chat_id) DO UPDATE SET chat_id = EXCLUDED.chat_id
     RETURNING *`,
    [chatId],
  );
}

/** Mescla campos no estado (so os definidos). Campo ausente = nao toca; null = limpa. */
export async function mergeState(chatId: string, patch: StatePatch): Promise<FlowState> {
  await ensureSchema();
  const cols = Object.keys(patch).filter(
    (k) => MERGEABLE.has(k) && (patch as Record<string, unknown>)[k] !== undefined,
  );
  if (cols.length === 0) return getState(chatId);

  await getState(chatId); // garante a linha
  const sets = cols.map((c, i) => `${c} = $${i + 2}`).join(', ');
  const vals = cols.map((c) => (patch as Record<string, unknown>)[c]);
  return store.db.one<FlowState>(
    `UPDATE flow_state SET ${sets}, updated_at = now() WHERE chat_id = $1 RETURNING *`,
    [chatId, ...vals],
  );
}
