import type { Config } from "../../config";
import { PgLeadRepository } from "../../infra/pg/lead-repository";
import type { LeadRepository } from "../repository/lead";

export interface Deps {
	config: Config;
	leadRepository: LeadRepository;
}

export function buildDeps(config: Config): Deps {
	return {
		config,
		leadRepository: new PgLeadRepository(),
	};
}
