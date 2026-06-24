# Agent Contract — the LLM's two thin jobs

The backend is the state machine; the LLM is a stateless language function (see
[architecture.md](architecture.md) §1). This file is the prose contract for what the model
returns, so the backend can decide flow from **structured fields, never prose**. Two runs, two
jobs — neither has tools, neither ever sees a price (R2.2).

---

## 1. Extraction run

**Input:** the redacted (R6.1) inbound text + redacted conversation history (Mastra Memory,
thread per chat). **No quote payload. No tools.**

**Output** (zod: [`extraction-schema.ts`](../solution/src/language/extraction/extraction-schema.ts)):

| Field | Type | Meaning |
|-------|------|---------|
| `campos.idade` | `int \| null` | driver age, in years |
| `campos.veiculo_ano` | `int \| null` | vehicle model year |
| `campos.cep` | `string \| null` | postal code if mentioned (kept — not PII, R6.4) |
| `campos.plano_id` | `'essencial'\|'completo'\|'premium' \| null` | plan if chosen |
| `campos.data_inicio` | `string \| null` | coverage start `YYYY-MM-DD` if stated |
| `faltando` | `string[]` | which of `idade`/`veiculo_ano`/`cep` are still missing |
| `mensagem_sugerida` | `string` | next cordial question (used only when **not** quoting) |
| `precisa_humano` | `boolean` | flag for the model-judged handoff (R5.2) |
| `motivo_humano` | `string \| null` | short reason when `precisa_humano` |

**Rules the model follows:**

- Pull values from history too — a year said three turns ago still counts. Never invent or
  guess: absent → `null`.
- CPF/email/phone/placa arrive **already redacted** and are irrelevant to a quote — ignore
  them, never copy into any field. Only `idade`, `veiculo_ano`, `cep` matter for pricing.
- `plano_id` defaults to `essencial` downstream (backend), so a missing plan is **not** in
  `faltando`; `data_inicio` is optional, also never in `faltando`.
- `precisa_humano = true` for: explicit request for a person, price/discount negotiation,
  complaint, legal question, out-of-rules case, or low extraction confidence.

**What the backend does with it:** merges `campos` into the flow-state profile (R7.1), then the
R1 gate and R5.2 handoff read **those structured fields** — `mensagem_sugerida` is just the
prose to send when a field is missing; it is never a flow decision.

---

## 2. Draft run

**Input:** a small situational context (lead/plan name, or a refusal `motivo` string). **Never
a price, never the quote payload, no tools.**

**Output:** one short, cordial PT-BR message — and **only** the wrapper prose.

**The price-integrity guarantee (R2.2/R2.3):** on a successful quote the draft writes *only an
opening line, with no numbers*. The immutable price block is rendered deterministically by code
([`price-block.ts`](../solution/src/quoting/price-block.ts)) and concatenated by the pipeline. The
model literally never receives the figures, so it cannot alter one. For a refusal it receives
only the service's `motivo` text (no price) and writes an empathetic explanation.

---

## Why structured, not prose

Every flow decision — gate, branch, handoff, the `/quote` call — is code reading the fields
above. The model *flags and phrases*; it never *decides*. If the model's prose ever disagrees
with the structured fields, the backend wins (domain-rules.md preamble).
