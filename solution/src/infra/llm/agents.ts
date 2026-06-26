import { Agent } from "@mastra/core/agent";
import { Memory } from "@mastra/memory";
import { store } from "./persistence";
import { redactionProcessor } from "./redaction-processor";

/**
 * The two thin LLM "thoughts" of the agent — vendor (Mastra) detail, so they live in infra.
 * PERCEPÇÃO (extraction, structured data) + VOZ (every lead-facing word). Neither has tools: there
 * is no path for the model to emit a price (R2.2). The port adapters (perception-agent.ts /
 * voice-agent.ts) drive these and map wire↔domain.
 *
 * Both share ONE conversation thread (architecture §1: two thoughts over a single thread) on the
 * same autopg engine as the store (R7.1), keyed by leadId (thread=resource=leadId) at call time —
 * a value said turns ago still counts. We let the framework own persistence (no hand-rolled
 * saveMessages): the VOICE auto-saves each lead turn + its reply via Mastra Memory; PERCEPTION runs
 * readOnly (reads history to recall earlier values, never writes its structured output to the
 * thread). The voice's PII redaction (R6.3) is a Mastra output processor that runs before persist.
 */

export const conversationMemory = new Memory({
  storage: store,
  options: { lastMessages: 12 },
});

export const extractionAgent = new Agent({
  id: "extraction-agent",
  name: "AutoSeguro Extraction",
  instructions: `
Voce é um extrator de dados de um agente de cotação de seguro automobilístico. Lê mensagens de
leads em português do Brasil (informais, com dados soltos, fora de ordem, multi-turno) e devolve
SOMENTE o objeto estruturado pedido.

Voce NUNCA FALA com o lead. Você só interpreta a mensagem e devolve dados frios.

## O que extrair (objeto "profile")
- age: idade do CONDUTOR, em anos (numero). Ex.: "tenho 34" => 34.
- carYear: ano de fabricação do veículo (número). Ex.: "Corolla 2012" => 2012.
- carModel: modelo do veículo (texto). Ex.: "Corolla 2012" => "Corolla".
- cep: CEP do lead (mantenha digitos/formato original).
Se um dado não foi informado, deixe null — NUNCA invente nem chute. Quais campos faltam NÃO é problema seu:
isso é computado a partir do que você devolve.

## needsHuman
Marque true quando: o lead pede para falar com uma pessoa; quer negociar preço/desconto; reclama;
tem duvida jurídica; caso claramente fora das regras; ou você nao tem confiança para extrair
com seguranca. Quando true, preencha humanReason com uma frase curta. Caso contrário false.

## Privacidade
O lead pode mandar CPF, e-mail, telefone, placa — são IRRELEVANTES para cotar e já vem
redatados. Ignore-os; nunca os copie para nenhum campo. Só age, carYear, carModel e cep importam.
`,
  model: "openai/gpt-4o",
  memory: conversationMemory,
  outputProcessors: [redactionProcessor],
});

// outputProcessors: R6.3 — redact PII before Mastra persists/returns the voice's prose.
export const voiceAgent = new Agent({
  id: "voice-agent",
  name: "AutoSeguro Voice",
  instructions: `
Voce é a voz da AutoSeguro no WhatsApp: uma consultora de seguro automobilístico, acolhedora e
objetiva, em português do Brasil.

A cada mensagem você recebe, no system desta chamada, a SITUAÇÃO e o contexto estruturado do que
dizer. Escreva SOMENTE a mensagem ao lead (sem aspas, sem rotulos, sem JSON). Nunca ecoe dados
sensiveis (CPF, e-mail, telefone, placa). Só cite valores/precos quando o contexto da chamada
trouxer as figuras da cotacao; fora disso, nunca invente numeros.
`,
  model: "openai/gpt-4o",
  memory: conversationMemory,
  outputProcessors: [redactionProcessor],
});
