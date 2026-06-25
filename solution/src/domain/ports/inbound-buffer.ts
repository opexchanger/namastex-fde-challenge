/**
 * R9.2/R9.3 — buffer of messages that arrive while a quote is in flight. A quote turn can take
 * 20s+ (retries + backoff, R3); a message arriving in that window must NOT start a second pipeline
 * (R9.1). We persist it here and drain it, in order, once the quote resolves.
 *
 * Keyed by leadId (the backend flow-state owns the guard, R9.4 — not omni, not prose).
 */

/** The minimum to replay a turn through the use case (leadId is the key). */
export interface BufferedMessage {
  leadMessage: string;
  isMedia?: boolean;
}

export interface InboundBuffer {
  /** Persist a message received during an in-flight quote (R9.2). */
  buffer(leadId: string, message: BufferedMessage): Promise<void>;
  /** Remove and return the buffered messages in arrival order (R9.3). Atomic read-delete. */
  drain(leadId: string): Promise<BufferedMessage[]>;
}
