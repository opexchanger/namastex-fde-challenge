import type { Result } from "../core/result";

/**
 * Result of reading one inbound message: extracted profile data AND intent
 * signals. Perception *signals* (e.g. needsHuman); it never decides flow and
 * never speaks — the use case decides (R5.2). camelCase domain shape; the
 * adapter maps the LLM/wire snake_case into this.
 */
export type ExtractedContext = {
  age?: string | null;
  cep?: string | null;
  carModel?: string | null;
  carYear?: string | null;
  needsHuman: boolean;
  humanReason?: string;
};

export type PerceptionError = { reason: string };

export interface PerceptionAgent {
  /**
   * `leadId` keys the conversation memory (thread/resource): a value said turns
   * ago still counts (R7.1). The adapter maps it to the Memory thread.
   * `traceId`: the inbound turn's correlation id, threaded so a perception error trace maps to the turn.
   */
  perform(
    leadId: string,
    text: string,
    traceId?: string,
  ): Promise<Result<ExtractedContext, PerceptionError>>;
}
