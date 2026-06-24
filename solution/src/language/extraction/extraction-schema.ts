import { z } from 'zod';

/**
 * Saida estruturada do extraction-run (contrato em spec/agent-contract.md).
 *
 * O LLM le o texto baguncado em PT-BR e devolve ISTO — campos estruturados + um sinal de
 * handoff. O backend decide o fluxo (gate R1, branch R4, handoff R5.2) a partir destes
 * campos, NUNCA da prosa. O modelo flagra; quem decide e o codigo.
 */
export const extractionSchema = z.object({
  campos: z
    .object({
      idade: z.number().int().min(0).max(200).nullable().optional(),
      veiculo_ano: z.number().int().min(1950).max(2100).nullable().optional(),
      cep: z.string().nullable().optional(),
      plano_id: z.enum(['essencial', 'completo', 'premium']).nullable().optional(),
      data_inicio: z.string().nullable().optional(),
    })
    .describe('Dados que o lead JA forneceu (no historico ou na mensagem atual). Null se ausente.'),
  faltando: z
    .array(z.string())
    .describe('Quais dos campos minimos ainda faltam para cotar (idade, veiculo_ano, cep).'),
  mensagem_sugerida: z
    .string()
    .describe('Proxima pergunta cordial e curta em PT-BR (usada so quando NAO esta cotando).'),
  precisa_humano: z
    .boolean()
    .describe(
      'true se o caso pede um humano: pedido explicito, negociacao de preco/desconto, ' +
        'reclamacao, duvida juridica, caso fora das regras, ou baixa confianca.',
    ),
  motivo_humano: z
    .string()
    .nullable()
    .optional()
    .describe('Quando precisa_humano=true, o motivo curto (para o resumo do operador).'),
});

export type Extraction = z.infer<typeof extractionSchema>;
