import { Lead } from "../domain/models/lead";
import type { LeadCaseSummary } from "../domain/ports/messaging-gateway";
import type { LeadContext } from "../domain/ports/voice-agent";
import type { Deps } from "../infra/deps";

export type ProcessIncomingMessageInput = {
  leadId: string;
  leadMessage: string;
  isMedia?: boolean;
};

export default async function processIncomingMessage(
  input: ProcessIncomingMessageInput,
  deps: Deps,
): Promise<void> {
  const lead =
    (await deps.leadRepository.load(input.leadId)) ??
    Lead.create({ id: input.leadId });

  if (lead.isEscalatedToHuman()) return;

  // Already quoted: don't re-quote — just converse. The agent sees the quote in history + state.
  if (lead.isQuoted()) return speak(lead, deps, input.leadMessage);

  const extractMessageDataResult = await deps.perceptionAgent.perform(
    input.leadId,
    input.leadMessage,
  );
  // Perception itself failed: let the voice reply to the raw turn from history — no data merged this
  // turn, the lead simply restates. No special "error" state; the agent handles it naturally.
  if (extractMessageDataResult.isErr())
    return speak(lead, deps, input.leadMessage);

  const extractedData = extractMessageDataResult.value;

  lead.mergeData(extractedData);

  if (extractedData.needsHuman) {
    return escalate(
      lead,
      extractedData.humanReason ?? "lead requested a human",
      deps,
    );
  }

  if (!lead.canReceiveQuote()) {
    await deps.leadRepository.save(lead);
    return speak(lead, deps, input.leadMessage);
  }

  const acquiredQuoteLock = await deps.leadRepository.tryBeginQuote(lead.id);
  if (!acquiredQuoteLock) {
    // Another turn is mid-quote. Reload to reflect the true (quoting) state and let the agent
    // acknowledge it naturally — no scripted "estamos calculando".
    const current = (await deps.leadRepository.load(lead.id)) ?? lead;
    return speak(current, deps);
  }

  lead.startQuoting();
  await deps.leadRepository.save(lead);

  await speak(lead, deps);

  const quoteResult = await deps.quoteGateway.request({
    age: lead.age!,
    carModel: lead.carModel!,
    carYear: lead.carYear!,
    cep: lead.cep!,
  });

  switch (quoteResult.status) {
    case "quoted":
      lead.receiveQuote(quoteResult.figures);
      await deps.leadRepository.save(lead);
      await speak(lead, deps, input.leadMessage);
      break;
    case "refused":
      lead.refuse(quoteResult.refusedReason);
      await deps.leadRepository.save(lead);
      await speak(lead, deps, input.leadMessage);
      break;
    case "invalid_data":
      lead.markInvalidData(quoteResult.reason);
      await deps.leadRepository.save(lead);
      await speak(lead, deps, input.leadMessage);
      break;
    case "unavailable":
      await escalate(lead, "quote unavailable after retries", deps);
      break;
  }
}

async function speak(lead: Lead, deps: Deps, leadText?: string): Promise<void> {
  try {
    const reply = await deps.voiceAgent.perform(
      lead.id,
      toLeadContext(lead),
      leadText,
    );

    await deps.messagingGateway.send(lead.id, reply);
  } catch {
    // voz fora → handoff operator-only (sem string ao lead, sem recursão)
    await escalate(lead, "voice unavailable", deps, true);
  }
}

async function escalate(
  lead: Lead,
  reason: string,
  deps: Deps,
  operatorOnly = false,
): Promise<void> {
  lead.escalateToHuman(reason);
  await deps.leadRepository.save(lead);
  await deps.messagingGateway.notifyOperator(toCaseSummary(lead), reason);
  if (operatorOnly) return;
  try {
    const reply = await deps.voiceAgent.perform(lead.id, toLeadContext(lead));
    await deps.messagingGateway.send(lead.id, reply);
  } catch {
    // operador já notificado — não tenta de novo
  }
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
