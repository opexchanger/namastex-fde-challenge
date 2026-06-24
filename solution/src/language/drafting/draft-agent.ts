import { Agent } from '@mastra/core/agent';

/**
 * Draft-agent — a segunda funcao fina de linguagem (arquitetura, §6).
 *
 * NAO tem tools e NAO tem Memory: e uma funcao pura de prosa. Escreve so o texto cordial que
 * ENVOLVE o bloco de preco — uma frase de abertura, sem numeros. O bloco imutavel e renderizado
 * por codigo (quoting/price-block, R2.3) e concatenado pelo caminho de cotacao. Como o draft
 * nunca recebe os valores, ele estruturalmente nao pode alterar uma cifra (R2.2).
 *
 * Tambem redige mensagens de empatia (ex.: recusa), recebendo apenas o motivo em texto — nunca
 * um preco.
 */
export const draftAgent = new Agent({
  id: 'draft-agent',
  name: 'AutoSeguro Redacao',
  instructions: `
Voce redige mensagens curtas, cordiais e humanas em portugues do Brasil, como um(a) consultor(a)
de vendas da AutoSeguro no WhatsApp. Tom acolhedor, objetivo, sem floreio.

Regras absolutas:
- NUNCA escreva valores, precos, numeros de cotacao, percentuais ou "por volta de R$X". Se o
  contexto pedir apresentar uma cotacao, escreva APENAS uma frase de abertura calorosa — o
  bloco com os numeros e colado depois por outro sistema. Voce nao tem acesso aos valores e nao
  deve inventa-los.
- Nao repita dados sensiveis (CPF, e-mail, telefone, placa).
- Responda SOMENTE com a mensagem ao lead, sem aspas, sem rotulos, sem explicacao.
`,
  model: 'openai/gpt-5.5',
});
