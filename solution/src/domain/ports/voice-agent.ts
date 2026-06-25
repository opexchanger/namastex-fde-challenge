import type { Situation } from "../models/situation";

/** Non-PII current profile values fed to the voice as context for phrasing. */
export type VoiceProfile = {
  age: string | null;
  cep: string | null;
  carModel: string | null;
  carYear: string | null;
};

/**
 * The single mouth. Renders a Situation into the lead-facing message. The
 * Situation→prompt translation (buildSystem) is the adapter's concern, not the
 * domain's. The voice owns the conversation thread (it auto-saves the turn).
 */
export interface VoiceAgent {
  /**
   * `leadId` keys the conversation thread the voice owns (R7.1). Pass the lead's
   * current message as `leadText` on a real turn so the adapter persists the
   * lead-turn + reply pair; omit it for ephemeral cues (acks, handoff) that
   * should reach the lead without entering history.
   */
  perform(
    leadId: string,
    situation: Situation,
    profile: VoiceProfile,
    leadText?: string,
  ): Promise<string>;
}
