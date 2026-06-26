import type { LeadStatus } from "../models/lead";

/** Structured (non-voice) snapshot handed to a human operator on handoff. */
export type LeadCaseSummary = {
  id: string;
  status: LeadStatus;
  age: string | null;
  carYear: string | null;
  cep: string | null;
};

/**
 * Transport to the external messaging system. Carries no channel vocabulary.
 *
 * `traceId` is the inbound turn's correlation id (origin: omni webhook). Threaded through so every
 * outbound trace maps back to the message that caused it. An outbound with NO traceId then reads as
 * "not driven by a fresh inbound" = orphan = bug signal. Optional: the domain may call with none.
 */
export interface MessagingGateway {
  send(leadId: string, text: string, traceId?: string): Promise<void>;
  notifyOperator(
    summary: LeadCaseSummary,
    reason: string,
    traceId?: string,
  ): Promise<void>;
}
