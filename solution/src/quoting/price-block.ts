/**
 * Renderizacao DETERMINISTICA do bloco de preco (R2.3) — o guard estrutural do projeto.
 *
 * Uma cotacao (200 do /quote) vira texto puro aqui, por templating de string. O LLM NUNCA
 * toca nesses numeros: o draft-agent escreve so a frase de abertura cordial, e o caminho de
 * cotacao concatena este bloco imutavel por codigo. Assim o preco que chega ao lead e, byte a
 * byte, o que o /quote devolveu — sem deriva do modelo (R2.2/R2.3).
 *
 * Campos do payload (de quote-service/app/quote_logic.py): plano_nome, premio_mensal, franquia,
 * coberturas[], carencia{coberturas,dias,observacao}, moeda, e o opcional
 * primeiro_pagamento_pro_rata{dias_cobrados,valor_primeiro_pagamento}.
 */

interface QuotePayload {
  plano_nome?: string;
  premio_mensal?: number;
  franquia?: number;
  coberturas?: string[];
  moeda?: string;
  carencia?: { coberturas?: string[]; dias?: number; observacao?: string };
  primeiro_pagamento_pro_rata?: { dias_cobrados?: number; valor_primeiro_pagamento?: number };
}

/** Formata valor monetario no padrao BR (R$ 1.234,56). */
function money(value: number | undefined, moeda = 'BRL'): string {
  if (typeof value !== 'number' || Number.isNaN(value)) return '—';
  const symbol = moeda === 'BRL' ? 'R$' : moeda;
  const formatted = value
    .toFixed(2)
    .replace('.', ',')
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${symbol} ${formatted}`;
}

const COBERTURA_LABEL: Record<string, string> = {
  colisao: 'colisão',
  roubo: 'roubo',
  furto: 'furto',
  terceiros: 'danos a terceiros',
  vidros: 'vidros',
  carro_reserva: 'carro reserva',
  assistencia_24h: 'assistência 24h',
};

function labelCobertura(c: string): string {
  return COBERTURA_LABEL[c] ?? c.replace(/_/g, ' ');
}

export function renderPriceBlock(payload: unknown): string {
  const p = (payload ?? {}) as QuotePayload;
  const moeda = p.moeda ?? 'BRL';

  const lines: string[] = [];
  lines.push('📋 *Sua cotação*');
  if (p.plano_nome) lines.push(`Plano: *${p.plano_nome}*`);
  lines.push(`Mensalidade: *${money(p.premio_mensal, moeda)}/mês*`);
  if (typeof p.franquia === 'number') lines.push(`Franquia: ${money(p.franquia, moeda)}`);

  const cobs = (p.coberturas ?? []).map(labelCobertura);
  if (cobs.length) lines.push(`Coberturas: ${cobs.join(', ')}`);

  const car = p.carencia;
  if (car && (car.coberturas?.length ?? 0) > 0 && typeof car.dias === 'number') {
    const quais = (car.coberturas ?? []).map(labelCobertura).join(' e ');
    lines.push(`Carência: ${quais} valem após ${car.dias} dias da vigência.`);
  }

  const pr = p.primeiro_pagamento_pro_rata;
  if (pr && typeof pr.valor_primeiro_pagamento === 'number') {
    lines.push(
      `1º pagamento (proporcional, ${pr.dias_cobrados} dia(s)): ${money(pr.valor_primeiro_pagamento, moeda)}. ` +
        `Os meses seguintes são integrais.`,
    );
  }

  return lines.join('\n');
}
