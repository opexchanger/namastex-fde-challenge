# Glossary & language policy

One vocabulary for the project, so spec, code, and a fresh agent all speak the same words.
The **R-number** column is the link back to the rule in [domain-rules.md](domain-rules.md).

## Language policy

| Surface | Language | Why |
|---------|----------|-----|
| Domain types, state/enum values, our schema keys, identifiers | **English** | it's ours; one vocabulary, greppable |
| External `/quote` request body + 200-payload keys | **Portuguese** | the service's wire — not ours to rename; isolated in [src/infra/quote/](../../src/infra/quote/) |
| Lead-facing messages & model-steering prompts (`.describe()`, persona, state notes) | **Portuguese (PT-BR)** | the agent speaks Brazilian Portuguese — this is *content*, not a variable name |

Rule of thumb: a Portuguese **identifier** (type, field, enum value, function) outside `infra/quote/`
wire-mapping is a bug. Portuguese **prose** inside a prompt string is correct.

## Lead status (`LeadStatus`, [models/lead.ts](../../src/domain/models/lead.ts))

The single source of truth for which branch a turn takes (R7.1). All English.

| Value | Meaning | R |
|-------|---------|---|
| `collecting` | gathering the profile; |
| `quoting` | a `/quote` is in flight; one call per chat, inbound buffered until it resolves | R9 |
| `quoted` | priced (terminal); carries the `quoteFigures` | R2, R4 |
| `refused` | service said no by its acceptance rules (terminal); carries `refusedReason` | R4 |
| `invalid_data` | `/quote` rejected the data (400); carries `invalidReason`; re-quotable once corrected | R4 |
| `escalated` | handed off to a human (terminal); carries `escalatedReason` | R5 |

## Quote outcome (`QuoteOutcome.status`, [ports/quote-gateway.ts](../../src/domain/ports/quote-gateway.ts))

Our English labels for what the `/quote` call resolved to. The HTTP→status mapping lives in
[infra/quote/quote-gateway.ts](../../src/infra/quote/quote-gateway.ts).

| Our status | HTTP | Deterministic? | Action | R |
|-----------|------|----------------|--------|---|
| `quoted` | 200 | — | speak the returned price | R2 |
| `refused` | 422 | yes (business) | surface `motivo`; **no retry** | R3.3, R4 |
| `invalid_data` | 400 | yes (business) | set `status=invalid_data` with the reason; the agent asks to reconfirm; **no retry** | R3.3, R4 |
| `unavailable` | 5xx / timeout / network | no (transient) | retry, then handoff | R3, R4 |

## LeadContext (`LeadContext`, [ports/voice-agent.ts](../../src/domain/ports/voice-agent.ts))

There is **no `Situation` type**. The voice receives a `LeadContext` — a projection of the lead's
state — and [context-note.ts](../../src/infra/llm/context-note.ts) renders it as a per-turn note of
**facts** ("status: cotando", "faltam: idade, CEP", the figures). It is context, not a script: the
agent composes the turn freely from the note + conversation history. Every field is derived from the
`Lead` aggregate (`status`, profile, `missingFields()`, `figures`, the `*Reason` fields).

What used to be separate `Situation` kinds are now just the lead's `status` (see the table above)
plus its data. Two old kinds were deleted because the agent already has the information:
- `ask_for_text` — the media message is in the turn; the agent asks for text on its own (R8).
- `already_quoted` — the quote is in the conversation history; the agent re-engages on its own.

And the old `error` kind is gone: on a perception failure the use case just lets the voice reply to
the raw message from history (no special state).

## Profile fields

| Domain (EN) | Extraction schema (EN) | `/quote` wire (PT, kept) | Required to quote? |
|-------------|------------------------|--------------------------|--------------------|
| `age` | `profile.age` | `idade` | **yes** (R1) |
| `carYear` | `profile.carYear` | `veiculo_ano` | **yes** (R1) |
| `carModel` | `profile.carModel` | — (not sent) | **yes**, gate only (R1) |
| `cep` | `profile.cep` | `cep` | **yes** — hard gate field (R1, R1.1) |
| — | — | `plano_id` (defaults `essencial`) | no |
| — | — | `data_inicio` | no |

## External `/quote` wire (Portuguese — the service's contract, kept)

Request body keys: `idade`, `veiculo_ano`, `plano_id`, `cep`, `data_inicio`.
200-payload keys: `premio_mensal`, `plano`, `franquia`, `coberturas`, `carencia`, `pro_rata`.
Error fields: `motivo` (422), `detalhe` (400). All mapped to English domain shapes in
[infra/quote/quote-gateway.ts](../../src/infra/quote/quote-gateway.ts).
