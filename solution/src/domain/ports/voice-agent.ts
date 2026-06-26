import type { LeadStatus, QuoteRequiredField } from "../models/lead";
import type { QuoteFigures } from "./quote-gateway";

/**
 * A snapshot of the lead's state for the voice to read like an attendant glancing at their notes
 * ("anotações do sistema sobre este lead"). It is CONTEXT, not a script: it tells the agent WHAT IS
 * TRUE (status + data the agent can't see on its own), never WHAT TO SAY. The agent composes the
 * turn freely from this + the conversation history it already owns.
 *
 * Every field here is a projection of the Lead aggregate's state — the discriminated "Situation"
 * union is gone: the lead's own status machine is the single source of truth.
 */
export type LeadContext = {
  status: LeadStatus;
  age: string | null;
  cep: string | null;
  carModel: string | null;
  carYear: string | null;
  /** Fields still required to quote (encodes the gate rule, incl. cep optionality). */
  missing: QuoteRequiredField[];
  /** Present once status=quoted — the ONLY legitimate source of a spoken price (R2.1). */
  figures: QuoteFigures | null;
  refusedReason: string | null;
  invalidReason: string | null;
  escalatedReason: string | null;
};

/**
 * The single mouth. Renders the lead's current state into the lead-facing message. The state→note
 * translation is the adapter's concern; the voice owns the conversation thread (it auto-saves the
 * turn). Pass the lead's current message as `leadText` on a real turn so the adapter persists the
 * lead-turn + reply pair; omit it for ephemeral cues that should reach the lead without entering
 * history.
 */
export interface VoiceAgent {
  perform(
    leadId: string,
    context: LeadContext,
    leadText?: string,
  ): Promise<string>;
}
