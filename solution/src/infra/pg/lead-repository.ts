import { Lead, type LeadStatus } from "../../domain/models/lead";
import type { LeadRepository } from "../../domain/repository/lead";
import { db } from "../db";

/**
 * Adapter Postgres (pgserve) da porta LeadRepository. UNICO ponto que conhece SQL/colunas/engine
 * — o dominio so fala `LeadRepository`. Trocar pgserve por outro Postgres = reescrever so isto.
 *
 * Persiste so o DOSSIE de cotacao + estado/flags de fluxo: NENHUMA PII em repouso (R6.2).
 * nome/telefone sao contexto ambiente do canal (chegam no payload a cada turno), nunca gravados.
 *
 * DDL propria, memoizada (idempotente): a primeira chamada cria a tabela; as demais aguardam a
 * mesma promise. Toda operacao publica chama `ensure()` antes — nao dependemos de ordem de boot.
 */

let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  if (!ready) {
    ready = db
      .none(`
			CREATE TABLE IF NOT EXISTS leads (
				id                        text PRIMARY KEY,
				status                    text NOT NULL DEFAULT 'collecting',
				age                       text,
				cep                       text,
				car_model                 text,
				car_year                  text,
				quoted_at                 timestamptz,
				refused_at                timestamptz,
				refused_reason            text,
				escalated_to_human_at     timestamptz,
				escalated_to_human_reason text,
				updated_at                timestamptz NOT NULL DEFAULT now()
			);
		`)
      .then(() => undefined);
  }
  return ready;
}

interface LeadRow {
  id: string;
  status: string;
  age: string | null;
  cep: string | null;
  car_model: string | null;
  car_year: string | null;
  quoted_at: Date | null;
  refused_at: Date | null;
  refused_reason: string | null;
  escalated_to_human_at: Date | null;
  escalated_to_human_reason: string | null;
}

export class PgLeadRepository implements LeadRepository {
  async load(id: string): Promise<Lead | null> {
    await ensure();
    const row = await db.oneOrNone<LeadRow>(
      `SELECT * FROM leads WHERE id = $1`,
      [id],
    );
    if (!row) return null;
    return Lead.reconstitute({
      id: row.id,
      status: row.status as LeadStatus,
      age: row.age ?? undefined,
      cep: row.cep ?? undefined,
      carModel: row.car_model ?? undefined,
      carYear: row.car_year ?? undefined,
      quotedAt: row.quoted_at,
      refusedAt: row.refused_at,
      refusedReason: row.refused_reason ?? undefined,
      escalatedToHumanAt: row.escalated_to_human_at,
      escalatedToHumanReason: row.escalated_to_human_reason ?? undefined,
    });
  }

  /**
   * R9.1 — atomic lock via the `status` column. Inserts the row already `quoting` on first
   * contact, or flips `collecting`→`quoting` ONLY when still `collecting`. The conditional
   * UPDATE is atomic in Postgres: two concurrent turns cannot both win. Returns true iff this
   * call acquired. Touches only `status` — never clobbers a concurrent winner's profile.
   */
  async tryBeginQuote(leadId: string): Promise<boolean> {
    await ensure();
    const row = await db.oneOrNone<{ id: string }>(
      `INSERT INTO leads (id, status) VALUES ($1, 'quoting')
			 ON CONFLICT (id) DO UPDATE SET status = 'quoting', updated_at = now()
			   WHERE leads.status = 'collecting'
			 RETURNING id`,
      [leadId],
    );
    return row !== null;
  }

  async save(lead: Lead): Promise<void> {
    await ensure();
    const a = lead.toAttrs();
    await db.none(
      `INSERT INTO leads
				(id, status, age, cep, car_model, car_year,
				 quoted_at, refused_at, refused_reason,
				 escalated_to_human_at, escalated_to_human_reason, updated_at)
			 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now())
			 ON CONFLICT (id) DO UPDATE SET
				status                    = EXCLUDED.status,
				age                       = EXCLUDED.age,
				cep                       = EXCLUDED.cep,
				car_model                 = EXCLUDED.car_model,
				car_year                  = EXCLUDED.car_year,
				quoted_at                 = EXCLUDED.quoted_at,
				refused_at                = EXCLUDED.refused_at,
				refused_reason            = EXCLUDED.refused_reason,
				escalated_to_human_at     = EXCLUDED.escalated_to_human_at,
				escalated_to_human_reason = EXCLUDED.escalated_to_human_reason,
				updated_at                = now()`,
      [
        a.id,
        a.status,
        a.age ?? null,
        a.cep ?? null,
        a.carModel ?? null,
        a.carYear ?? null,
        a.quotedAt ?? null,
        a.refusedAt ?? null,
        a.refusedReason ?? null,
        a.escalatedToHumanAt ?? null,
        a.escalatedToHumanReason ?? null,
      ],
    );
  }
}
