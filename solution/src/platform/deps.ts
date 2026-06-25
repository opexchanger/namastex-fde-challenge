import type { Config } from "../config";
import type { InboundBuffer } from "../domain/ports/inbound-buffer";
import type { MessagingGateway } from "../domain/ports/messaging-gateway";
import type { OpsGateway } from "../domain/ports/ops-gateway";
import type { PerceptionAgent } from "../domain/ports/perception-agent";
import type { QuoteGateway } from "../domain/ports/quote-gateway";
import type { VoiceAgent } from "../domain/ports/voice-agent";
import type { LeadRepository } from "../domain/repository/lead";

/**
 * Injected ports. Domain owns the interfaces; infra implements them. The wiring
 * (buildDeps) lives in the composition root (src/composition.ts), NOT here — the
 * domain must not import infra.
 */
export interface Deps {
  config: Config;
  leadRepository: LeadRepository;
  perceptionAgent: PerceptionAgent;
  quoteGateway: QuoteGateway;
  voiceAgent: VoiceAgent;
  messagingGateway: MessagingGateway;
  opsGateway: OpsGateway;
  inboundBuffer: InboundBuffer;
}
