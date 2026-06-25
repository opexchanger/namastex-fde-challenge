# Architecture & Pipeline Reference

Topografia do sistema (arquitetura hexagonal) e o fluxo de dados em cada turno (pipeline).

## 1. Code Layers

Seguimos a arquitetura hexagonal. As dependências apontam **apenas para dentro**.

| Layer | Directory | Can Import |
|-------|-----------|------------|
| **Domain** | [src/domain/](../../src/domain/) | *Nothing* |
| **Application** | [src/usecase/](../../src/usecase/) | `domain/` |
| **Infra (Adapters)** | [src/infra/](../../src/infra/) | `domain/` + external libs |
| **Composition** | [src/composition.ts](../../src/composition.ts) | Everything |

---

## 2. The Turn Pipeline

O processamento de cada mensagem recebida é orquestrado no caso de uso [process-incoming-message.ts](../../src/usecase/process-incoming-message.ts).

```mermaid
graph TD
    A[Omni Webhook] --> B[Front-guards: check lock/media]
    B --> C[Redact: PII stripping]
    C --> D[Perceive LLM: extract data & needsHuman flag]
    D --> E[Gate & Branch Code: Lead status check]
    E --> F[Speak LLM: render message via Situation]
```

1.  **Front-guards**: Verifica se há cotação em andamento (`quoteInFlight` no buffer) ou se a mensagem é de mídia (degradando para `ask_for_text`).
2.  **Redact**: Aplica expressões regulares em [redact.ts](../../src/platform/redact.ts) para remover PII (CPF, e-mail, telefone, placa).
3.  **Perceive (LLM)**: O [perception-agent.ts](../../src/infra/llm/perception-agent.ts) extrai os dados para o `profile` e sinaliza `needsHuman`.
4.  **Gate & Branch (Code)**: O backend decide o fluxo com base na entidade [lead.ts](../../src/domain/models/lead.ts).
5.  **Speak (LLM)**: O [voice-agent.ts](../../src/infra/llm/voice-agent.ts) gera a fala ao lead baseando-se na `Situation` calculada por [situations.ts](../../src/infra/llm/situations.ts).

---

## 3. State Machine (`LeadStatus`)

As transições de estado da entidade [Lead](../../src/domain/models/lead.ts#L1-L6) são 100% determinísticas e controladas pelo código do backend.

*   `collecting` ↔ `quoting` → `quoted`
*   `quoting` → `refused`
*   `quoting` → `invalid_data` (reverte para `collecting`)
*   `quoting` → `unavailable` → `escalated`
