import { Lead } from "../domain/models/lead";
import type { Situation } from "../domain/models/situation";
import type { BufferedMessage } from "../domain/ports/inbound-buffer";
import type { LeadCaseSummary } from "../domain/ports/messaging-gateway";
import type { VoiceProfile } from "../domain/ports/voice-agent";
import type { Deps } from "../platform/deps";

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

  // R9.2: já existe uma cotação em andamento para este lead — bufferiza a mensagem e re-ack;
  // não inicia um segundo pipeline. Drenada em ordem quando a cotação resolve (R9.3).
  if (lead.isQuoting()) {
    await deps.inboundBuffer.buffer(lead.id, bufferable(input));
    return speak(lead, { kind: "quoting" }, deps);
  }

  // já cotado, mas ainda manda mensagem → nudge de re-engajamento
  if (lead.isQuoted())
    return speak(lead, { kind: "already_quoted" }, deps, input.leadMessage);

  // R8: mídia não avança o perfil
  if (input.isMedia) return speak(lead, { kind: "ask_for_text" }, deps);

  const perceptionResult = await deps.perceptionAgent.perform(
    input.leadId,
    input.leadMessage,
  );
  if (perceptionResult.isErr())
    return speak(lead, { kind: "error" }, deps, input.leadMessage);

  const extractedData = perceptionResult.value;

  lead.mergeData(extractedData);

  if (extractedData.needsHuman) {
    return escalate(
      lead,
      extractedData.humanReason ?? "lead requested a human",
      deps,
    );
  }

  // GATE R1
  if (!lead.canReceiveQuote()) {
    const missing = lead.missingFields();
    await deps.leadRepository.save(lead);
    return speak(lead, { kind: "collect", missing }, deps, input.leadMessage);
  }

  // QUOTE PATH — R9.1 lock atômico: vence collecting→quoting. Quem perde a corrida bufferiza.
  const acquired = await deps.leadRepository.tryBeginQuote(lead.id);
  if (!acquired) {
    await deps.inboundBuffer.buffer(lead.id, bufferable(input));
    return speak(lead, { kind: "quoting" }, deps);
  }
  lead.startQuoting(); // sincroniza o in-memory com o lock no banco
  await deps.leadRepository.save(lead);

  try {
    // ack (§6) — desacopla a UX da latência (a chamada pode levar até ~20s). Se a voz cair, o
    // speak já escalou operator-only (lead vira escalated) — não seguimos para a cotação.
    await speak(lead, { kind: "quoting" }, deps);
    if (!lead.isEscalatedToHuman()) {
      const outcome = await deps.quoteGateway.request({
        age: lead.age!,
        carModel: lead.carModel!,
        carYear: lead.carYear!,
        ...(lead.cep ? { cep: lead.cep } : {}),
      });

      // BRANCH R4 — o código decide, nunca o agente.
      switch (outcome.status) {
        case "quoted":
          lead.receiveQuote();
          await deps.leadRepository.save(lead);
          await speak(
            lead,
            { kind: "quote_ready", figures: outcome.figures },
            deps,
            input.leadMessage,
          );
          break;
        case "refused":
          lead.refuse(outcome.reason);
          await deps.leadRepository.save(lead);
          await speak(
            lead,
            { kind: "refused", reason: outcome.reason },
            deps,
            input.leadMessage,
          );
          break;
        case "invalid_data":
          lead.returnToCollecting();
          await deps.leadRepository.save(lead);
          await speak(lead, { kind: "invalid_data" }, deps, input.leadMessage);
          break;
        case "unavailable":
          await escalate(lead, "quote unavailable after retries", deps);
          break;
      }
    }
  } finally {
    // R9.3 — drena as mensagens que chegaram na janela, em ordem, pelo pipeline normal.
    const buffered = await deps.inboundBuffer.drain(lead.id);
    for (const next of buffered) {
      await processIncomingMessage(
        {
          leadId: lead.id,
          leadMessage: next.leadMessage,
          isMedia: next.isMedia,
        },
        deps,
      );
    }
  }
}

/** Reduz o input ao mínimo para reprocessar o turno depois (R9.2). */
function bufferable(input: ProcessIncomingMessageInput): BufferedMessage {
  return {
    leadMessage: input.leadMessage,
    ...(input.isMedia ? { isMedia: true } : {}),
  };
}

/**
 * A boca única: o único agente de voz, chamado de um único lugar. `leadText` (a mensagem do lead
 * neste turno) ancora a escrita na memória — quando presente, a voz persiste o par lead→resposta;
 * sem ele (acks de `quoting`, handoff) a voz fala mas não grava no histórico.
 */
async function speak(
  lead: Lead,
  situation: Situation,
  deps: Deps,
  leadText?: string,
): Promise<void> {
  try {
    const reply = await deps.voiceAgent.perform(
      lead.id,
      situation,
      toVoiceProfile(lead),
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
    const reply = await deps.voiceAgent.perform(
      lead.id,
      { kind: "handoff" },
      toVoiceProfile(lead),
    );
    await deps.messagingGateway.send(lead.id, reply);
  } catch {
    // operador já notificado — não tenta de novo
  }
}

// ---- presenters: domínio → DTOs das portas (não é responsabilidade da entidade) ----

function toVoiceProfile(lead: Lead): VoiceProfile {
  return {
    age: lead.age ?? null,
    cep: lead.cep ?? null,
    carModel: lead.carModel ?? null,
    carYear: lead.carYear ?? null,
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
