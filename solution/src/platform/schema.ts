import { store } from './persistence';

/**
 * Dono unico da DDL do backend (R7.1). Cria as tabelas de estado de fluxo (`flow_state`) e o
 * buffer de mensagens em voo (`inbound_buffer`) se faltarem. Memoizada: a primeira chamada
 * cria; as demais aguardam a mesma promise. Toda fn publica que consulta o banco chama isto
 * antes, entao nao dependemos de ordem de boot.
 *
 * Antes a DDL morava em `state/flow-state.ts` e o buffer (cuja logica vivia noutro arquivo)
 * dependia dela — dono dividido. Centralizamos aqui: o schema do banco e um concern de
 * plataforma, nao de um modulo de dominio especifico.
 */
let ready: Promise<void> | null = null;

export function ensureSchema(): Promise<void> {
  if (!ready) {
    ready = store.db
      .none(`
      CREATE TABLE IF NOT EXISTS flow_state (
        chat_id         text PRIMARY KEY,
        idade           integer,
        veiculo_ano     integer,
        cep             text,
        plano_id        text,
        data_inicio     text,
        cep_asked       boolean     NOT NULL DEFAULT false,
        quote_in_flight boolean     NOT NULL DEFAULT false,
        status          text        NOT NULL DEFAULT 'collecting',
        updated_at      timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS inbound_buffer (
        id         bigserial   PRIMARY KEY,
        chat_id    text        NOT NULL,
        payload    jsonb       NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS inbound_buffer_chat_idx ON inbound_buffer (chat_id, id);
    `)
      .then(() => undefined);
  }
  return ready;
}
