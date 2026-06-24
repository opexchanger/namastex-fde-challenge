# Domain Rules — AutoSeguro Agent

Hard invariants for **our** solution. These are the **deterministic path**: rules the backend
enforces in code, not the agent in prose. The LLM never decides any of these. If an invariant
here conflicts with anything the agent produces, the backend wins.

Scope: this file describes only what we own. The quote-service is external and out of our
control — we depend on its *interface*, not its internal rules (see the box below).

---

## External dependency: quote-service interface

We do not replicate the quote-service's pricing rules (multipliers, plan prices, acceptance
bands) — they live in that service and may change without us. We depend only on its **seam**:

**Request** (`POST /quote`) — fields we must supply:

| Field | Required by service | Source |
|-------|---------------------|--------|
| `idade` | yes | extracted |
| `veiculo_ano` | yes | extracted |
| `plano_id` | defaulted (`essencial`) | extracted / default |
| `cep` | optional (affects price) | extracted |
| `data_inicio` | optional (affects pro-rata) | extracted |

**Response status → meaning** (what our flow branches on):

| HTTP | Our status | Deterministic? | Our action |
|------|-----------|----------------|------------|
| 200 | `cotado` | — | use the returned price (R2) |
| 422 | `recusado` | yes (business) | surface the service's `motivo`; **do not retry** |
| 400 | `payload_invalido` | yes (business) | fix/collect the bad field; **do not retry** |
| 5xx / timeout / network | `indisponivel` | no (transient) | retry, then handoff (R3, R4) |

Refusal reasons (age/vehicle out of range) are **passed through** from the service's `motivo`
string — we never hard-code the bands.

---

## R1 — Minimum profile to quote

The backend MAY call `/quote` only when these are present and valid:

- `idade` — int, **required**
- `veiculo_ano` — int, **required**
- `plano_id` — defaults to `essencial` if the lead never picks (agent may mention upgrades)
- `cep` — optional to the service, but **materially affects price** (risk-region surcharge);
  must be **asked** before quoting
- `data_inicio` — optional, affects first-payment pro-rata

**Profile-complete gate** = `idade` valid AND `veiculo_ano` valid AND (`cep` present OR
`cep_asked` is true). Computed by the backend from structured extraction output — never by the
agent asserting "I have enough."

**Why cep is in the gate (R1.1):** quoting without cep silently applies region multiplier 1.0
and can **underprice by up to 30%** on a real lead (e.g. dataset `conv_00000`, cep prefix `26`,
a high-risk prefix → 1.30 surcharge). The rubric's #1 axis is "quote correctly on the happy
path," so an unasked cep is a wrong quote, not a minor omission. We still allow quoting without
cep — but **only after it was explicitly asked and the lead omitted/declined it** (`cep_asked`
flag, R7.1). Never quote with an un-asked cep.

## R2 — Price integrity (the structural guardrail)

The invariant the whole architecture exists to protect.

- **R2.1** A price reaches the lead **only** from a successful `/quote` (200) response.
- **R2.2** The agent (LLM) is **never** given a tool, context, or value that lets it emit a
  number as a price. The extraction/draft runs see no quote payload.
- **R2.3** The price block — `premio_mensal`, `plano`, `franquia`, `coberturas`, `carência`,
  `pro-rata` — is rendered by **deterministic string templating** from the quote payload. The
  LLM only writes the natural-language wrapper *around* an immutable block; it cannot touch
  the figures.
- **R2.4** No price, estimate, range, or "around R$X" is ever stated when quote status is
  anything other than `cotado`.

## R3 — Quote-call resilience

The `/quote` service fails ~20% and is slow (~8s) ~10% on purpose.

- **R3.1** Per-attempt timeout **< 8s** (cut the slow call before it hangs the turn).
- **R3.2** Retry **only transient** failures (`indisponivel`: 5xx / timeout / network).
  Bounded attempts (e.g. 3) with backoff.
- **R3.3** **Never retry** `recusado` (422) or `payload_invalido` (400) — deterministic;
  repeating changes nothing.
- **R3.4** On retry exhaustion → `indisponivel` → handoff branch (R4). Never invent a price to
  fill the gap.

## R4 — Outcome → branch (the state machine)

Backend branches on quote outcome. The agent does not choose the branch.

| Status | Branch (deterministic) |
|--------|------------------------|
| `cotado` | render price block (R2.3) + LLM wrapper → push to lead |
| `recusado` | empathy message explaining the service's `motivo`. **No retry, no alternative price.** Soft close (not a handoff — a clean business "no") |
| `payload_invalido` | return to collection: identify the bad/missing field, ask for it |
| `indisponivel` | **handoff** (R5.1) |

## R5 — Handoff (explicit & defensável)

Two paths. Only the infra path is fully structural — state both honestly.

- **R5.1 — Deterministic (code branch):** `indisponivel` after retries → handoff. Cannot be
  skipped by the model.
- **R5.2 — Model-flagged (judgment):** extraction run returns `precisa_humano: true` for:
  explicit request for a human, price/discount negotiation, complaint, legal question,
  out-of-rules special case, or low extraction confidence. The model *flags*; the backend
  executes the handoff.
- **R5.3 — On handoff:** stop the agent loop, reassure the lead a human will take over, notify
  the operator (proactive push with case summary). **No re-loop** once handed off.

## R6 — PII handling (redact at ingress)

Dataset free-text carries CPF, e-mail, phone, placa loose in the body. None are needed to
quote (only `idade`, `veiculo_ano`, `cep`).

- **R6.1** Redact CPF / e-mail / phone / placa **at ingress** — before inbound text reaches
  conversation memory *or* the trace. PII then exists in cleartext **nowhere** on disk.
- **R6.2** The backend structured profile holds only non-PII fields (`idade`, `ano`, `cep`,
  `plano`).
- **R6.3** Never echo CPF / e-mail / phone / placa back to the lead.
- **R6.4** `cep` is kept (not PII, needed for pricing); only the four sensitive types are
  redacted.

## R7 — State & traceability

- **R7.1 — Two state stores, by purpose:**
  - *Conversation history* (LLM context) → Mastra Memory, thread per chat, **redacted** (R6.1).
  - *Structured profile + flow-state* (`{idade, ano, cep, plano}` + flags `cep_asked`,
    `quote_in_flight` + `status: collecting | quoting | quoted | refused | handed_off`) →
    backend store. The R1 gate, R4 branch, and R9 concurrency guard read **this**, never the
    prose history.
- **R7.2** Every event appends to a trace, correlated by `traceId` + `chatId`: inbound msg,
  outbound msg, each quote attempt (status + attempts + premio if cotado), handoff, error.
- **R7.3** The trace is the audit record for "what happened" — one full run is a deliverable.

## R8 — Non-text messages (media)

The dataset includes `image` / `audio` / `document` messages whose body is a **marker only**
(`[documento] CNH_frente.pdf`, `[audio] mensagem de voz (18s)`), with **no transcription**. We
do not process media — we degrade with elegance.

- **R8.1** Detect the media marker at ingress (message type ≠ text, or body is a bare marker).
- **R8.2** Never fabricate content from a media message — no inferring a CRLV's data, an
  audio's words, or a document's fields. Treat its informational content as **absent**.
- **R8.3** Degrade: ask the lead to send the needed data **as text**; if the media looks
  load-bearing for the case (e.g. a document for a non-quote request) or the lead insists on
  media, flag `precisa_humano` (R5.2).
- **R8.4** Media never advances the profile or trips the gate (R1) on its own.

## R9 — Per-chat concurrency (in-flight quote)

A quote turn can take 20s+ (retries + backoff, R3). The lead may send another message during
that window, arriving as a fresh webhook. omni's debounce protects *within* a turn, not
*between* turns during a long wait.

- **R9.1** At most **one** quote call in flight per chat. While `quote_in_flight` is true, an
  inbound message must **not** start a pipeline that fires a second `/quote`.
- **R9.2** Inbound during `status=quoting` → **buffer** the message (persist it) and optionally
  send a light re-ack ("já estou calculando, só um instante"). Do not process it as a turn yet.
- **R9.3** When the in-flight quote resolves (and its result is pushed), **drain** the buffer:
  run the normal pipeline over the buffered message(s) in order.
- **R9.4** The guard keys on the backend flow-state (`quote_in_flight`, R7.1), not on prose or
  on omni — it is ours to enforce.

---

## What is NOT in the deterministic path

Left to the LLM (language layer only):

- Extracting structured data from messy / out-of-order / multi-field messages.
- Judging ambiguity ("meu carro é um Corolla" — which year? → ask, or flag).
- Drafting natural, cordial PT-BR wrapper text.
- Flagging `precisa_humano` for intent-based handoff (R5.2) — a flag, not a decision.

Everything that is a flow decision, a price, or a business rule lives above this line.
