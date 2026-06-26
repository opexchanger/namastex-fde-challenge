import { Lead, type LeadStatus } from "../../domain/models/lead";
import type { QuoteFigures } from "../../domain/ports/quote-gateway";
import type { LeadRepository } from "../../domain/repository/lead";
import { db } from "../db";

/**
 * Adapter Postgres (pgserve) da porta LeadRepository. UNICO ponto que conhece SQL/colunas/engine
 * — o dominio so fala `LeadRepository`. Trocar pgserve por outro Postgres = reescrever so isto.
 *
 * Persiste so o DOSSIE de cotacao + estado/flags de fluxo: NENHUMA PII em repouso (R6.2).
 * nome/telefone sao contexto ambiente do canal (chegam no payload a cada turno), nunca gravados.
 *
 * Schema (DDL) NAO mora aqui: e aplicado uma vez no boot por `infra/pg/schema.ts#migrate`. Este
 * adapter so consulta — assume a tabela existente (querying e schema lifecycle sao concerns
 * separados). Vide spec/reference/storage.md.
 */

interface LeadRow {
  id: string;
  status: string;
  age: string | null;
  cep: string | null;
  car_model: string | null;
  car_year: string | null;
  quoted_at: Date | null;
  quote_figures: QuoteFigures | null;
  refused_at: Date | null;
  refused_reason: string | null;
  invalid_at: Date | null;
  invalid_reason: string | null;
  escalated_to_human_at: Date | null;
  escalated_to_human_reason: string | null;
}

export class PgLeadRepository implements LeadRepository {
  async load(id: string): Promise<Lead | null> {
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
      quoteFigures: row.quote_figures ?? undefined,
      refusedAt: row.refused_at,
      refusedReason: row.refused_reason ?? undefined,
      invalidAt: row.invalid_at,
      invalidReason: row.invalid_reason ?? undefined,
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
    const a = lead.toAttrs();
    await db.none(
      `INSERT INTO leads
				(id, status, age, cep, car_model, car_year,
				 quoted_at, quote_figures, refused_at, refused_reason,
				 invalid_at, invalid_reason,
				 escalated_to_human_at, escalated_to_human_reason, updated_at)
			 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, now())
			 ON CONFLICT (id) DO UPDATE SET
				status                    = EXCLUDED.status,
				age                       = EXCLUDED.age,
				cep                       = EXCLUDED.cep,
				car_model                 = EXCLUDED.car_model,
				car_year                  = EXCLUDED.car_year,
				quoted_at                 = EXCLUDED.quoted_at,
				quote_figures             = EXCLUDED.quote_figures,
				refused_at                = EXCLUDED.refused_at,
				refused_reason            = EXCLUDED.refused_reason,
				invalid_at                = EXCLUDED.invalid_at,
				invalid_reason            = EXCLUDED.invalid_reason,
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
        a.quoteFigures ?? null,
        a.refusedAt ?? null,
        a.refusedReason ?? null,
        a.invalidAt ?? null,
        a.invalidReason ?? null,
        a.escalatedToHumanAt ?? null,
        a.escalatedToHumanReason ?? null,
      ],
    );
  }
}
