# Ronda de SRP — mapa de concerns de `solution/src`

> Nota: o pacote era `agent/` quando esta análise foi feita; depois renomeado para
> `solution/` e o emulador extraído para `omni-simulator/` (raiz). Os caminhos "antes"
> abaixo (`pipeline/`, `mastra/agents/`, etc.) descrevem o estado pré-refatoração.

> Objetivo: mapear os concerns que o código trata hoje e propor uma distinção de
> componentes que conte a história do domínio. Hoje a árvore de pastas não diz nada
> sobre o que o sistema faz — mistura eixos de organização diferentes.
>
> **Status: EXECUTADO** (reestruturação completa aplicada; `tsc --noEmit` limpo). As
> seções de diagnóstico abaixo descrevem o estado *anterior*; a árvore "Proposta" é o
> layout atual. Uma diferença vs. a proposta original: o composition root **fica em
> `src/mastra/index.ts`** (não viramos `app.ts`) porque a CLI do Mastra resolve o
> instance via `--dir` cujo default é `src/mastra` — mover quebraria `mastra dev`/`build`.

## TL;DR

A arquitetura conceitual é forte e clara nos comentários/spec:

> **backend = máquina de estado em código; o LLM = um agente com dois "pensamentos" finos
> sobre um thread só (percepção readOnly + voz única); toda fala ao lead é gerada pela voz,
> incluindo o preço (proveniência code-gated, não isolamento).**

Mas **as pastas escondem isso**. Elas misturam quatro eixos de organização sem um
princípio único:

| Eixo | Pastas | Problema |
| --- | --- | --- |
| Adapter de canal | `omni/` | mistura coisa de canal com concern transversal (trace, redact, contexto) |
| Wiring de framework | `mastra/` | guarda os **agentes** (domínio!) junto do composition root |
| Capacidade de domínio | `quote/`, `handoff/` | OK — únicas pastas que falam o domínio |
| Camada técnica genérica | `pipeline/`, `state/` | gavetas: nome não diz domínio, conteúdo heterogêneo |

Quem abre `src/` não vê: "agente de cotação de seguro auto no WhatsApp, dirigido por
uma máquina de estado em código que embrulha duas funções finas de LLM". Vê jargão de
infra.

## Inventário de componentes + tamanho

(LOC inclui comentários — comentário é denso e proposital aqui; uso LOC como proxy de statements.)

| Componente atual | Path | LOC | % | Status |
| --- | --- | --- | --- | --- |
| Orquestrador | `pipeline/handle-turn.ts` | 319 | 20% | ⚠️ grande / multi-concern |
| Emulador (mock) | `emulator/omni-mock.ts` | 161 | 10% | ✅ |
| Flow-state | `state/flow-state.ts` | 139 | 9% | ⚠️ multi-concern |
| Quote-service | `quote/quote-service.ts` | 126 | 8% | ✅ |
| Webhook | `omni/webhook.ts` | 99 | 6% | ✅ |
| Replay | `emulator/replay.ts` | 96 | 6% | ✅ |
| Wire types | `omni/types.ts` | 87 | 5% | ✅ |
| Price-block | `quote/price-block.ts` | 77 | 5% | ✅ |
| Handoff | `handoff/handoff-service.ts` | 73 | 4% | ✅ |
| CLI | `emulator/cli.ts` | 60 | 4% | ✅ |
| Extraction-agent | `mastra/agents/extraction-agent.ts` | 57 | 3% | ✅ |
| Logger/trace | `omni/logger.ts` | 55 | 3% | 🔁 mal-localizado |
| Omni-client | `omni/omni-client.ts` | 48 | 3% | ✅ |
| Inbound-buffer | `state/inbound-buffer.ts` | 39 | 2% | 🔁 schema dividido |
| Extraction-schema | `pipeline/extraction-schema.ts` | 39 | 2% | 🔁 mal-localizado |
| Mastra wiring | `mastra/index.ts` | 34 | 2% | ✅ |
| Draft-agent | `mastra/agents/draft-agent.ts` | 30 | 2% | ✅ |
| Request-context | `omni/request-context.ts` | 26 | 2% | 🔁 transversal |
| Redact | `omni/redact.ts` | 26 | 2% | 🔁 transversal |
| Media | `pipeline/media.ts` | 24 | 1% | 🔁 mal-localizado |
| Storage | `mastra/storage.ts` | 19 | 1% | 🔁 mal-localizado |

**Total: 1634 LOC, 21 arquivos.** Um outlier de tamanho (`handle-turn`, 20%) e muitos
arquivos pequenos cuja **localização** — não o tamanho — é o problema (🔁).

## Concerns reais que o código trata

Quinze concerns. A coluna "espalhado por" é o que dói: vários concerns vivem em 2–3
lugares.

| # | Concern | Onde vive hoje | Smell |
| --- | --- | --- | --- |
| 1 | **Orquestração / máquina de estado** (gate R1, branch R4, terminal states) | `handle-turn.ts` | god file |
| 2 | **Guard de concorrência** (R9: lock + buffer + drain) | `handle-turn` (guard) + `flow-state` (lock) + `inbound-buffer` (fila) | 3 lugares |
| 3 | **Perfil do lead / flow-state** (modelo + CRUD) | `flow-state.ts` | misturado com DDL e lock |
| 4 | **DDL / schema do banco** | `flow-state.ts` cria `flow_state` **E** `inbound_buffer` | dono errado |
| 5 | **Extração NL→dados** (função fina LLM) | schema em `pipeline/`, agente em `mastra/agents/`, runner+fallback em `handle-turn` | 3 lugares |
| 6 | **Redação dados→NL** (função fina LLM) | agente em `mastra/agents/`, prompts inline em `handle-turn` | 2 lugares |
| 7 | **Cotação** (resiliência R3) | `quote-service.ts` | ✅ coeso |
| 8 | **Render determinístico de preço** (R2.3) | `price-block.ts` | ✅ coeso |
| 9 | **Handoff / escalação** (R5) | `handoff-service.ts` | ✅ coeso (mas `caseSummary` vive no `handle-turn`) |
| 10 | **Degradação de mídia** (R8) | `pipeline/media.ts` | ✅ coeso, mal-localizado |
| 11 | **Adapter de canal omni** (ingress/egress/wire) | `webhook`, `omni-client`, `types` | ✅ + `deriveKeys`/`push` vazaram p/ `handle-turn` |
| 12 | **Observabilidade / trace** | `omni/logger.ts` | não é de canal; quote/handoff importam |
| 13 | **Privacidade / redação PII** | `omni/redact.ts` | transversal, preso em omni |
| 14 | **Contexto ambiente** (ALS traceId/chatId) | `omni/request-context.ts` | transversal, preso em omni |
| 15 | **Persistência** (pool PG) + **composition root** | `mastra/storage.ts` + `mastra/index.ts` | infra + domínio na mesma pasta |
| — | **Cópia / mensagens PT-BR** (acks, fallbacks, nudges, ask-for-text) | constantes no topo do `handle-turn` + `media.ts` + inline | prosa espalhada no orquestrador |

## Violações de SRP — priorizadas

### 1. `handle-turn.ts` — orquestrador-gambiarra (PRIORIDADE ALTA)
Faz ~7 coisas. Não só decide o fluxo — **reimplementa pedaço de quase todo concern**:

- mapeia payload omni → chaves (`deriveKeys`) → é concern do **adapter omni**
- wrapper de envio (`push`) → concern do **adapter omni**
- runner de extração + fallback (`runExtraction`) → concern de **extração**
- merge de perfil (`mergeProfile`) → concern de **flow-state/lead**
- resumo do caso (`caseSummary`) → concern de **handoff**
- prompts de redação inline (cotado/recusado) → concern de **redação**
- constantes de cópia (acks, fallbacks) → concern de **cópia**
- mais o que é dele de verdade: gate R1, branch R4, guard R9, terminal states, drain

Resultado: o arquivo importa de toda parte **e** duplica toda parte. É o sintoma central.

### 2. Concerns transversais presos em `omni/` (ALTA)
`redact` (privacidade), `logger` (observabilidade), `request-context` (trace ambiente)
**não são de canal**. `quote-service` e `handoff-service` importam `omni/logger` e
`omni/request-context` — então hoje "tudo depende de omni", um acoplamento falso. Trocar
o canal omni por outro arrastaria trace/redact/privacidade junto. Errado.

### 3. Dono de schema dividido (MÉDIA)
`flow-state.ts::ensureSchema` cria **as duas** tabelas (`flow_state` + `inbound_buffer`),
mas a lógica do buffer mora em `inbound-buffer.ts`. Cérebro dividido: mexer no buffer
exige editar o flow-state.

### 4. Funções de domínio enterradas sob pasta de framework (MÉDIA)
`mastra/agents/` guarda extração + redação — **as duas funções finas de LLM, o coração
do design**. Mas o schema da extração está em `pipeline/`, os prompts da redação estão
inline no `handle-turn`. A peça mais importante da arquitetura está fragmentada e
escondida sob "mastra" (detalhe de framework).

### 5. `pipeline/` e `state/` são gavetas (BAIXA)
`pipeline/` = orquestrador + schema de extração + mídia (3 coisas sem relação).
`state/` = flow-state + buffer (2 concerns). Nomes de camada técnica, não de domínio.

## Lente de duplicação (common-domain)
- Padrão `currentOmniContext()` + `trace({...})` repetido em `quote-service` e
  `handoff-service`. → helper `tracedEvent(kind, fields)`.
- Padrão "draft com try/catch + fallback" aparece 2x em `quotePath`. →
  `draftOrFallback(prompt, fallback)`.
- Config `process.env.X ?? default` espalhada (omni-client, quote-service, storage,
  logger). → módulo `config` único (menor prioridade).

## Proposta — estrutura que conta o domínio

Hexagonal leve: **núcleo de domínio** / **adapters de canal** / **plataforma (transversal)**.
A árvore passa a narrar o sistema.

```
src/
  conversation/            # NÚCLEO — a máquina de estado (era pipeline/)
    orchestrator.ts        #   handleTurn enxuto: só o fluxo + computa `situacao`
    gate.ts                #   prontidão R1
    quote-path.ts          #   branch R4 no resultado → `situacao` da voz
                           #   (sem copy.ts — NÃO existe mais prosa fixa: toda fala é gerada)
  lead/                    # DOMÍNIO — o que sabemos + posição no funil
    flow-state.ts          #   modelo FlowState + CRUD (sem DDL, sem buffer)
    quote-lock.ts          #   lock atômico R9.1
    profile.ts             #   mergeProfile + caseSummary (caseSummary é ops-facing, fora da hard rule)
  quoting/                 # DOMÍNIO
    quote-service.ts       #   chamada resiliente R3
                           #   (sem price-block.ts — o preço é FALADO pela voz, não renderizado)
  handoff/                 # DOMÍNIO
    handoff-service.ts
  language/                # DOMÍNIO — os dois pensamentos finos do LLM (era mastra/agents)
    extraction/            #   PERCEPÇÃO — readOnly, devolve dados frios, nunca fala
      extraction-agent.ts
      extraction-schema.ts #   (vem de pipeline/; sem `mensagem_sugerida`/`faltando`)
      run-extraction.ts    #   runner + fallback (vem de handle-turn)
    voice/                 #   VOZ — persona única dirigida por `situacao` (era drafting/)
      voice-agent.ts       #   escreve TODA fala ao lead, incluindo as cifras
      situations.ts        #   `system` por-`situacao` (vem dos prompts inline do handle-turn)
  media/                   # DOMÍNIO — degradação R8
    media.ts
  channels/
    omni/                  # ADAPTER — o seam WhatsApp/omni
      webhook.ts           #   ingress
      omni-client.ts       #   egress
      types.ts             #   contrato de fio
      keys.ts              #   deriveKeys + push (vem de handle-turn)
  concurrency/
    inbound-buffer.ts      #   fila R9.2/R9.3 (era state/)
  platform/                # TRANSVERSAL (saiu de omni/ e mastra/)
    persistence.ts         #   pool PG (era mastra/storage)
    schema.ts              #   TODA a DDL num lugar (flow_state + inbound_buffer)
    trace.ts               #   logger (era omni/logger)
    redact.ts              #   privacidade (era omni/redact)
    request-context.ts     #   ALS (era omni/request-context)
  mastra/
    index.ts               # composition root (FICA aqui — convenção da CLI Mastra)
  emulator/                # harness de teste (inalterado — já bem isolado)
```

Regra de dependência habilitada (fitness function futura): **o domínio PURO
(`quoting`/`lead`/`language`/`handoff`/`media`) nunca importa de `channels/`; todos
importam de `platform/`; `platform/` não importa de ninguém.** O `conversation/` é a
camada de *aplicação* — consome `WebhookPayload` e chama `push`, então legitimamente
depende de `channels/omni`. Antes a regra era violada de verdade: `quote`/`handoff`
importavam de `omni/` (trace/contexto presos no canal); agora importam de `platform/`.

### Grupos de domínio (visão de negócio)
- **Conversation** (orquestração) — o coração
- **Lead** (perfil + funil)
- **Quoting** (preço — falado pela voz, proveniência code-gated)
- **Handoff** (escalação)
- **Language** (percepção readOnly + voz única — os dois pensamentos do LLM)
- **Media** (degradação — agora falada pela voz)
- Suporte: **channels/omni** (adapter), **platform** (trace/redact/persist/context), **concurrency**, **emulator**

## O que foi executado
Reestruturação completa aplicada numa tacada (toca imports de quase todo arquivo,
`tsc --noEmit` limpo):

1. **`handle-turn` (319 LOC) quebrado** em: `conversation/orchestrator.ts` (só a
   sequência do turno + cômputo de `situacao`), `conversation/quote-path.ts` (branch R4),
   `channels/omni/keys.ts` (`deriveKeys`+`push`),
   `lead/profile.ts` (`mergeProfile`+`caseSummary`),
   `language/extraction/run-extraction.ts`, `language/voice/situations.ts`.
   **Sem `conversation/copy.ts`:** a prosa fixa ao lead **deixou de existir** — toda fala é
   gerada pela voz (hard rule "zero fala ao lead em código"). O único texto estático que
   sobra é ops-facing (`caseSummary` para o operador), que está fora da regra.
2. **Transversais soltos de `omni/`** → `platform/` (`trace`, `redact`, `request-context`)
   — matou o acoplamento falso "tudo depende de omni".
3. **DDL unificada** em `platform/schema.ts`; lock de cotação isolado em `lead/quote-lock.ts`.
4. **Pastas renomeadas/movidas** para domínio: `pipeline/`→`conversation/`,
   agentes→`language/` (`extraction/` + `voice/`, era `drafting/`), `quote/`→`quoting/`,
   `state/`→`lead/`+`concurrency/`, `omni/`→`channels/omni/`.
5. **Preço deixou de ser renderizado:** `quoting/price-block.ts` removido — a voz escreve a
   mensagem inteira com as cifras (proveniência R2.1); só fala preço em `status=cotado`.

### Dedup aplicada (lente common-domain)
- `voiceOrFallback(situacao, ctx)` em `language/voice/` — uma chamada de voz por `situacao`,
  com fallback determinístico para handoff operator-only quando a voz cai.

### Cleanup futuro (não feito, baixo valor)
- Helper `tracedEvent(kind, fields)` para o padrão `currentOmniContext()`+`trace()` em
  quote-service/handoff-service.
- Módulo `config` único para os `process.env.X ?? default` espalhados.
