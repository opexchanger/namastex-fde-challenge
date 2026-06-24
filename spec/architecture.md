# Architecture — AutoSeguro Agent

How the solution is shaped, and why. Reads on top of [domain-rules.md](domain-rules.md);
R-numbers below cite the invariants this design exists to enforce.

---

## 1. Thesis: backend orchestrates, agent is a stateless language function

The flow is a **state machine in the backend**. The LLM is a component *inside* the pipeline,
not the maestro of it. It does two things only — two "thoughts" of one agent over a single
memory thread: **perceive** (extract structured data from messy text, read-only) and **speak**
(write all PT-BR prose to the lead, in one voice). Every flow decision — is the profile
complete, call the quote, hand off, which branch — is **code**, reading structured fields.

**Hard rule: ZERO lead-facing prose lives in code.** Every word that reaches the lead is
written by the voice agent; no code string is ever sent to the lead. Communication "feel" is a
selling point, so the voice is centralized in one persona and a canned string is a bug waiting
to happen. The boundary is the *lead-facing output*. Per-situation prompts and structured
context (profile, missing fields, figures) are prompt material — allowed. Ops-facing text
(operator notification, `caseSummary`) is **outside** this rule (it is an internal ops payload
addressed to the operator, not the lead) — not an exception, just out of scope.

Why this and not an agent-with-tools that orchestrates itself: the rubric's two hardest axes
are *"what happens when /quote fails"* and *"is the handoff criterion defensável."* An
autonomous agent mitigates those by prompt ("please don't invent a price"). This design keeps
them **structural where it counts** — the infra handoff is a code branch the model cannot skip
(R5.1), and the price now reaches the lead only when `status=cotado`, with figures drawn from
the 200 payload (**provenance**, R2.1). The trade we accept on v1: the voice now *emits* the
price (it writes the whole message, numbers included), so figure fidelity is no longer enforced
by isolation — it is guaranteed by provenance (code-gated source) and will be validated by
test/verification later, not by keeping the model blind to the number.

This is the workflow end of Anthropic's *Building Effective Agents* spectrum: predefined
steps, code orchestrates, LLM fills the judgment gaps. Correct when business rules are rigid
and a dependency is unstable — exactly this problem. The trade we accept: each LLM run is
stateless and loses the conversational thread, so state must persist outside the run (R7.1).
Cheap here, because we need persistence anyway.

## 2. Components & boundaries

```
  ┌────────────┐  webhook (fire-and-forget)   ┌─────────────────────────────┐
  │    omni    │ ───────────────────────────▶ │        OUR BACKEND          │
  │ (WhatsApp  │       200 immediately        │  ┌───────────────────────┐  │
  │  transport)│ ◀─────────────────────────── │  │  turn pipeline (§4)   │  │
  │            │                              │  │  redact→perceive→gate │  │   POST /quote
  │            │   REST push (all outbound)   │  │  →branch→speak        │  │ ──────────────▶ ┌──────────────┐
  │            │ ◀─────────────────────────── │  └───────────────────────┘  │                 │ quote-service│
  └────────────┘   /api/v2/messages/send      │   state: Memory + store     │ ◀────────────── │  (external)  │
                                              └─────────────────────────────┘                 └──────────────┘
                                                  │ LLM runs (perceive, speak) ▲
                                                  ▼ (figures fed to voice on    │
                                                 model (swappable)   200 — R2.1)
```

Boundaries:

- **omni** = transport only (WhatsApp in/out). Not the agent. Swap omni for a real instance
  at the same URL and nothing in the backend changes.
- **quote-service** = external, out of our control. We depend on its seam (request shape +
  status semantics), not its rules.
- **model** = a language primitive, two roles over one thread. **Perceive** sees redacted text +
  history, returns cold data, never speaks. **Speak** is the single voice — it receives the
  situational context (including the 200 figures on a quote) and writes every lead-facing word.

## 3. Stack & external boundaries (decisions)

| Choice | What | Why |
|--------|------|-----|
| **Runtime** | long-lived Node process (not serverless) | lets fire-and-forget processing run in-process after the 200; no queue infra needed (§4) |
| **Agent framework** | Mastra | gives the LLM-run primitive + Memory (history) out of the box; both runs go **readOnly** (`memory.options`) so neither auto-saves — the code owns thread writes via `saveMessages` (§5). `system`/`context` per-call inject the situation without becoming saved messages |
| **Transport** | omni webhook provider, **fire-and-forget mode** | omni's async mode: it POSTs and returns immediately, we reply via its REST. Required because LLM + retrying quote can exceed a sync round-trip |
| **Persistence** | **autopg** (embedded Postgres 18) — one engine for both stores; see §3.1 | zero-config local (no docker, no creds, unix socket), pgvector on tap, replicates to real PG for prod. Company-internal (automagik-dev) — consistent stack with omni |
| **Model** | swappable; recommend a current top-tier model (e.g. latest Claude) for PT-BR extraction reliability | agent is a thin language fn — model is a parameter, not architecture. Structured-output + nuance-in-Portuguese is the only quality bar |

### 3.1 Persistence (autopg)

One **autopg** instance backs all stateful data. autopg is automagik-dev's embedded
Postgres 18: native binary (`npx pgserve`), auto-provisions a DB per app, unix-socket auth
(no local credentials), pgvector built in, and async replication to a real Postgres for a
production path. Same org as omni — the stack stays internally consistent.

Three data concerns, deliberately split:

| Concern | Where | Notes |
|---------|-------|-------|
| **Conversation history** (LLM context) | Mastra Memory on autopg (`@mastra/pg`), `threadId` + `resourceId` (omni session key / personId) | **redacted** (R6.1); per-chat session mirrors omni's `per_chat`. Both LLM runs are **readOnly** — the code writes the thread via `saveMessages`: the redacted lead message enters once per turn (idempotent on `event.id`), each voice output as an assistant turn (a turn may hold N outputs, §5) |
| **Flow state + structured profile** (`{idade, ano, cep, plano}` + `status`) | our table on the same autopg DB | source of truth for the R1 gate and R4 branch — read structured, never prose (R7.1). Non-PII by construction (R6.2) |
| **Trace** (audit log) | append-only **JSONL file**, *not* autopg | deliverable-friendly + greppable (the "log of one run" artifact); **redacted** (R6.1) |

Why autopg over a libsql file or a docker Postgres: one engine for Memory + flow (no
second DB), zero-config local dev (no container, no creds), pgvector available if we add
semantic few-shot from the 2.5k-conversation dataset, and a clean prod story via its
replication. Nothing sensitive lives at rest — history is redacted, profile is non-PII (R6).

## 4. Ingress: fire-and-forget

omni is configured in **async mode** — it POSTs the webhook and ignores the HTTP body.

1. Webhook receives POST → returns **`200` immediately**.
2. Processing runs as an **unawaited async function** in the same long-lived process
   (`void handleTurn(...)`). No queue, no worker.
3. **Every** outbound — questions, ack, price, handoff — is delivered via omni REST
   `POST /api/v2/messages/send`. One egress path; no sync `{parts}`.

**Known limit (named on purpose):** in-process processing is **not crash-durable** — if the
process dies mid-turn, that turn's work is lost, no resume. Acceptable for this scope.
Production would move the quote job to a durable queue for crash-safety + retry-across-restart.

## 5. Per-turn pipeline

Each inbound message runs, with two deterministic front-guards before any LLM call. The three
stages: **perceive** (readOnly LLM) → **code** (merge, gate, branch, compute `situacao`) →
**voice** (readOnly LLM, writes the lead-facing message):

```
inbound
  │
  ├─ quote_in_flight? (R9) ──yes──▶ buffer msg + light re-ack; stop (drained after quote, §6)
  │                          no
  ├─ media marker? (R8) ─────yes──▶ situacao=pedir_texto → voice speaks; no profile advance
  │                          no
  ▼
redact (R6.1) ─▶ perceive run (readOnly) ─▶ merge into profile ─▶ gate (R1)
                                                                   │
               ┌────────────────────────────────────────────────────┤
   precisa_humano? (R5.2)        gate fails?                    gate passes?
         │                ┌──────────┴───────────┐                    │
      handoff (§7)   cep missing+un-asked    other field missing   quote path (§6)
      situacao=handoff  → set cep_asked        → situacao=coletar     situacao=cotando…
                          (R1.1), situacao=        │
                          coletar                  ▼
                            └────────────▶ voice run (readOnly) writes & pushes the message
```

- **concurrency guard (R9)** — one quote in flight per chat; mid-quote inbound is buffered,
  not re-processed, and drained after the quote resolves.
- **media guard (R8)** — `image`/`audio`/`document` carry a marker, no transcription. Never
  fabricate their content; the code sets `situacao=pedir_texto` and the **voice** asks for text
  (or `handoff` flags a human). Media never advances the profile.
- **redact** — strip CPF/email/phone/placa before anything persists (R6.1).
- **perceive run (readOnly)** — the LLM returns cold structured data only: `{campos,
  precisa_humano, motivo_humano, ambiguidade?}`. **It never speaks** — no `mensagem_sugerida`,
  no `faltando` (missing fields are computed by code from flow-state). Schema in
  [agent-contract.md](agent-contract.md). The code decides flow from these fields.
- **gate (R1)** — deterministic: `idade` ∧ `veiculo_ano` ∧ (`cep` present ∨ `cep_asked`). If
  cep is the only thing missing and was never asked, the turn sets `cep_asked` and `situacao=
  coletar` — we quote without cep only after the lead declines it (R1.1), never with an un-asked
  cep.
- **voice run (readOnly)** — one persona, steered by the computed `situacao` via per-call
  `system`. It writes every lead-facing word (the collection question, the ack, the price). Its
  output passes `redact` before the push (R6.3 as an output guarantee), then the code saves it
  to the thread via `saveMessages`.

**Situations (v1):** the code computes one enumerated `situacao` to steer the voice — `coletar`,
`cotando`, `cotacao_pronta`, `recusado`, `dado_inconsistente`, `handoff`, `erro`, `pedir_texto`
(media), `ja_encaminhado`. (`ainda_esperando` is **deferred** — it needs a timer, out of v1;
future work.) A single turn may emit more than one voice output (e.g. `cotando` then later
`cotacao_pronta`); each is saved as its own assistant turn.

**Extraction cadence (decision, revisit-flagged):** perception runs on **every inbound** while
status is `collecting`. After a terminal state (`quoted` / `refused` / `handed_off`) the
session is closed; a new inbound reopens collection or routes to a human. *Revisit when:* leads
routinely send post-quote follow-ups that should reopen quoting rather than restart — then add
an intent classifier at the front.

## 6. Quote path (the async crux)

Triggered when the gate passes. This is where instability is handled gracefully (R3).

```
enter quoting ─▶ set quote_in_flight=true (R9.1) ─▶ situacao=cotando → voice ack  [status=quoting]
              ─▶ POST /quote with retry+timeout (R3)
                    │
        ┌───────────┼───────────────────┬────────────────────┐
     cotado       recusado         payload_invalido       indisponivel
        │             │                   │                    │
  situacao=        situacao=         status→collecting      handoff (§7)
  cotacao_pronta   recusado          THEN situacao=         situacao=handoff
  (figures fed     (motivo, R4)      dado_inconsistente     [status=handed_off]
   to voice)                         (R4 — re-opens gate)
        │             │                   │
  voice writes   voice writes        voice asks for the
  the message    + soft close        bad field
  WITH numbers   [refused]           [collecting]
  [quoted]
```

- **ack** decouples UX from latency: the lead never stares at silence during an 8s slow call.
  The ack itself is a voice output (`situacao=cotando`), not a code string.
- **price is spoken, not rendered.** On a 200 the figures (`premio_mensal`, `plano`, `franquia`,
  `coberturas`, `carência`, `pro-rata`) are interpolated into the voice's per-call context and
  the voice writes the **whole** message including the numbers. Integrity is provenance, not
  isolation: the voice speaks a price only when `status=cotado`, sourced from the 200 payload
  (R2.1); figure fidelity is validated by test later (trade accepted, v1).
- **`payload_invalido` (400) closes the loop:** the code flips `status` back to `collecting`
  **before** the voice speaks `dado_inconsistente`, re-opening the gate so the corrected field
  re-enters collection (R4).
- retries, timeout, and the "never retry 422/400" rule live here in code (R3), never in the
  model.
- on resolve (any outcome): clear `quote_in_flight` and **drain** any buffered inbound (R9.3)
  through the normal pipeline, in order.

## 7. Handoff

Two entry paths, one execution (R5):

- **deterministic:** `indisponivel` after retries (R5.1) — code branch.
- **model-flagged:** `precisa_humano` from perception (R5.2) — intent cases.

Execution: stop the loop, the **voice** speaks the reassurance (`situacao=handoff`), the code
pushes a case summary to the operator (`OPERATOR_NUMBER` via REST), set `status=handed_off`. No
re-loop (R5.3).

**Voice unavailable → operator-only handoff.** If the LLM voice is down (total outage), handoff
goes **deterministic**: the operator is notified by the structured ops payload and the lead
receives **no static string at all** — a human takes over. The handoff reassurance is normally
spoken (`handoff`); if that voice call itself throws, it stays operator-only (no code-authored
lead message, by the hard rule).

## 8. State machine

```
        ┌──────────────┐  gate pass   ┌──────────┐  cotado    ┌────────┐
        │  collecting  │ ───────────▶ │ quoting  │ ─────────▶ │ quoted │ (terminal)
        └──────────────┘              └──────────┘            └────────┘
           ▲   │  ▲                      │   │
   incomplete  │  │ payload_invalido     │   │ recusado    ┌─────────┐
   (re-ask)────┘  └──────────────────────┘   └───────────▶ │ refused │ (terminal)
           │                                                └─────────┘
           │ precisa_humano / indisponivel        ┌─────────────┐
           └─────────────────────────────────────▶│ handed_off  │ (terminal)
                                                   └─────────────┘
```

`status` lives in the backend flow store (R7.1) and is the single source of truth for which
branch a turn takes. `collecting` carries the `cep_asked` sub-flag (R1.1); `quoting` holds the
`quote_in_flight` lock (R9) and buffers inbound until it resolves.

## 9. Degradation

| Failure | Behavior |
|---------|----------|
| `/quote` transient | retry+backoff (R3); ack already sent; on exhaustion → handoff |
| `/quote` refuses (422) | voice speaks an empathetic explanation (`recusado`); never a workaround price (R2.4) |
| perception errors (voice up) | code sets `situacao=erro`; the **voice** apologizes + asks to repeat; turn never hard-fails the chat |
| voice unavailable (LLM outage) | deterministic **operator-only** handoff; lead gets no static string (§7) |
| media message (no transcription) | `situacao=pedir_texto` → voice asks for the data as text, or `handoff` flags a human; never fabricate content (R8) |
| inbound mid-quote | buffer + light re-ack; no second quote; drain after resolve (R9) |
| process crash mid-turn | turn lost, not resumed (§4 known limit) |

## 10. Traceability

Every event appends to an append-only trace, correlated by `traceId` + `chatId` (R7.2):
inbound, outbound, each quote attempt (status + attempts + premio), handoff, error. PII
redacted (R6.1). One full run — collect → quote → price (or handoff) — is a deliverable.
