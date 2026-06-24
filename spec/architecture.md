# Architecture — AutoSeguro Agent

How the solution is shaped, and why. Reads on top of [domain-rules.md](domain-rules.md);
R-numbers below cite the invariants this design exists to enforce.

---

## 1. Thesis: backend orchestrates, agent is a stateless language function

The flow is a **state machine in the backend**. The LLM is a component *inside* the pipeline,
not the maestro of it. It does two things only: extract structured data from messy text, and
draft natural PT-BR prose. Every flow decision — is the profile complete, call the quote,
assert the price, hand off — is **code**, reading structured fields.

Why this and not an agent-with-tools that orchestrates itself: the rubric's two hardest axes
are *"what happens when /quote fails"* and *"is the handoff criterion defensável."* An
autonomous agent mitigates those by prompt ("please don't invent a price"). This design makes
them **structural** — the agent has no tool or context that *can* emit a price (R2), and the
infra handoff is a code branch the model cannot skip (R5.1). The difference between "I asked
the model not to" and "the model has no access to" is the whole point.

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
  │            │                              │  │  redact→extract→gate  │  │   POST /quote
  │            │   REST push (all outbound)   │  │  →branch→draft        │  │ ──────────────▶ ┌──────────────┐
  │            │ ◀─────────────────────────── │  └───────────────────────┘  │                 │ quote-service│
  └────────────┘   /api/v2/messages/send      │   state: Memory + store     │ ◀────────────── │  (external)  │
                                              └─────────────────────────────┘                 └──────────────┘
                                                  │ LLM runs (extract, draft) ▲
                                                  ▼ (no quote payload — R2.2) │
                                                 model (swappable)
```

Boundaries:

- **omni** = transport only (WhatsApp in/out). Not the agent. Swap omni for a real instance
  at the same URL and nothing in the backend changes.
- **quote-service** = external, out of our control. We depend on its seam (request shape +
  status semantics), not its rules.
- **model** = a language primitive. Sees redacted text and structured tasks; never a price.

## 3. Stack & external boundaries (decisions)

| Choice | What | Why |
|--------|------|-----|
| **Runtime** | long-lived Node process (not serverless) | lets fire-and-forget processing run in-process after the 200; no queue infra needed (§4) |
| **Agent framework** | Mastra | gives the LLM-run primitive + Memory (history) out of the box; agent stays a thin `generateObject` call, so the framework is not load-bearing |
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
| **Conversation history** (LLM context) | Mastra Memory on autopg (`@mastra/pg`), thread = `chatId`, resource = `personId` | **redacted** (R6.1); per-chat session mirrors omni's `per_chat` |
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

Each inbound message runs, with two deterministic front-guards before any LLM call:

```
inbound
  │
  ├─ quote_in_flight? (R9) ──yes──▶ buffer msg + light re-ack; stop (drained after quote, §6)
  │                          no
  ├─ media marker? (R8) ─────yes──▶ ask-for-text / flag precisa_humano; no profile advance
  │                          no
  ▼
redact (R6.1) ─▶ extraction run (LLM) ─▶ merge into profile ─▶ gate (R1)
                                                                 │
               ┌──────────────────────────────────────────────────┤
   precisa_humano? (R5.2)        gate fails?                  gate passes?
         │                ┌──────────┴───────────┐                  │
      handoff (§7)   cep missing+un-asked    other field missing  quote path (§6)
                     → ask cep, set            → push
                       cep_asked (R1.1)          mensagem_sugerida
```

- **concurrency guard (R9)** — one quote in flight per chat; mid-quote inbound is buffered,
  not re-processed, and drained after the quote resolves.
- **media guard (R8)** — `image`/`audio`/`document` carry a marker, no transcription. Never
  fabricate their content; degrade to ask-for-text or flag a human. Media never advances the
  profile.
- **redact** — strip CPF/email/phone/placa before anything persists (R6.1).
- **extraction run** — the LLM returns structured output: extracted fields, missing fields, a
  suggested next message, `precisa_humano` + reason. Schema in
  [agent-contract.md](agent-contract.md). Backend decides flow from these fields, not the prose.
- **gate (R1)** — deterministic: `idade` ∧ `veiculo_ano` ∧ (`cep` present ∨ `cep_asked`). If
  cep is the only thing missing and was never asked, the turn asks for cep and sets `cep_asked`
  — we quote without cep only after the lead declines it (R1.1), never with an un-asked cep.

**Extraction cadence (decision, revisit-flagged):** extraction runs on **every inbound** while
status is `collecting`. After a terminal state (`quoted` / `refused` / `handed_off`) the
session is closed; a new inbound reopens collection or routes to a human. *Revisit when:* leads
routinely send post-quote follow-ups that should reopen quoting rather than restart — then add
an intent classifier at the front.

## 6. Quote path (the async crux)

Triggered when the gate passes. This is where instability is handled gracefully (R3).

```
enter quoting ─▶ set quote_in_flight=true (R9.1) ─▶ push ack ("só um momento…")  [status=quoting]
              ─▶ POST /quote with retry+timeout (R3)
                    │
        ┌───────────┼───────────────┬────────────────────┐
     cotado       recusado     payload_invalido      indisponivel
        │             │               │                    │
   price block    empathy msg     back to            handoff (§7)
   (R2.3) +      (motivo, R4)    collection (R4)
   wrapper run                                      [status=handed_off]
        │             │               │
   push price    push + soft     push question
   [quoted]      close [refused]  [collecting]
```

- **ack** decouples UX from latency: the lead never stares at silence during an 8s slow call.
- **price block** is built by deterministic templating from the 200 payload (R2.3). A second
  LLM run writes only the cordial wrapper *around* the immutable block — it cannot alter a
  figure (R2.2).
- retries, timeout, and the "never retry 422/400" rule live here in code (R3), never in the
  model.
- on resolve (any outcome): clear `quote_in_flight` and **drain** any buffered inbound (R9.3)
  through the normal pipeline, in order.

## 7. Handoff

Two entry paths, one execution (R5):

- **deterministic:** `indisponivel` after retries (R5.1) — code branch.
- **model-flagged:** `precisa_humano` from extraction (R5.2) — intent cases.

Execution: stop the loop, push reassurance to the lead, push a case summary to the operator
(`OPERATOR_NUMBER` via REST), set `status=handed_off`. No re-loop (R5.3).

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
| `/quote` refuses (422) | empathetic explanation; never a workaround price (R2.4) |
| LLM run errors | push a friendly "um instante" + log error; turn never hard-fails the chat |
| media message (no transcription) | ask for the data as text, or flag a human; never fabricate content (R8) |
| inbound mid-quote | buffer + light re-ack; no second quote; drain after resolve (R9) |
| process crash mid-turn | turn lost, not resumed (§4 known limit) |

## 10. Traceability

Every event appends to an append-only trace, correlated by `traceId` + `chatId` (R7.2):
inbound, outbound, each quote attempt (status + attempts + premio), handoff, error. PII
redacted (R6.1). One full run — collect → quote → price (or handoff) — is a deliverable.
