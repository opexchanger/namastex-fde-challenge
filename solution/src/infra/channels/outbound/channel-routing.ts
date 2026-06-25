import { store } from "../../../platform/persistence";

/**
 * Channel routing (C3) — resolves a domain `leadId` to a sendable omni address. The domain speaks
 * only `leadId` (personId??sender.id, an identity, not a WhatsApp JID); to push a reply the omni
 * outbound adapter needs the chat address + instance + last replyTo. The inbound channel adapter
 * upserts this each turn (it's channel context that arrives on every webhook); the messaging
 * gateway reads it.
 *
 * This is the ONLY place the leadId↔channel-address mapping is persisted — it keeps that
 * channel vocabulary out of the domain `leads` table (R6.2: identity stays channel-side).
 */

export interface ChannelRoute {
  instanceId: string;
  address: string; // omni `to` (JID/chatId)
  replyTo?: string;
}

let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  if (!ready) {
    ready = store.db
      .none(`
			CREATE TABLE IF NOT EXISTS lead_channel (
				lead_id     text PRIMARY KEY,
				instance_id text NOT NULL,
				address     text NOT NULL,
				reply_to    text,
				updated_at  timestamptz NOT NULL DEFAULT now()
			);
		`)
      .then(() => undefined);
  }
  return ready;
}

export async function upsertRoute(
  leadId: string,
  route: ChannelRoute,
): Promise<void> {
  await ensure();
  await store.db.none(
    `INSERT INTO lead_channel (lead_id, instance_id, address, reply_to, updated_at)
		 VALUES ($1, $2, $3, $4, now())
		 ON CONFLICT (lead_id) DO UPDATE SET
			instance_id = EXCLUDED.instance_id,
			address     = EXCLUDED.address,
			reply_to    = EXCLUDED.reply_to,
			updated_at  = now()`,
    [leadId, route.instanceId, route.address, route.replyTo ?? null],
  );
}

export async function getRoute(leadId: string): Promise<ChannelRoute | null> {
  await ensure();
  const row = await store.db.oneOrNone<{
    instance_id: string;
    address: string;
    reply_to: string | null;
  }>(
    `SELECT instance_id, address, reply_to FROM lead_channel WHERE lead_id = $1`,
    [leadId],
  );
  if (!row) return null;
  return {
    instanceId: row.instance_id,
    address: row.address,
    ...(row.reply_to ? { replyTo: row.reply_to } : {}),
  };
}
