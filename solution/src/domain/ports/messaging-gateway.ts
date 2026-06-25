/** Transport to the external messaging system. Carries no channel vocabulary. */
export interface MessagingGateway {
  send(leadId: string, text: string): Promise<void>;
}
