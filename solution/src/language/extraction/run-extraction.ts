import { extractionAgent } from './extraction-agent';
import { extractionSchema, type Extraction } from './extraction-schema';

/**
 * Runner da PERCEPCAO (LLM estruturado, sem tools, readOnly).
 *
 * Roda readOnly (memory.options.readOnly): le o historico via lastMessages mas NAO auto-salva
 * nada — quem escreve o thread e o codigo, via saveMessages (speak). Devolve so dados frios.
 *
 * Sem fallback com mensagem: a percepcao NUNCA fala. Se o modelo nao devolver um objeto valido,
 * LANCA — o orquestrador trata (situacao=erro -> a voz fala; se a voz tambem cair, handoff
 * operator-only). Nenhuma string de voz nasce aqui.
 *
 * Recebe so a chave de memoria (thread/resource), nao o payload do canal: a funcao de linguagem
 * nao conhece o formato de fio do omni.
 */
export async function runExtraction(
  text: string,
  memory: { thread: string; resource: string },
): Promise<Extraction> {
  const result = await extractionAgent.generate(text, {
    memory: { ...memory, options: { readOnly: true } },
    structuredOutput: { schema: extractionSchema, errorStrategy: 'warn' },
  });
  const obj = result.object as Extraction | undefined;
  if (!obj) {
    throw new Error('extracao nao retornou objeto valido');
  }
  return obj;
}
