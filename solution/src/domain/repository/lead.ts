import type { Lead } from "../models/lead";

export interface LeadRepository {
  /** Busca o Lead persistido. `null` no primeiro contato (o use case decide criar). */
  load(id: string): Promise<Lead | null>;
  save(lead: Lead): Promise<void>;
  /**
   * R9.1 — lock atômico de cotação. Vira o status de `collecting`→`quoting` SÓ se ainda estava
   * `collecting` (ou cria a linha já `quoting` no primeiro contato), numa única operação atômica.
   * Retorna `true` se ESTE turno pegou o lock — duas mensagens concorrentes não disparam dois
   * `/quote`. NÃO pode ser um `save(lead)` de linha inteira (last-write-wins mataria o guard).
   */
  tryBeginQuote(leadId: string): Promise<boolean>;
}
