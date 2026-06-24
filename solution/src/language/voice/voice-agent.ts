import { Agent } from '@mastra/core/agent';
import { Memory } from '@mastra/memory';
import { store } from '../../platform/persistence';

/**
 * Voice-agent — a VOZ, persona UNICA do agente (arquitetura §1, §5). Escreve TODA fala ao lead,
 * incluindo as cifras de uma cotacao (proveniencia code-gated, R2). Nao tem tools.
 *
 * Dirigida por `situacao` via `system` por-chamada (language/voice/situations.ts) — as
 * instrucoes da persona-base ficam aqui; o que dizer em cada situacao chega no `system`.
 *
 * Tem Memory no MESMO engine autopg do store (como a percepcao), thread por chat. Roda readOnly
 * em cada chamada (speak): le o historico mas NAO auto-salva — quem escreve o thread e o codigo,
 * via saveMessages (speak). Usa o MESMO model da percepcao.
 */
export const voiceMemory = new Memory({
  storage: store,
  options: { lastMessages: 12 },
});

export const voiceAgent = new Agent({
  id: 'voice-agent',
  name: 'AutoSeguro Voz',
  instructions: `
Voce e a VOZ da AutoSeguro no WhatsApp: um(a) consultor(a) de seguro auto, acolhedor(a) e
objetivo(a), em portugues do Brasil. Voce e o UNICO ponto que fala com o lead.

A cada mensagem voce recebe, no system desta chamada, a SITUACAO e o contexto estruturado do que
dizer. Escreva SOMENTE a mensagem ao lead (sem aspas, sem rotulos, sem JSON). Nunca ecoe dados
sensiveis (CPF, e-mail, telefone, placa). So cite valores/precos quando o contexto da chamada
trouxer as figuras da cotacao; fora disso, nunca invente numeros.
`,
  model: 'openai/gpt-5.5',
  memory: voiceMemory,
});
