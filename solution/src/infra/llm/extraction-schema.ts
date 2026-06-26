import { z } from "zod";

/**
 * Structured output of the perceive run (contract: spec/agent-contract.md). The LLM reads the
 * messy PT-BR text and returns THIS — cold fields + a handoff flag. The backend decides flow from
 * these fields, never prose. The perception adapter maps this shape to the domain ExtractedContext.
 *
 * Field NAMES are English (our schema is ours — spec/glossary.md language policy); the `.describe()`
 * prose stays PT-BR because it instructs the model on a Portuguese extraction task. Lean field set
 * (project decision): no plan / startDate; carModel is collected (it gates the quote) but is not a
 * /quote field.
 */
export const extractionSchema = z.object({
  profile: z
    .object({
      age: z.number().int().min(0).max(200).nullable().optional(),
      carYear: z.number().int().min(1950).max(2100).nullable().optional(),
      carModel: z.string().nullable().optional(),
      cep: z.string().nullable().optional(),
    })
    .describe(
      "Dados que o lead JÁ forneceu (no histórico ou na mensagem atual). Null se ausente.",
    ),
  needsHuman: z
    .boolean()
    .describe(
      "true se o caso pede um humano: pedido explicito, negociacao de preco/desconto, " +
        "reclamacao, duvida juridica, caso fora das regras, ou baixa confianca.",
    ),
  humanReason: z
    .string()
    .nullable()
    .optional()
    .describe(
      "Quando needsHuman=true, o motivo curto (para o resumo do operador).",
    ),
});

export type Extraction = z.infer<typeof extractionSchema>;
