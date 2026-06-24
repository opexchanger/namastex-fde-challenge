# Agente AutoSeguro — integração omni (WhatsApp)

Agente de cotação de seguro auto (Mastra) que atende leads por WhatsApp **via omni**, a
plataforma omnichannel da Namastex. Não conectamos no WhatsApp de verdade: o backend fala o
**contrato HTTP exato do omni** e um **stand-in** local — o pacote `omni-simulator/` na raiz,
um sistema externo emulado como o `quote-service/` — faz o papel do omni, **só por HTTP**. No
dia em que apontarem um omni real para a mesma URL, **nada muda na solução**.

```
   ┌──────────────┐  WebhookPayload   ┌──────────────────┐   POST /quote   ┌──────────────┐
   │    omni      │ ───────────────▶  │  Agente (Mastra) │ ──────────────▶ │ quote-service│
   │ (simulador)  │   202 ACK ◀────── │  /omni/webhook   │ ◀────────────── │   :8000      │
   └──────────────┘                   └──────────────────┘                 └──────────────┘
         ▲     processa async; entrega cada bolha │ (e handoff / cotação tardia)
         └────────── POST /api/v2/messages/send ◀─┘
```

**Modo: fire-and-forget.** O omni faz `POST` no webhook, recebe `202` na hora e ignora o
corpo. O agente roda no seu tempo (o LLM pode passar dos 30s do round-trip) e entrega cada
bolha de volta pela REST do omni (`POST /api/v2/messages/send`). Não bloqueia a thread do
dispatcher do omni e dá controle sobre o ritmo das respostas.

## Por que assim — decisões

- **O omni é a camada de transporte, não o agente.** Estudando o repo do omni
  (`automagik-dev/omni`), o padrão de integração com um agente externo é o **webhook
  provider**: o omni faz `POST` no nosso webhook a cada mensagem e espera de volta
  `{ parts: string[] }`, que ele quebra em bolhas no WhatsApp. Implementamos exatamente esse
  contrato (`src/channels/omni/types.ts`) — é a *costura* (seam) da integração.
- **Fire-and-forget.** O webhook responde `202` na hora e processa o agente em background,
  entregando cada bolha pela REST do omni `POST /api/v2/messages/send`
  (`src/channels/omni/omni-client.ts`). Mesmo caminho serve para envio proativo (handoff, cotação
  tardia). Não trava o dispatcher do omni e absorve LLM lento.
- **Idempotência.** O NATS do omni entrega *at-least-once* e o provider faz retry em 5xx, então
  o webhook deduplica por `event.id` — a mesma mensagem nunca é processada/respondida duas vezes.
- **Backend é a máquina de estado; o LLM é função de linguagem.** A orquestração vive no
  pipeline de código (`src/conversation/orchestrator.ts`): cada decisão de fluxo (gate, branch,
  handoff, chamada do `/quote`) é código lendo o flow-state estruturado. O modelo entra só
  como dois componentes finos **sem tools**: extração (dados → `src/language/extraction/extraction-agent.ts`)
  e redação da prosa (`src/language/drafting/draft-agent.ts`). Vide [spec/architecture.md](../spec/architecture.md).
- **Integridade de preço (estrutural).** O preço **nunca** passa pelo modelo: o bloco é
  renderizado por templating determinístico (`src/quoting/price-block.ts`) a partir do payload do
  `/quote`, e o draft só escreve a frase de abertura (sem números). O LLM não tem tool nem
  contexto que emita uma cifra (R2).
- **Identidade → memória.** Usamos a **chave de sessão que o omni já calculou**
  (`executionContext.session.id`, da strategy da instance — `per_user`/`per_chat`/...) como
  `threadId`, e `identity.personId` como `resourceId` na memória do Mastra (`@mastra/memory`
  sobre **autopg**, já redatada). Não inventamos chave própria; preserva o multi-turno do omni.
- **Segurança do webhook.** Se `OMNI_WEBHOOK_SECRET` estiver setado, exigimos
  `Authorization: Bearer <secret>`. `HEAD/GET /omni/webhook` responde `200` para o healthcheck
  do omni.
- **Instabilidade da `/quote` é tratada em código, não no prompt.** `src/quoting/quote-service.ts`
  faz timeout curto por tentativa + retry com backoff **apenas para falhas transitórias**
  (5xx/timeout); 422 (recusa) e 400 (payload) são determinísticos e não repetem. Nunca
  inventa preço: se não conseguir, devolve `status=indisponivel` → handoff.
- **Handoff é explícito e auditável.** Um serviço dedicado (`src/handoff/handoff-service.ts`)
  registra o evento e notifica o operador. Dois caminhos: **determinístico** (`indisponivel`
  após retries, branch de código — R5.1) e **flagrado pelo modelo** (`precisa_humano` na
  extração: pedido por humano, negociação, reclamação/jurídico, fora das regras — R5.2).
- **Concorrência por chat (R9).** Uma cotação em andamento segura um lock atômico no flow-state;
  mensagens que chegam no meio são bufferizadas (`src/concurrency/inbound-buffer.ts`) e drenadas
  quando a cotação resolve — nunca dispara um segundo `/quote`.
- **Rastreabilidade.** Todo evento vai para um trace JSONL append-only (`logs/trace.jsonl`),
  correlacionado por `traceId` (vindo do omni) e `chatId`: mensagem in/out, cada cotação
  (`status` + `attempts` + prêmio), handoff, erro.
- **Dados sensíveis.** Todo texto livre passa por **redação de PII** (CPF, e-mail, telefone,
  placa) antes de ir para o disco (`src/platform/redact.ts`). O agente também é instruído a não
  ecoar PII.
- **Degradação elegante.** Se o agente falhar (ex.: LLM fora do ar), o webhook ainda responde
  `200` com uma bolha amigável e registra o erro — o chat nunca trava.

## Estrutura

O repo é um **workspace pnpm** com dois pacotes TypeScript + a API externa em Python. A árvore
separa **a nossa solução** do **mundo externo emulado** (o `omni-simulator` e o `quote-service`
são sistemas que, em produção, seriam de terceiros):

```
solution/        ← a NOSSA solução (este pacote)
omni-simulator/  ← stand-in do omni (sistema externo emulado)
quote-service/   ← API de cotação instável (dada pelo desafio; Python/Docker)
dataset/         ← conversas sintéticas
```

**`solution/src/`** — por camada (mapa de concerns completo em
[spec/srp-concern-map.md](../spec/srp-concern-map.md)):

| Camada | Pasta | Papel |
|---|---|---|
| **Canal — portas omni** | `channels/omni/` | `webhook.ts` porta de **entrada** (`/omni/webhook`: auth + dedup + **redação no ingresso** → `void handleTurn`); `omni-client.ts` porta de **saída** (REST `/api/v2/messages/send`); `types.ts` contrato de fio (`WebhookPayload`); `keys.ts` tradução payload→turno + `push` |
| **Aplicação** | `conversation/` | `orchestrator.ts` o turno (guard R9 → mídia R8 → extração → gate R1 → branch R4); `quote-path.ts` caminho de cotação; `copy.ts` prosa fixa (acks/fallbacks) |
| **Domínio — lead** | `lead/` | `flow-state.ts` modelo + CRUD (perfil/flags/status); `quote-lock.ts` lock atômico (R9.1); `profile.ts` merge do perfil + resumo do caso |
| **Domínio — cotação** | `quoting/` | `quote-service.ts` retry/timeout contra a `/quote` (R3); `price-block.ts` render determinístico do preço (R2.3) |
| **Domínio — linguagem** | `language/` | `extraction/` agente fino + schema + runner (texto → dados); `drafting/` agente fino + prompts (prosa, **sem números**) |
| **Domínio — handoff** | `handoff/` | `handoff-service.ts` escalação: trace + push ao operador + status terminal (R5) |
| **Domínio — mídia** | `media/` | `media.ts` detecção de marcador de mídia + degradação (R8) |
| **Concorrência** | `concurrency/` | `inbound-buffer.ts` buffer + drain durante cotação em andamento (R9) |
| **Plataforma (transversal)** | `platform/` | `persistence.ts` pool autopg compartilhado; `schema.ts` DDL (flow_state + inbound_buffer); `trace.ts` trace JSONL; `redact.ts` redação de PII; `request-context.ts` `traceId`/`chatId` (AsyncLocalStorage) |
| **Composition root** | `mastra/index.ts` | instância Mastra + rotas (fica aqui por convenção da CLI `mastra dev/build`) |
| — | `scripts/db.mjs` | Sobe o **autopg** (`pnpm db:up`) e garante o banco `autoseguro` |

**`omni-simulator/`** (raiz, pacote à parte) — **stand-in do omni**, sistema externo emulado.
Fala o contrato de fio por HTTP, **sem compartilhar código** com a solução: `omni-mock.ts`
(servidor fake — recebe os envios em `/api/v2/messages/send`, dispara o webhook), `cli.ts`
(chat interativo), `replay.ts` (replay do `dataset/`). Trocar por um omni real = mudar URLs.

## Persistência — autopg (Postgres 18 embarcado)

Memória e storage do Mastra ficam em **autopg** (`pgserve`): Postgres 18 como **binário nativo**,
sem docker e **sem credenciais** (socket unix com auth `trust`). Vide [spec/architecture.md §3.1](../spec/architecture.md).
`pnpm db:up` baixa o binário do Postgres no primeiro uso, sobe o `postmaster` (socket
`/tmp/pgserve-autoseguro` + TCP `127.0.0.1:5544`, dados em `solution/.pgdata`, persistente) e cria
o banco `autoseguro`. O agente conecta pela `OMNI_PG_URL` do `.env`. Ajuste `OMNI_PG_PORT`/
`OMNI_PG_SOCKET_DIR`/`OMNI_PG_DB` se a porta 5544 estiver ocupada.

## Como rodar

Workspace pnpm: rode os comandos **a partir da raiz do repo** (a raiz delega para o pacote
certo — `dev`/`db:up` para a `solution/`, `omni:chat`/`omni:replay` para o `omni-simulator/`).

1. **Configure o `.env`** da solução (copie de `solution/.env.example`) — **coloque uma
   `OPENAI_API_KEY` válida**. (O `omni-simulator/` tem o seu próprio `.env.example`, opcional —
   os defaults já funcionam local.)
2. **Suba a API de cotação** (na raiz do repo): `docker compose up --build` → `:8000`.
3. **Instale + suba o banco** (autopg, num terminal próprio): `pnpm install && pnpm db:up`.
4. **Suba a solução** (outro terminal): `pnpm dev` → servidor Mastra em `:4111`, com a rota
   `POST /omni/webhook` registrada.
5. **Converse** (via omni-simulator):
   ```bash
   pnpm omni:chat                  # chat interativo no terminal
   pnpm omni:chat "Maria" 5511988887777
   pnpm omni:replay conv_00000     # replay de uma conversa do dataset
   ```
6. **Veja o trace**: `solution/logs/trace.jsonl` (uma linha por evento, PII redatada).

### Testar a instabilidade e o handoff

Reinicie a `/quote` forçando falha total e confirme que o agente **não inventa preço** e
encaminha para um humano:

```bash
QUOTE_FAILURE_RATE=1.0 docker compose up --build   # 100% de falha
# ...converse pedindo cotação → status=indisponivel → handoff (capturado como [PUSH])
```

## Contrato do omni (referência)

**Inbound** (omni → agente): `POST /omni/webhook` → responde `202 {status:"accepted"}`
```jsonc
{
  "event":   { "id", "type": "message.received", "timestamp": 1719000000000 },
  "instance":{ "id", "channelType": "whatsapp-baileys", "name" },
  "chat":    { "id": "<JID>" },
  "sender":  { "id": "<JID>", "name", "personId" },
  "content": { "text", "emoji": null },
  "traceId": "<trace-...>",
  "executionContext": { "session": { "id": "<chave>", "strategy": "per_user" }, "identity": { ... } },
  "replyEndpoint": "POST /api/v2/messages/send"
}
```
**Resposta** (agente → omni, async): `POST /api/v2/messages/send`
`{ "instanceId", "to": "<JID>", "text", "replyTo?" }` com header `x-api-key`. Uma chamada por
bolha. (Headers do inbound: `X-Omni-Provider: webhook`, `Authorization: Bearer <secret>`.)

> Mídia: o webhook provider do omni só manda `content.text`/`emoji` — sem binário. Para
> áudio/imagem, buscar via REST usando `executionContext.source.messageId`/`chatId`.
