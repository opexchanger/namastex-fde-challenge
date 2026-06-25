import type { Lead } from "../models/lead";

export interface LeadRepository {
	/** Busca o Lead persistido. `null` no primeiro contato (o use case decide criar). */
	load(id: string): Promise<Lead | null>;
	save(lead: Lead): Promise<void>;
}
