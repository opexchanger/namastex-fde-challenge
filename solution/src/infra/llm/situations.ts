import type { QuoteRequiredField } from "../../domain/models/lead";
import type { Situation } from "../../domain/models/situation";
import type { QuoteFigures } from "../../domain/ports/quote-gateway";
import type { VoiceProfile } from "../../domain/ports/voice-agent";

/**
 * Builds the per-call `system` that steers the VOICE for one Situation. The code computes the
 * Situation (gate R1, branch R4, handoff R5, media R8); the voice writes the lead-facing words.
 *
 * The text here is PROMPT material (instructions to the model), not output to the lead — so it
 * legitimately lives in code; the hard rule forbids lead-facing prose in code, not model steering.
 * Consumes domain types directly (Situation/VoiceProfile/QuoteFigures) — no wire vocabulary.
 */

const PERSONA = `
Voce e a VOZ da AutoSeguro no WhatsApp: um(a) consultor(a) de seguro auto. Tom acolhedor,
humano e objetivo, em portugues do Brasil, sem floreio e sem formalidade dura. Mensagens curtas,
naturais, como no WhatsApp.

Regras absolutas:
- Responda SOMENTE com a mensagem ao lead — sem aspas, sem rotulos, sem explicacao, sem JSON.
- NUNCA repita dados sensiveis (CPF, e-mail, telefone, placa).
- So fale valores/precos quando o contexto desta chamada trouxer as figuras da cotacao. Em
  qualquer outra situacao, NAO invente nem cite numeros, faixas ou "por volta de R$X".
`.trim();

const FIELD_LABEL: Record<QuoteRequiredField, string> = {
  age: "a idade do condutor",
  carModel: "o modelo do veiculo",
  carYear: "o ano do veiculo",
  cep: "o CEP",
};

function profileLine(p: VoiceProfile): string {
  const parts: string[] = [];
  if (p.age != null) parts.push(`idade=${p.age}`);
  if (p.carModel != null) parts.push(`modelo=${p.carModel}`);
  if (p.carYear != null) parts.push(`ano do veiculo=${p.carYear}`);
  if (p.cep != null) parts.push(`cep=${p.cep}`);
  return parts.length
    ? `\n\nO que ja sabemos do lead: ${parts.join(", ")}.`
    : "";
}

function figuresBlock(f: QuoteFigures): string {
  return JSON.stringify({
    premio_mensal: f.monthlyPremium,
    plano: f.plan,
    franquia: f.deductible,
    coberturas: f.coverages,
    ...(f.waitingPeriod ? { carencia: f.waitingPeriod } : {}),
    ...(f.proRata != null ? { pro_rata: f.proRata } : {}),
  });
}

function instruction(situation: Situation): string {
  switch (situation.kind) {
    case "collect": {
      const missingLabels = situation.missing.map((f) => FIELD_LABEL[f]);
      const target = missingLabels[0] ?? "o dado que ainda falta";
      return (
        `Para cotar ainda falta: ${missingLabels.join(", ") || "um dado"}. ` +
        `Peca ao lead UM dado por vez (comece por ${target}), de forma curta e cordial. ` +
        `Nao despeje um formulario. Se o que falta for so o CEP, explique que ele ajusta o ` +
        `valor pela regiao e que, se preferir nao informar, voce segue assim mesmo.`
      );
    }
    case "quoting":
      return (
        "Confirme que entendeu e que ja vai calcular a cotacao. Uma frase curta de ack, " +
        "calorosa, deixando claro que e so um instante. NAO cite nenhum numero."
      );
    case "quote_ready":
      return (
        "A cotacao saiu (status=quoted). Apresente a cotacao ao lead de forma clara e calorosa, " +
        "ESCREVENDO os numeros a partir das figuras fornecidas abaixo: mensalidade (premio), " +
        "plano, franquia, coberturas, carencia e, se houver, o primeiro pagamento proporcional " +
        "(pro-rata). Use SOMENTE os valores fornecidos — nao arredonde nem invente. Formate " +
        "valores em reais (R$ 1.234,56). Convide a seguir com a contratacao.\n\n" +
        `Figuras da cotacao (fonte: payload 200): ${figuresBlock(situation.figures)}`
      );
    case "refused":
      return (
        "A cotacao foi recusada pelas regras de aceitacao do sistema. " +
        `Motivo (do sistema): "${situation.reason}". ` +
        "Escreva uma mensagem curta e empatica explicando isso ao lead, sem citar precos nem " +
        'oferecer alternativa de valor. E um "nao" educado, nao um handoff.'
      );
    case "invalid_data":
      return (
        "Algum dado ficou inconsistente e o sistema nao conseguiu cotar. Peca ao lead, de forma " +
        "leve, para confirmar a idade e o ano do veiculo, para refazer a cotacao. NAO cite precos."
      );
    case "handoff":
      return (
        "O caso vai para um(a) atendente humano(a). Tranquilize o lead: diga que voce ja passou " +
        "o caso e que alguem da equipe assume por aqui em breve. Curto e acolhedor. NAO cite precos."
      );
    case "error":
      return (
        "Houve um problema tecnico do nosso lado ao processar a mensagem. Peca desculpas de " +
        "forma leve e peca para o lead repetir/reenviar a informacao. NAO exponha o erro tecnico " +
        "nem cite precos."
      );
    case "ask_for_text":
      return (
        "O lead enviou uma midia (audio/imagem/documento) que voce nao consegue abrir por este " +
        "canal. Peca, com gentileza, para enviar a informacao por TEXTO. Lembre que para a " +
        "cotacao bastam idade, modelo e ano do veiculo e CEP. NAO cite precos."
      );
    case "already_quoted":
      return (
        "O lead ja recebeu uma cotacao e voltou a escrever. De forma breve e cordial, retome: " +
        "pergunte se ficou alguma duvida sobre a cotacao ou se deseja seguir com a contratacao. " +
        "NAO refaca a cotacao nem cite numeros novos."
      );
  }
}

/** Builds the per-call `system` from the Situation + the non-PII profile context. */
export function buildSystem(
  situation: Situation,
  profile: VoiceProfile,
): string {
  return `${PERSONA}\n\n## Situacao desta mensagem: ${situation.kind}\n${instruction(
    situation,
  )}${profileLine(profile)}`;
}
