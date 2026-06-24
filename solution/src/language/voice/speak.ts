import { voiceAgent, voiceMemory } from './voice-agent';
import { buildSystem, type Situacao, type SituationContext } from './situations';
import { redact } from '../../platform/redact';
import { type TurnKeys } from '../../channels/omni/keys';
import { sendReply } from '../../channels/omni/outbound';

/**
 * speak — a unica porta de fala ao lead (arquitetura §5). Dirige a VOZ por `situacao`, redata a
 * saida (R6.3), escreve o thread (saveMessages) e empurra a bolha (sendReply). Nenhuma fala ao
 * lead nasce em codigo: tudo vem do modelo.
 *
 * Modelo de escrita do thread (agent-contract §"Thread write model"):
 * - ambos os runs (percepcao e voz) sao readOnly: nenhum auto-salva. O CODIGO escreve via
 *   `saveMessages`. O id de mensagem do cliente E aceito (MastraDBMessage exige `id`), entao a
 *   mensagem do lead entra UMA vez por turno com id derivado de `event.id` -> reentrega e no-op
 *   (overwrite do mesmo id). O dedup de ingresso (webhook, set por event.id) segue como garantia
 *   primaria; este id idempotente e a defesa secundaria.
 * - 1 user-turn por turno: o texto do lead so e gravado na PRIMEIRA fala do turno. O `Turn`
 *   carrega um flag mutavel `userSaved`; falas seguintes do mesmo turno (ex.: cotacao_pronta
 *   depois do ack cotando) so gravam o turno do assistente.
 */

/** Lancado quando a chamada de voz (LLM) falha — o orquestrador degrada (handoff operator-only). */
export class SpeakError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = 'SpeakError';
  }
}

/**
 * O turno em andamento: as chaves do canal + o texto do lead (ja redatado no ingresso) + o
 * event.id (para o id idempotente do user-turn) + o flag de "user-turn ja gravado".
 */
export interface Turn {
  keys: TurnKeys;
  /** Texto do lead (redatado no ingresso). Vazio em turnos sem texto (ex.: midia). */
  leadText: string;
  /** event.id do omni — base do id idempotente do user-turn. */
  eventId: string;
  /** Mutavel: vira true apos gravar o user-turn (so na primeira fala do turno). */
  userSaved: boolean;
}

/** Constroi um Turn a partir das chaves + ingresso. */
export function startTurn(keys: TurnKeys, leadText: string, eventId: string): Turn {
  return { keys, leadText, eventId, userSaved: false };
}

let assistantSeq = 0;
function assistantMessageId(eventId: string): string {
  assistantSeq = (assistantSeq + 1) % Number.MAX_SAFE_INTEGER;
  return `out-${eventId}-${Date.now()}-${assistantSeq}`;
}

function textMessage(
  id: string,
  role: 'user' | 'assistant',
  thread: string,
  resource: string,
  text: string,
) {
  return {
    id,
    role,
    createdAt: new Date(),
    threadId: thread,
    resourceId: resource,
    content: { format: 2 as const, parts: [{ type: 'text' as const, text }], content: text },
  };
}

/**
 * Faz a voz falar para a `situacao` dada, com o `ctx` estruturado. Retorna o texto enviado.
 * Lanca `SpeakError` se a chamada de LLM falhar.
 */
export async function speak(
  turn: Turn,
  situacao: Situacao,
  ctx: SituationContext = {},
): Promise<string> {
  const { keys } = turn;
  const system = buildSystem(situacao, ctx);

  // Texto do lead como prompt da chamada. readOnly => nao e auto-salvo (o codigo grava abaixo).
  // Se o turno nao tem texto (ex.: midia, ou re-ack), damos um prompt neutro de "fale".
  const prompt = turn.leadText.trim() || '(sem texto do lead — fale conforme a situacao)';

  let raw: string;
  try {
    const result = await voiceAgent.generate(prompt, {
      memory: { thread: keys.thread, resource: keys.resource, options: { readOnly: true } },
      system,
    });
    raw = result.text?.trim() ?? '';
  } catch (err) {
    throw new SpeakError('voz indisponivel', err);
  }
  if (!raw) {
    throw new SpeakError('voz retornou vazio');
  }

  // R6.3 — redata a saida da voz ANTES do push (garantia de saida, nao so de ingresso).
  const safe = redact(raw);

  // Escrita do thread (saveMessages): user-turn 1x por turno (idempotente) + assistant-turn.
  const messages = [];
  if (!turn.userSaved && turn.leadText.trim()) {
    messages.push(
      textMessage(`in-${turn.eventId}`, 'user', keys.thread, keys.resource, turn.leadText),
    );
    turn.userSaved = true;
  }
  messages.push(
    textMessage(assistantMessageId(turn.eventId), 'assistant', keys.thread, keys.resource, safe),
  );
  await voiceMemory.saveMessages({ messages }).catch(() => {
    /* persistir o thread e best-effort: nao deve impedir a entrega ao lead */
  });

  // Empurra ao lead (sendReply ja faz o trace de outbound; passamos a situacao, R7.2).
  await sendReply(keys, safe, situacao);
  return safe;
}
