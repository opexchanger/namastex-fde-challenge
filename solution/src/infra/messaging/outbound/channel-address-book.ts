import { db } from "../../../platform/db";

/**
 * Channel address book (C3) — the persistent state of the Anti-Corruption Layer between the domain
 * identity (`leadId` = personId/sender.id, an identity, NOT a WhatsApp JID) and the channel address
 * needed to actually deliver a reply (chat JID + instance + last replyTo).
 *
 * It is NOT a domain port: the domain/use case never reference it. Only the inbound channel adapter
 * writes it (`remember`, each turn — channel context arrives on every webhook) and the outbound
 * messaging gateway reads it (`resolve`). Keeping it an explicit, injected building block — interface
 * + adapter, wired in the composition root — keeps the channel vocabulary out of the domain `leads`
 * table (R6.2: identity stays channel-side) without being a free-floating module.
 */

export interface ChannelRoute {
  instanceId: string;
  address: string; // omni `to` (JID/chatId)
  replyTo?: string;
}

export interface ChannelAddressBook {
  /** Upsert the leadId→channel-address mapping (inbound, every turn). */
  remember(leadId: string, route: ChannelRoute): Promise<void>;
  /** Resolve a leadId to its last known channel address (outbound). */
  resolve(leadId: string): Promise<ChannelRoute | null>;
}

/**
 * Postgres adapter (pgserve) for the address book — the ONLY place the leadId↔channel-address
 * mapping is persisted. Own DDL, memoized (idempotent): the first call creates the table; the rest
 * await the same promise. Every public op calls `ensure()` first — no boot-order dependency.
 */
export class PgChannelAddressBook implements ChannelAddressBook {
  private ready: Promise<void> | null = null;

  private ensure(): Promise<void> {
    if (!this.ready) {
      this.ready = db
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
    return this.ready;
  }

  async remember(leadId: string, route: ChannelRoute): Promise<void> {
    await this.ensure();
    await db.none(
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

  async resolve(leadId: string): Promise<ChannelRoute | null> {
    await this.ensure();
    const row = await db.oneOrNone<{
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
}
