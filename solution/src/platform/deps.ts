import type { Config } from "../config";
import type { InboundBuffer } from "../domain/ports/inbound-buffer";
import type { MessagingGateway } from "../domain/ports/messaging-gateway";
import type { PerceptionAgent } from "../domain/ports/perception-agent";
import type { QuoteGateway } from "../domain/ports/quote-gateway";
import type { VoiceAgent } from "../domain/ports/voice-agent";
import type { LeadRepository } from "../domain/repository/lead";
import type { ChannelAddressBook } from "../infra/messaging/outbound/channel-address-book";

/**
 * What the composition root injects into the use case and the infra adapters. Mostly domain ports
 * (domain owns the interfaces; infra implements them), plus a couple of composition-supplied infra
 * collaborators the channel adapters need — `config` and `channelAddressBook` — which are NOT domain
 * ports and are never touched by the use case. The wiring (buildDeps) lives in the composition root
 * (src/composition.ts), NOT here — the domain must not import infra.
 */
export interface Deps {
  config: Config;
  leadRepository: LeadRepository;
  perceptionAgent: PerceptionAgent;
  quoteGateway: QuoteGateway;
  voiceAgent: VoiceAgent;
  messagingGateway: MessagingGateway;
  inboundBuffer: InboundBuffer;
  /** Channel-side leadId→address map; written by the inbound webhook adapter (C3). */
  channelAddressBook: ChannelAddressBook;
}
