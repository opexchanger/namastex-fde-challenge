import { redact } from "../../../domain/models/redact";
import processIncomingMessage from "../../../usecase/process-incoming-message";
import type { Deps } from "../../deps";
import { enqueue } from "../../serial-by-key";
import { trace } from "../../trace";
import { type WebhookPayload, webhookPayloadSchema } from "./schema";

/**
 * Omni webhook handler (the integration seam), FIRE-AND-FORGET mode.
 *
 *   omni recebe msg no WhatsApp  ->  POST /omni/webhook (WebhookPayload)
 *   ACK imediato (202)            ->  o omni retorna na hora e IGNORA o corpo
 *   processamos no nosso tempo    ->  o use case decide e devolve cada bolha via REST do omni
 *
 * This is the ONE place that knows omni's wire shape — the "omni dies as an internal concept the
 * moment we receive its payload." It authenticates, deduplicates, REDACTS at ingress (R6.1), maps
 * the payload to the domain (`leadId`, `leadMessage`, `isMedia`), persists the channel route (C3),
 * and serializes turns per lead via `enqueue(leadId, ...)` (R9). Every flow decision lives in the
 * use case.
 *
 * TRANSPORT-AGNOSTIC: speaks a minimal WebhookRequest/WebhookResult; the bind to the HTTP server
 * lives in the composition root (src/mastra/index.ts).
 */

/** The minimum the handler needs from the inbound HTTP transport. */
export interface WebhookRequest {
  header(name: string): string | undefined;
  json(): Promise<unknown>;
}

/** Transport-neutral result. Missing `body` => empty body. */
export interface WebhookResult {
  status: number;
  body?: unknown;
}

/** leadId = stable cross-chat identity (personId), falling back to the sender JID. Never chatId. */
function deriveLeadId(p: WebhookPayload): string {
  return (
    p.executionContext?.identity?.personId ?? p.sender.personId ?? p.sender.id
  );
}

export async function omniWebhookHandler(
  req: WebhookRequest,
  deps: Deps,
): Promise<WebhookResult> {
  if (
    !isAuthorized(req.header("authorization"), deps.config.OMNI_WEBHOOK_SECRET)
  ) {
    trace({ kind: "error", error: "unauthorized" });
    return { status: 401, body: { error: "unauthorized" } };
  }

  const raw = await req.json().catch(() => null);
  const parsed = webhookPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    trace({
      kind: "error",
      error: "invalid_payload",
      detail: parsed.error.message,
    });
    return {
      status: 400,
      body: { error: "invalid_payload", detail: parsed.error.flatten() },
    };
  }

  const payload = parsed.data;
  const { traceId } = payload;
  const leadId = deriveLeadId(payload);
  const eventId = payload.event.id;
  // R6.1 — redact at ingress: no cleartext CPF/email/phone/placa reaches memory/trace/buffer.
  const leadMessage = redact(payload.content.text ?? "");

  // Idempotency: already processed => ACK without reprocessing.
  if (seenBefore(eventId)) {
    trace({
      kind: "message",
      direction: "inbound",
      traceId,
      chatId: leadId,
      dedup: eventId,
    });
    return { status: 202, body: { status: "duplicate_ignored" } };
  }

  // C3 — persist the leadId→channel address mapping so the messaging gateway can reach the lead.
  await deps.channelAddressBook
    .remember(leadId, {
      instanceId: payload.instance.id,
      address: payload.chat.id,
      ...(payload.executionContext?.source?.messageId
        ? { replyTo: payload.executionContext.source.messageId }
        : {}),
    })
    .catch((err) => {
      trace({
        kind: "error",
        traceId,
        chatId: leadId,
        error:
          err instanceof Error
            ? err.message
            : "failed to persist channel route",
      });
    });

  trace({
    kind: "message",
    direction: "inbound",
    traceId,
    chatId: leadId,
    sender: payload.sender.name,
    text: leadMessage,
  });

  // R9 — Serialized per-lead: one turn at a time per chat. ACK is still immediate;
  // the lane runs in the background. See src/infra/serial-by-key.ts.
  //
  // Ordering caveat: strict arrival-order requires reaching enqueue() in arrival order.
  // Two awaits precede this point (req.json, channelAddressBook.remember). In practice a
  // single chat's messages arrive sequentially, so order holds. If airtight ordering is
  // ever needed, enqueue earlier (capture order before the awaits).
  void enqueue(leadId, () =>
    processIncomingMessage(
      {
        leadId,
        leadMessage,
        isMedia: isMediaMarker(payload.content.text),
        traceId,
      },
      deps,
    ),
  ).catch((err) => {
    trace({
      kind: "error",
      traceId,
      chatId: leadId,
      error: err instanceof Error ? err.message : "background processing error",
    });
  });

  return { status: 202, body: { status: "accepted" } };
}

/** HEAD/GET healthcheck: omni HEADs the webhookUrl. 200, no body. */
export function omniWebhookHealth(): WebhookResult {
  return { status: 200 };
}

/**
 * Idempotencia do webhook do omni. O contrato entrega at-least-once (NATS) + retry em 5xx, entao
 * deduplicamos por `event.id`: o mesmo evento pode chegar mais de uma vez e nao deve reprocessar.
 *
 * LIMITACAO (durabilidade): o Set vive na memoria do processo — nao sobrevive a restart nem e
 * compartilhado entre instancias. Suficiente para single-process. Para HA, mover a marca de
 * "visto" para um store compartilhado com TTL (a propria Memory/Postgres, ou um SET no Redis).
 * TODO(durabilidade): trocar o Set in-memory por um store compartilhado quando for escalar.
 */
const SEEN_MAX = 2000;
const seen = new Set<string>();

/**
 * Registra o `eventId` e retorna `true` se ele JA tinha sido visto (duplicata a ignorar).
 * Check-and-mark atomico: na primeira vez marca e retorna `false`.
 */
export function seenBefore(eventId: string): boolean {
  if (seen.has(eventId)) return true;
  seen.add(eventId);
  if (seen.size > SEEN_MAX) seen.delete(seen.values().next().value as string);
  return false;
}

/**
 * Auth do webhook do omni. Se o secret (config.OMNI_WEBHOOK_SECRET) estiver setado, exige o header
 * `Authorization: Bearer <secret>`. Sem secret configurado = aberto (dev). O secret vem da config
 * validada via `deps` — nada de `process.env` aqui.
 */
/** Valida o header Authorization do request. Transport-agnostic: recebe o valor cru do header. */
export function isAuthorized(
  authHeader: string | undefined,
  secret: string | undefined,
): boolean {
  if (!secret) return true; // sem secret = aberto (dev)
  return (authHeader ?? "") === `Bearer ${secret}`;
}

/**
 * Media-marker detection (R8) — a CHANNEL concern. The dataset carries non-text messages whose
 * body is a bare marker, no transcription: `[documento] CNH_frente.pdf`, `[audio] ... (18s)`. The
 * channel flags these (`isMedia`) so the use case degrades (situacao=pedir_texto) without ever
 * fabricating content (R8.2); media never advances the profile (R8.4).
 */
const MEDIA_RE =
  /^\s*\[(image|imagem|audio|áudio|voice|document|documento|video|vídeo|sticker|figurinha|file|arquivo|location|localização|contact|contato)\b/i;

export function isMediaMarker(text: string | undefined | null): boolean {
  if (!text) return false;
  return MEDIA_RE.test(text);
}
