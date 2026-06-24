/**
 * Situacoes (v1) + o builder do `system` por-situacao da VOZ.
 *
 * O codigo computa UMA `situacao` enumerada (gate R1, branch R4, handoff R5, midia R8) e a voz
 * e dirigida por ela via `system` por-chamada. O texto aqui sao PROMPTS/instrucoes para a voz —
 * NAO sao a saida ao lead (a voz escreve a fala). Por isso podem ser strings em codigo: o que a
 * hard rule proibe e fala AO LEAD em codigo, nao instrucao para o modelo.
 *
 * O contexto entra ESTRUTURADO (situacao, perfil, faltantes, figuras do 200, motivo) e o builder
 * monta o `system` da chamada. (`ainda_esperando` foi deferido — precisa de timer, fora da v1.)
 */

export type Situacao =
  | 'coletar'
  | 'cotando'
  | 'cotacao_pronta'
  | 'recusado'
  | 'dado_inconsistente'
  | 'handoff'
  | 'erro'
  | 'pedir_texto'
  | 'ja_encaminhado';

/** Campos minimos do perfil que a voz pode mencionar (nao-PII). */
export interface VoicePerfil {
  idade?: number | null;
  veiculo_ano?: number | null;
  cep?: string | null;
  plano_id?: string | null;
}

/** Contexto estruturado que dirige a voz numa chamada. */
export interface SituationContext {
  perfil?: VoicePerfil;
  /** Campos minimos que ainda faltam (computados pelo codigo), p/ `coletar`. */
  faltantes?: string[];
  /** Figuras do payload 200 (so em `cotacao_pronta`) — a voz escreve a msg COM os numeros. */
  figuras?: unknown;
  /** Motivo (do servico) para `recusado`; razao de handoff; etc. */
  motivo?: string;
}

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

function perfilLinha(perfil?: VoicePerfil): string {
  if (!perfil) return '';
  const parts: string[] = [];
  if (perfil.idade != null) parts.push(`idade=${perfil.idade}`);
  if (perfil.veiculo_ano != null) parts.push(`ano do veiculo=${perfil.veiculo_ano}`);
  if (perfil.cep != null) parts.push(`cep=${perfil.cep}`);
  if (perfil.plano_id != null) parts.push(`plano=${perfil.plano_id}`);
  return parts.length ? `\n\nO que ja sabemos do lead: ${parts.join(', ')}.` : '';
}

const FALTANTE_LABEL: Record<string, string> = {
  idade: 'a idade do condutor',
  veiculo_ano: 'o ano do veiculo',
  cep: 'o CEP',
};

function instrucao(situacao: Situacao, ctx: SituationContext): string {
  switch (situacao) {
    case 'coletar': {
      const faltam = (ctx.faltantes ?? []).map((f) => FALTANTE_LABEL[f] ?? f);
      const alvo = faltam[0] ?? 'o dado que ainda falta';
      return (
        `Para cotar ainda falta: ${faltam.join(', ') || 'um dado'}. ` +
        `Peca ao lead UM dado por vez (comece por ${alvo}), de forma curta e cordial. ` +
        `Nao despeje um formulario. Se o que falta for so o CEP, explique que ele ajusta o ` +
        `valor pela regiao e que, se preferir nao informar, voce segue assim mesmo.`
      );
    }
    case 'cotando':
      return (
        'Confirme que entendeu e que ja vai calcular a cotacao. Uma frase curta de ack, ' +
        'calorosa, deixando claro que e so um instante. NAO cite nenhum numero.'
      );
    case 'cotacao_pronta':
      return (
        'A cotacao saiu (status=cotado). Apresente a cotacao ao lead de forma clara e calorosa, ' +
        'ESCREVENDO os numeros a partir das figuras fornecidas abaixo: mensalidade (premio), ' +
        'plano, franquia, coberturas, carencia e, se houver, o primeiro pagamento proporcional ' +
        '(pro-rata). Use SOMENTE os valores fornecidos — nao arredonde nem invente. Formate ' +
        'valores em reais (R$ 1.234,56). Convide a seguir com a contratacao.\n\n' +
        `Figuras da cotacao (fonte: payload 200): ${JSON.stringify(ctx.figuras ?? {})}`
      );
    case 'recusado':
      return (
        'A cotacao foi recusada pelas regras de aceitacao do sistema. ' +
        `Motivo (do sistema): "${ctx.motivo ?? 'regras de aceitacao'}". ` +
        'Escreva uma mensagem curta e empatica explicando isso ao lead, sem citar precos nem ' +
        'oferecer alternativa de valor. E um "nao" educado, nao um handoff.'
      );
    case 'dado_inconsistente':
      return (
        'Algum dado ficou inconsistente e o sistema nao conseguiu cotar. Peca ao lead, de forma ' +
        'leve, para confirmar a idade e o ano do veiculo, para refazer a cotacao. NAO cite precos.'
      );
    case 'handoff':
      return (
        'O caso vai para um(a) atendente humano(a). Tranquilize o lead: diga que voce ja passou ' +
        'o caso e que alguem da equipe assume por aqui em breve. Curto e acolhedor. NAO cite precos.'
      );
    case 'erro':
      return (
        'Houve um problema tecnico do nosso lado ao processar a mensagem. Peca desculpas de ' +
        'forma leve e peca para o lead repetir/reenviar a informacao. NAO exponha o erro tecnico ' +
        'nem cite precos.'
      );
    case 'pedir_texto':
      return (
        'O lead enviou uma midia (audio/imagem/documento) que voce nao consegue abrir por este ' +
        'canal. Peca, com gentileza, para enviar a informacao por TEXTO. Lembre que para a ' +
        'cotacao bastam idade, ano do veiculo e CEP. NAO cite precos.'
      );
    case 'ja_encaminhado':
      return (
        'O caso ja foi encaminhado para um(a) atendente (estado terminal). Diga ao lead, de forma ' +
        'breve e tranquila, que o caso ja esta com a equipe e que em breve alguem responde por ' +
        'aqui. NAO cite precos.'
      );
  }
}

/** Monta o `system` por-chamada da voz a partir da situacao + contexto estruturado. */
export function buildSystem(situacao: Situacao, ctx: SituationContext): string {
  return `${PERSONA}\n\n## Situacao desta mensagem: ${situacao}\n${instrucao(situacao, ctx)}${perfilLinha(
    ctx.perfil,
  )}`;
}
