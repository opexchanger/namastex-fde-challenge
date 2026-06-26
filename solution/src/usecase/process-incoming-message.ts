import { Lead, type LeadStatus } from "../domain/models/lead";
import type { LeadCaseSummary } from "../domain/ports/messaging-gateway";
import type { ExtractedContext } from "../domain/ports/perception-agent";
import type { LeadContext } from "../domain/ports/voice-agent";
import type { Deps } from "../infra/deps";
import { buildContextNote } from "../infra/llm/context-note";
import { trace } from "../infra/trace";

export type ProcessIncomingMessageInput = {
  leadId: string;
  leadMessage: string;
  isMedia?: boolean;
  /** Inbound turn's correlation id (origin: omni webhook). Threaded onto every trace this turn emits. */
  traceId?: string;
};

/**
 * What the turn acted on, threaded into every `speak`/`escalate` so each outbound is traceable back
 * to the state that drove it. `statusAtLoad` is the lead status at LOAD time (before any transition
 * this turn applies) — a stale-read race shows up as a `turn` record whose statusAtLoad=collecting
 * lands after a `quoted` turn for the same chat.
 */
type TurnTrace = {
  traceId?: string;
  statusAtLoad: LeadStatus;
  extracted?: ExtractedContext;
};

export default async function processIncomingMessage(
  input: ProcessIncomingMessageInput,
  deps: Deps,
): Promise<void> {
  const lead =
    (await deps.leadRepository.load(input.leadId)) ??
    Lead.create({ id: input.leadId });

  // Capture the load-time status BEFORE any transition this turn applies — the diagnostic anchor
  // for the turn-overlap race (a stale-read turn fires with statusAtLoad behind the persisted state).
  const turn: TurnTrace = { traceId: input.traceId, statusAtLoad: lead.status };

  if (lead.isEscalatedToHuman()) return;

  // Already quoted: don't re-quote — just converse. The agent sees the quote in history + state.
  if (lead.isQuoted()) return speak(lead, deps, turn, input.leadMessage);

  const extractMessageDataResult = await deps.perceptionAgent.perform(
    input.leadId,
    input.leadMessage,
    input.traceId,
  );
  // Perception itself failed: let the voice reply to the raw turn from history — no data merged this
  // turn, the lead simply restates. No special "error" state; the agent handles it naturally.
  if (extractMessageDataResult.isErr())
    return speak(lead, deps, turn, input.leadMessage);

  const extractedData = extractMessageDataResult.value;
  turn.extracted = extractedData;

  lead.mergeData(extractedData);

  if (extractedData.needsHuman) {
    return escalate(
      lead,
      extractedData.humanReason ?? "lead requested a human",
      deps,
      turn,
    );
  }

  if (!lead.canReceiveQuote()) {
    await deps.leadRepository.save(lead);
    return speak(lead, deps, turn, input.leadMessage);
  }

  const acquiredQuoteLock = await deps.leadRepository.tryBeginQuote(lead.id);
  if (!acquiredQuoteLock) {
    // Another turn is mid-quote. Reload to reflect the true (quoting) state and let the agent
    // acknowledge it naturally.
    const current = (await deps.leadRepository.load(lead.id)) ?? lead;
    return speak(current, deps, turn);
  }

  lead.startQuoting();
  await deps.leadRepository.save(lead);

  await speak(lead, deps, turn);

  const quoteResult = await deps.quoteGateway.request(
    {
      age: lead.age!,
      carModel: lead.carModel!,
      carYear: lead.carYear!,
      cep: lead.cep!,
    },
    input.traceId,
  );

  switch (quoteResult.status) {
    case "quoted":
      lead.receiveQuote(quoteResult.figures);
      await deps.leadRepository.save(lead);
      await speak(lead, deps, turn, input.leadMessage);
      break;
    case "refused":
      lead.refuse(quoteResult.refusedReason);
      await deps.leadRepository.save(lead);
      await speak(lead, deps, turn, input.leadMessage);
      break;
    case "invalid_data":
      lead.markInvalidData(quoteResult.reason);
      await deps.leadRepository.save(lead);
      await speak(lead, deps, turn, input.leadMessage);
      break;
    case "unavailable":
      await escalate(lead, "quote unavailable after retries", deps, turn);
      break;
  }
}

async function speak(
  lead: Lead,
  deps: Deps,
  turn: TurnTrace,
  leadText?: string,
): Promise<void> {
  const ctx = toLeadContext(lead);
  traceTurn(lead, ctx, turn);
  try {
    const reply = await deps.voiceAgent.perform(lead.id, ctx, leadText);
    await deps.messagingGateway.send(lead.id, reply, turn.traceId);
  } catch {
    // voz fora → handoff operator-only (sem string ao lead, sem recursão)
    await escalate(lead, "voice unavailable", deps, turn, true);
  }
}

async function escalate(
  lead: Lead,
  reason: string,
  deps: Deps,
  turn: TurnTrace,
  operatorOnly = false,
): Promise<void> {
  lead.escalateToHuman(reason);
  await deps.leadRepository.save(lead);
  await deps.messagingGateway.notifyOperator(
    toCaseSummary(lead),
    reason,
    turn.traceId,
  );
  if (operatorOnly) return;
  try {
    const ctx = toLeadContext(lead);
    traceTurn(lead, ctx, turn);
    const reply = await deps.voiceAgent.perform(lead.id, ctx);
    await deps.messagingGateway.send(lead.id, reply, turn.traceId);
  } catch {
    // operador já notificado — não tenta de novo
  }
}

// ---- observability: one structured record per outbound, capturing what the turn acted on ----

/**
 * Emitted immediately before each lead-facing reply. Correlates the reply to its inbound (`traceId`)
 * and records the exact state that drove it: `statusAtLoad` (load-time status), the current `status`
 * (post-transition), which fields perception returned this turn, what is still `missing`, and the
 * rendered `LeadContext` note the voice reads. A turn-overlap race is then self-evident in the trace:
 * a record with statusAtLoad=collecting landing after a `quoted` record for the same chat. Pure
 * observability — emits the same `note` (non-PII facts) the voice already receives, nothing new.
 */
function traceTurn(lead: Lead, ctx: LeadContext, turn: TurnTrace): void {
  trace({
    kind: "turn",
    traceId: turn.traceId,
    chatId: lead.id,
    statusAtLoad: turn.statusAtLoad,
    status: lead.status,
    missing: ctx.missing,
    ...(turn.extracted
      ? {
          needsHuman: turn.extracted.needsHuman,
          extractedFields: presentFields(turn.extracted),
        }
      : {}),
    note: buildContextNote(ctx),
  });
}

/** Names the profile fields perception returned this turn (values are non-PII but omitted here). */
function presentFields(e: ExtractedContext): string[] {
  const fields: string[] = [];
  if (e.age != null) fields.push("age");
  if (e.cep != null) fields.push("cep");
  if (e.carModel != null) fields.push("carModel");
  if (e.carYear != null) fields.push("carYear");
  return fields;
}

// ---- presenters: domínio → DTOs das portas (não é responsabilidade da entidade) ----

function toLeadContext(lead: Lead): LeadContext {
  return {
    status: lead.status,
    age: lead.age ?? null,
    cep: lead.cep ?? null,
    carModel: lead.carModel ?? null,
    carYear: lead.carYear ?? null,
    missing: lead.missingFields(),
    figures: lead.figures,
    refusedReason: lead.refusedReason ?? null,
    invalidReason: lead.invalidReason ?? null,
    escalatedReason: lead.escalatedReason ?? null,
  };
}

function toCaseSummary(lead: Lead): LeadCaseSummary {
  return {
    id: lead.id,
    status: lead.status,
    age: lead.age ?? null,
    carYear: lead.carYear ?? null,
    cep: lead.cep ?? null,
  };
}
