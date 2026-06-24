import { extractionAgent } from './extraction-agent';
import { extractionSchema, type Extraction } from './extraction-schema';

/**
 * Runner do extraction-run (LLM estruturado, sem tools). Tolerante a falha: se o modelo nao
 * devolver um objeto valido, degrada para um Extraction vazio pedindo os campos minimos — o
 * orquestrador segue decidindo o fluxo normalmente a partir dele.
 *
 * Recebe so a chave de memoria (thread/resource), nao o payload do canal: a funcao de linguagem
 * nao conhece o formato de fio do omni.
 */

/** Mensagem de degradacao quando a extracao falha (output neutro pedindo os minimos). */
const FALLBACK_MSG =
  'Pode me confirmar sua idade, o ano do veículo e o seu CEP? Assim já consigo cotar 🙂';

export async function runExtraction(
  text: string,
  memory: { thread: string; resource: string },
): Promise<Extraction> {
  const result = await extractionAgent.generate(text, {
    memory,
    structuredOutput: { schema: extractionSchema, errorStrategy: 'warn' },
  });
  const obj = result.object as Extraction | undefined;
  if (!obj) {
    return {
      campos: {},
      faltando: ['idade', 'veiculo_ano', 'cep'],
      mensagem_sugerida: FALLBACK_MSG,
      precisa_humano: false,
    };
  }
  return obj;
}
