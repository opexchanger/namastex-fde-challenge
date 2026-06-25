# Glossary & language policy

One vocabulary for the project, so spec, code, and a fresh agent all speak the same words.
The **R-number** column is the link back to the rule in [domain-rules.md](domain-rules.md).

## Language policy

| Surface | Language | Why |
|---------|----------|-----|
| Domain types, state/enum values, our schema keys, identifiers | **English** | it's ours; one vocabulary, greppable |
| External `/quote` request body + 200-payload keys | **Portuguese** | the service's wire — not ours to rename; isolated in [src/infra/quote/](../../src/infra/quote/) |
| Lead-facing messages & model-steering prompts (`.describe()`, persona, situation instructions) | **Portuguese (PT-BR)** | the agent speaks Brazilian Portuguese — this is *content*, not a variable name |

Rule of thumb: a Portuguese **identifier** (type, field, enum value, function) outside `infra/quote/`
wire-mapping is a bug. Portuguese **prose** inside a prompt string is correct.

## Lead status (`LeadStatus`, [models/lead.ts](../../src/domain/models/lead.ts))

The single source of truth for which branch a turn takes (R7.1). All English.

| Value | Meaning | R |
|-------|---------|---|
| `collecting` | gathering the profile; carries the `cepAsked` sub-flag | R1, R1.1 |
| `quoting` | a `/quote` is in flight; one call per chat, inbound buffered until it resolves | R9 |
| `quoted` | priced (terminal) | R2, R4 |
| `refused` | service said no by its acceptance rules (terminal) | R4 |
| `escalated` | handed off to a human (terminal) | R5 |

## Quote outcome (`QuoteOutcome.status`, [ports/quote-gateway.ts](../../src/domain/ports/quote-gateway.ts))

Our English labels for what the `/quote` call resolved to. The HTTP→status mapping lives in
[infra/quote/quote-gateway.ts](../../src/infra/quote/quote-gateway.ts).

| Our status | HTTP | Deterministic? | Action | R |
|-----------|------|----------------|--------|---|
| `quoted` | 200 | — | speak the returned price | R2 |
| `refused` | 422 | yes (business) | surface `motivo`; **no retry** | R3.3, R4 |
| `invalid_data` | 400 | yes (business) | reopen the gate, recollect the bad field; **no retry** | R3.3, R4 |
| `unavailable` | 5xx / timeout / network | no (transient) | retry, then handoff | R3, R4 |

## Situation (`Situation.kind`, [models/situation.ts](../../src/domain/models/situation.ts))

The communication decision for a turn — code computes it, the voice renders it:

| Kind | When | R |
|------|------|---|
| `collect` | a field is missing; ask for it | R1 |
| `quoting` | ack while the quote runs | R9 |
| `quote_ready` | a price came back; speak it (carries the figures) | R2.1, R4 |
| `refused` | service refused; empathetic "no" (carries the reason) | R4 |
| `invalid_data` | 400; ask to confirm the bad field | R4 |
| `handoff` | escalate; reassure a human is coming | R5 |
| `error` | perception failed; apologize, ask to repeat | §9 |
| `ask_for_text` | media received; ask for text | R8 |
| `already_quoted` | lead writes again after a quote; re-engage, don't re-quote | §5 |

## Profile fields

| Domain (EN) | Extraction schema (EN) | `/quote` wire (PT, kept) | Required to quote? |
|-------------|------------------------|--------------------------|--------------------|
| `age` | `profile.age` | `idade` | **yes** (R1) |
| `carYear` | `profile.carYear` | `veiculo_ano` | **yes** (R1) |
| `carModel` | `profile.carModel` | — (not sent) | **yes**, gate only (R1) |
| `cep` | `profile.cep` | `cep` | soft — ask once, then optional (R1.1) |
| — | — | `plano_id` (defaults `essencial`) | no |
| — | — | `data_inicio` | no |

## External `/quote` wire (Portuguese — the service's contract, kept)

Request body keys: `idade`, `veiculo_ano`, `plano_id`, `cep`, `data_inicio`.
200-payload keys: `premio_mensal`, `plano`, `franquia`, `coberturas`, `carencia`, `pro_rata`.
Error fields: `motivo` (422), `detalhe` (400). All mapped to English domain shapes in
[infra/quote/quote-gateway.ts](../../src/infra/quote/quote-gateway.ts).
