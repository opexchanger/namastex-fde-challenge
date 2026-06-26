import type { OutputProcessor } from "@mastra/core/processors";
import { redact } from "../../../domain/models/redact";

/**
 * R6.3 as a STORAGE guarantee. Mastra runs output processors BEFORE memory persists the turn
 * (docs-agents-processors: "Your processors run first, then memory persists messages"). So the
 * voice's prose is redacted by the domain `redact` on the way out — the persisted assistant turn,
 * the recalled history, and the value returned to the use case are all already clean.
 *
 * The domain owns the rule (pure `redact`); the framework owns the plumbing (when it runs). No
 * hand-rolled saveMessages — auto-save persists the redacted result.
 */
export const redactionProcessor: OutputProcessor = {
  id: "voice-pii-redaction",
  async processOutputResult({ messages }) {
    for (const m of messages) {
      for (const part of m.content.parts) {
        if (part.type === "text") part.text = redact(part.text);
      }
      if (typeof m.content.content === "string") {
        m.content.content = redact(m.content.content);
      }
    }
    return messages;
  },
};
