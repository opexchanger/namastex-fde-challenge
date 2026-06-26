import type { LeadStatus } from "../models/lead";

/** Structured (non-voice) snapshot handed to a human operator on handoff. */
export type LeadCaseSummary = {
  id: string;
  status: LeadStatus;
  age: string | null;
  carYear: string | null;
  cep: string | null;
};

/** Transport to the external messaging system. Carries no channel vocabulary. */
export interface MessagingGateway {
  send(leadId: string, text: string): Promise<void>;
  notifyOperator(summary: LeadCaseSummary, reason: string): Promise<void>;
}

