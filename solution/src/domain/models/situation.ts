import type { QuoteFigures } from "../ports/quote-gateway";
import type { QuoteRequiredField } from "./lead";

/**
 * The communication decision for a turn: given the lead's state + what happened,
 * what should we communicate. Not state (doesn't persist), not data (it's a
 * choice). A closed discriminated union so each variant carries exactly the
 * context that situation needs — impossible to pass `quote_ready` without figures.
 */
export type Situation =
  | { kind: "collect"; missing: QuoteRequiredField[] }
  | { kind: "quoting" } // R9: quote in-flight (buffered); unused until R9 lands
  | { kind: "quote_ready"; figures: QuoteFigures }
  | { kind: "refused"; reason: string }
  | { kind: "invalid_data" }
  | { kind: "handoff" }
  | { kind: "error" }
  | { kind: "ask_for_text" }
  | { kind: "already_quoted" };
