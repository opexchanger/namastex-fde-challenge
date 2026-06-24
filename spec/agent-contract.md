# Agent Contract — the LLM's two thin jobs

The backend is the state machine; the LLM is a stateless language function (see
[architecture.md](architecture.md) §1). One agent, two "thoughts" over a single memory thread
(`threadId` + `resourceId`): **perceive** and **speak**. Perception returns structured fields so
the backend can decide flow from **structured fields, never prose**; the voice writes every
lead-facing word.

**Hard rule:** zero lead-facing prose lives in code. Every word the lead reads comes from the
voice. Ops-facing text (operator notification, `caseSummary`) is **outside** this rule — it is
an internal ops payload addressed to the operator, not the lead.

**Thread write model:** both runs go **readOnly** (`memory.options`) — neither auto-saves. The
**code** owns thread writes via `memory.saveMessages()`: the redacted lead message enters once
per turn as the user turn (idempotent on `event.id`, so a redelivery is a no-op); each voice
output enters as an assistant turn (a single turn may produce N outputs, e.g. `cotando` then
`cotacao_pronta`). `system`/`context` per-call inject the situation without becoming saved
messages.

---

## 1. Perceive run (extraction)

**Input:** the redacted (R6.1) inbound text + redacted conversation history (Mastra Memory,
thread per chat). **No quote payload. No tools. readOnly** (reads `lastMessages`, writes
nothing). **Never speaks.**

**Output** (zod: [`extraction-schema.ts`](../solution/src/language/extraction/extraction-schema.ts)):

| Field | Type | Meaning |
|-------|------|---------|
| `campos.idade` | `int \| null` | driver age, in years |
| `campos.veiculo_ano` | `int \| null` | vehicle model year |
| `campos.cep` | `string \| null` | postal code if mentioned (kept — not PII, R6.4) |
| `campos.plano_id` | `'essencial'\|'completo'\|'premium' \| null` | plan if chosen |
| `campos.data_inicio` | `string \| null` | coverage start `YYYY-MM-DD` if stated |
| `precisa_humano` | `boolean` | flag for the model-judged handoff (R5.2) |
| `motivo_humano` | `string \| null` | short reason when `precisa_humano` |
| `ambiguidade?` | `string \| null` | optional: a flagged ambiguity for the code/voice to resolve (e.g. "modelo dito, ano não") |

**No `mensagem_sugerida`, no `faltando`.** Perception never proposes prose — the collection
question is written by the **voice** after the code computes the situation. Missing fields are
**computed by code** from flow-state, not returned by the model.

**Rules the model follows:**

- Pull values from history too — a year said three turns ago still counts. Never invent or
  guess: absent → `null`.
- CPF/email/phone/placa arrive **already redacted** and are irrelevant to a quote — ignore
  them, never copy into any field. Only `idade`, `veiculo_ano`, `cep` matter for pricing.
- `plano_id` defaults to `essencial` downstream (backend); `data_inicio` is optional. Neither
  blocks the gate.
- `precisa_humano = true` for: explicit request for a person, price/discount negotiation,
  complaint, legal question, out-of-rules case, or low extraction confidence.

**What the backend does with it:** merges `campos` into the flow-state profile (R7.1), then the
R1 gate and R5.2 handoff read **those structured fields**, computes the missing list and the
enumerated `situacao`.

---

## 2. Speak run (voice)

**Input:** the enumerated `situacao` (via per-call `system`) + a small situational context
(lead/plan name, the missing field for `coletar`, the refusal `motivo` for `recusado`, and on a
successful quote **the 200 figures**). **No tools. readOnly.**

**Output:** the full lead-facing PT-BR message for that situation — **the whole message**, not a
wrapper. On `cotacao_pronta` the voice writes the message **including the numbers**
(`premio_mensal`, `franquia`, coverages, pro-rata). The output passes `redact` before the push
(**R6.3 as an output guarantee** — the voice's prose is redacted on the way out, not only on
ingress), then the code saves it to the thread.

**One persona, one voice, steered by `situacao`.** The situations (v1): `coletar`, `cotando`,
`cotacao_pronta`, `recusado`, `dado_inconsistente`, `handoff`, `erro`, `pedir_texto` (media),
`ja_encaminhado`. (`ainda_esperando` is deferred — needs a timer, out of v1.)

**The price-integrity guarantee (R2.1):** the voice emits a price **only** when `status=cotado`,
sourced from the 200 payload — provenance, code-gated. Figure fidelity is no longer enforced by
keeping the model blind; it is validated by test/verification later (trade accepted on v1). For a
refusal the voice receives only the service's `motivo` (no price) and writes an empathetic
explanation.

---

## Why structured, not prose

Every flow decision — gate, branch, handoff, the `/quote` call, the `situacao` — is code reading
the perceive fields. The model *flags and phrases*; it never *decides*. If the model's prose ever
disagrees with the structured fields, the backend wins (domain-rules.md preamble).
