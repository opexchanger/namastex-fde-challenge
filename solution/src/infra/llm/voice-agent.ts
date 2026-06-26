import type { Situation } from "../../domain/models/situation";
import type { VoiceAgent, VoiceProfile } from "../../domain/ports/voice-agent";
import { voiceAgent } from "./agents";
import { buildSystem } from "./situations";

/**
 * VoiceAgent adapter — the single mouth, and the single WRITER of the conversation thread. Steers
 * the voice by the per-call `system` (built from the Situation) and RETURNS the redacted text. It
 * does not push to the channel — the use case calls MessagingGateway.send, keeping "compose" and
 * "deliver" as separate ports.
 *
 * Memory is framework-owned (no hand-rolled saveMessages). When the turn carries the lead's words
 * (`leadText`), they are the generate message and Mastra auto-saves the pair: the lead's user turn
 * + the voice's assistant reply, both redacted (R6.1 at ingress; R6.3 via the output processor that
 * runs before persist). Ephemeral cues with no `leadText` (the `quoting` ack, the handoff message)
 * run readOnly — they reach the lead but don't enter history.
 *
 * Throws on an LLM failure (or empty output) so the use case degrades to operator-only handoff —
 * no code-authored lead message ever substitutes for the voice (hard rule).
 */
export class MastraVoiceAgent implements VoiceAgent {
  async perform(
    leadId: string,
    situation: Situation,
    profile: VoiceProfile,
    leadText?: string,
  ): Promise<string> {
    const system = buildSystem(situation, profile);
    // Persist iff the turn has the lead's actual words to anchor a user turn. Otherwise (acks,
    // handoff) speak from `system` + history and don't write — a neutral cue would be junk history.
    const persist = !!leadText?.trim();
    const message = persist
      ? (leadText as string)
      : "(responda conforme a situacao desta chamada)";

    const result = await voiceAgent.generate(message, {
      memory: {
        thread: leadId,
        resource: leadId,
        ...(persist ? {} : { options: { readOnly: true } }),
      },
      system,
    });

    const text = result.text?.trim() ?? "";
    if (!text) throw new Error("voz retornou vazio");
    return text; // already redacted by the output processor (R6.3), before persist and return
  }
}
