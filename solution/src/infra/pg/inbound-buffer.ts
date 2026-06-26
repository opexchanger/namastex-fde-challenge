import type {
  BufferedMessage,
  InboundBuffer,
} from "../../domain/ports/inbound-buffer";
import { db } from "../db";

/**
 * Postgres adapter for the R9 inbound buffer. Persists messages that arrive during an in-flight
 * quote and drains them, in arrival order, once it resolves. Own DDL, memoized (idempotent).
 */
let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  if (!ready) {
    ready = db
      .none(`
			CREATE TABLE IF NOT EXISTS inbound_buffer (
				id         bigserial   PRIMARY KEY,
				lead_id    text        NOT NULL,
				message    jsonb       NOT NULL,
				created_at timestamptz NOT NULL DEFAULT now()
			);
			CREATE INDEX IF NOT EXISTS inbound_buffer_lead_idx ON inbound_buffer (lead_id, id);
		`)
      .then(() => undefined);
  }
  return ready;
}

export class PgInboundBuffer implements InboundBuffer {
  async buffer(leadId: string, message: BufferedMessage): Promise<void> {
    await ensure();
    await db.none(
      `INSERT INTO inbound_buffer (lead_id, message) VALUES ($1, $2)`,
      [leadId, message],
    );
  }

  async drain(leadId: string): Promise<BufferedMessage[]> {
    await ensure();
    // Atomic read-order-delete in one tx so the drain neither loses nor duplicates.
    return db.tx(async (t) => {
      const rows = await t.manyOrNone<{ message: BufferedMessage }>(
        `SELECT message FROM inbound_buffer WHERE lead_id = $1 ORDER BY id`,
        [leadId],
      );
      if (rows.length > 0) {
        await t.none(`DELETE FROM inbound_buffer WHERE lead_id = $1`, [leadId]);
      }
      return rows.map((r) => r.message);
    });
  }
}
