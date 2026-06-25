import type { LeadStatus } from "../models/lead";

/** Structured (non-voice) snapshot handed to a human operator on handoff. */
export type LeadCaseSummary = {
  id: string;
  status: LeadStatus;
  age: string | null;
  carYear: string | null;
  cep: string | null;
};

export interface OpsGateway {
  notifyOperator(summary: LeadCaseSummary, reason: string): Promise<void>;
}
