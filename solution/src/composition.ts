import type { Config } from "./config";
import { MastraPerceptionAgent } from "./infra/llm/perception-agent";
import { MastraVoiceAgent } from "./infra/llm/voice-agent";
import { PgChannelAddressBook } from "./infra/messaging/outbound/channel-address-book";
import { OmniMessagingGateway } from "./infra/messaging/outbound/messaging-gateway";
import { PgInboundBuffer } from "./infra/pg/inbound-buffer";
import { PgLeadRepository } from "./infra/pg/lead-repository";
import { HttpQuoteGateway } from "./infra/quote/quote-gateway";
import type { Deps } from "./platform/deps";

/**
 * Composition root — the ONE place that depends on infra. Wires every domain port to its concrete
 * adapter and hands the use case a fully-built `Deps`. Domain/use-case code stays infra-blind:
 * swapping an adapter (pg→other store, omni→another channel) is a change only here.
 */
export function buildDeps(config: Config): Deps {
  // The omni REST connection config.
  const omniClientConfig = {
    apiUrl: config.OMNI_API_URL,
    apiKey: config.OMNI_API_KEY,
    instanceId: config.OMNI_INSTANCE_ID,
  };
  // C3: written by the inbound webhook, read by the outbound messaging gateway — one instance shared.
  const channelAddressBook = new PgChannelAddressBook();
  return {
    config,
    leadRepository: new PgLeadRepository(),
    perceptionAgent: new MastraPerceptionAgent(),
    quoteGateway: new HttpQuoteGateway(config.QUOTE_API_URL),
    voiceAgent: new MastraVoiceAgent(),
    messagingGateway: new OmniMessagingGateway(
      omniClientConfig,
      config.OPERATOR_NUMBER,
      channelAddressBook,
    ),
    inboundBuffer: new PgInboundBuffer(),
    channelAddressBook,
  };
}
