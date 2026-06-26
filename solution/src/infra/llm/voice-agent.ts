import type { LeadContext, VoiceAgent } from "../../domain/ports/voice-agent";
import { voiceAgent } from "./agents/voice-agent";
import { buildContextNote } from "./context-note";

/**
 * VoiceAgent adapter — the single mouth, and the single WRITER of the conversation thread. It feeds
 * the agent its core persona/rules (those live on the agent definition) plus, per call, a compact
 * STATE NOTE (`buildContextNote`) as the `system` message — context, not a script. It returns the
 * redacted text; it does not push to the channel (the use case calls MessagingGateway.send).
 *
 * Memory is framework-owned (no hand-rolled saveMessages). When the turn carries the lead's words
 * (`leadText`), they are the generate message and Mastra auto-saves the pair: the lead's user turn +
 * the voice's assistant reply, both redacted (R6.1 at ingress; R6.3 via the output processor that
 * runs before persist). Ephemeral cues with no `leadText` (the quoting ack, the handoff message) run
 * readOnly — they reach the lead but don't enter history.
 *
 * Throws on an LLM failure (or empty output) so the use case degrades to operator-only handoff — no
 * code-authored lead message ever substitutes for the voice (hard rule).
 */
export class MastraVoiceAgent implements VoiceAgent {
  async perform(
    leadId: string,
    context: LeadContext,
    leadText?: string,
  ): Promise<string> {
    const system = buildContextNote(context);
    // Persist iff the turn has the lead's actual words to anchor a user turn. Otherwise (acks,
    // handoff) speak from `system` + history and don't write — a neutral cue would be junk history.
    const persist = !!leadText?.trim();
    const message = persist
      ? (leadText as string)
      : "(sem nova mensagem do lead nesta chamada)";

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
