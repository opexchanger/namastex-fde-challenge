import { err, ok, type Result } from "../../domain/core/result";
import type {
  ExtractedContext,
  PerceptionAgent,
  PerceptionError,
} from "../../domain/ports/perception-agent";
import { trace } from "../trace";
import { perceptionAgent } from "./agents/perception-agent";
import { type Extraction, extractionSchema } from "./schemas/extraction-schema";

/**
 * PerceptionAgent adapter — drives the readOnly extraction run and maps the extraction shape
 * (numeric age/year) into the domain ExtractedContext (string fields). The LLM never speaks: a
 * malformed object is an error the use case degrades on (situation=error), never a fabricated message.
 *
 * Memory is keyed by leadId (thread=resource=leadId): a value said turns ago still counts (R7.1).
 * readOnly => perception READS history to recall earlier values but never writes — the voice is the
 * sole writer of the conversation thread (it auto-saves the lead turn + reply). So perception's
 * structured output never pollutes the conversation.
 */
export class MastraPerceptionAgent implements PerceptionAgent {
  async perform(
    leadId: string,
    text: string,
    traceId?: string,
  ): Promise<Result<ExtractedContext, PerceptionError>> {
    try {
      const result = await perceptionAgent.generate(
        text.trim() || "[mensagem sem texto]", // placeholder for an empty/media-only turn
        {
          memory: {
            thread: leadId,
            resource: leadId,
            options: { readOnly: true },
          },
          structuredOutput: { schema: extractionSchema, errorStrategy: "warn" },
        },
      );
      const obj = result.object as Extraction | undefined;
      if (!obj) return err({ reason: "extraction returned no valid object" });
      return ok(toPerception(obj));
    } catch (e) {
      const reason = e instanceof Error ? e.message : "extraction error";
      trace({ kind: "error", traceId, chatId: leadId, error: reason });
      return err({ reason });
    }
  }
}

/** Extraction (numeric age/year) → domain ExtractedContext (string fields Lead.mergeData expects). */
function toPerception(ex: Extraction): ExtractedContext {
  const c = ex.profile ?? {};
  return {
    age: c.age != null ? String(c.age) : null,
    carYear: c.carYear != null ? String(c.carYear) : null,
    carModel: c.carModel ?? null,
    cep: c.cep ?? null,
    needsHuman: ex.needsHuman,
    ...(ex.humanReason ? { humanReason: ex.humanReason } : {}),
  };
}
