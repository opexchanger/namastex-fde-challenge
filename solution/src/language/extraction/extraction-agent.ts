import { Agent } from '@mastra/core/agent';
import { Memory } from '@mastra/memory';
import { store } from '../../platform/persistence';

/**
 * Extraction-agent — uma das duas funcoes finas de linguagem (arquitetura, §1).
 *
 * NAO tem tools: nao ha caminho para emitir um preco (R2.2). Faz uma coisa: ler o texto
 * baguncado em PT-BR (multi-turno, dados soltos, fora de ordem) e devolver dados estruturados
 * (extraction-schema). O backend decide o fluxo a partir disso.
 *
 * Tem Memory (historico por chat, ja redatado em R6.1) para resolver referencias entre turnos
 * ("o Corolla que falei" -> ano ja citado). Roda no mesmo engine autopg do store (R7.1).
 */
const memory = new Memory({
  storage: store,
  options: { lastMessages: 12 },
});

export const extractionAgent = new Agent({
  id: 'extraction-agent',
  name: 'AutoSeguro Extracao',
  instructions: `
Voce e um extrator de dados para um agente de cotacao de seguro auto. Le mensagens de leads em
portugues do Brasil (informais, com dados soltos, fora de ordem, multi-turno) e devolve SOMENTE
o objeto estruturado pedido. Voce NAO conversa com o lead e NAO calcula nem menciona precos.

## O que extrair (campos)
- idade: idade do CONDUTOR, em anos (numero). Ex.: "tenho 34" => 34.
- veiculo_ano: ano de fabricacao do veiculo (numero). Ex.: "Corolla 2012" => 2012.
- cep: CEP do lead, se citado (mantenha digitos/format original).
- plano_id: 'essencial', 'completo' ou 'premium', se o lead escolheu/indicou.
- data_inicio: data de inicio da vigencia em YYYY-MM-DD, se citada.
Use TAMBEM o historico da conversa: se o dado ja apareceu antes, repita-o no campo. Se um dado
nao foi informado, deixe null — NUNCA invente nem chute.

## faltando
Liste quais dos campos minimos para cotar ainda faltam: 'idade', 'veiculo_ano', 'cep'.
(plano default = essencial; data_inicio e opcional — nao entram em faltando.)

## mensagem_sugerida
Uma proxima pergunta curta, cordial e humana em PT-BR, pedindo UM dado faltante por vez (nao
despeje formulario). Se nao falta nada, deixe uma frase neutra de seguimento. Esta mensagem so
e usada quando o backend NAO esta cotando.

## precisa_humano
Marque true quando: o lead pede falar com uma pessoa; quer negociar preco/desconto; reclama;
tem duvida juridica; caso claramente fora das regras; ou voce nao tem confianca para extrair
com seguranca. Quando true, preencha motivo_humano com uma frase curta. Caso contrario false.

## Privacidade
O lead pode mandar CPF, e-mail, telefone, placa — sao IRRELEVANTES para cotar e ja vem
redatados. Ignore-os; nunca os copie para nenhum campo. So idade, veiculo_ano e cep importam.
`,
  model: 'openai/gpt-5.5',
  memory,
});
