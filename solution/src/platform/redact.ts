/**
 * Redacao de PII para os logs/traces (concern transversal de privacidade).
 *
 * O dataset e as conversas trazem CPF, e-mail, telefone e placa soltos no texto. O desafio
 * pede cuidado com dados sensiveis. O agente ja e instruido a nao ecoar PII; aqui garantimos
 * que NADA sensivel vaza para o trace persistido em disco. Usado tanto pelo ingresso do canal
 * (channels/omni) quanto pelo trace (platform/trace) — por isso vive na plataforma, nao no canal.
 */

const PATTERNS: Array<[RegExp, string]> = [
  // CPF: 000.000.000-00 ou 00000000000
  [/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[CPF_REDACTED]'],
  // E-mail
  [/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, '[EMAIL_REDACTED]'],
  // Placa Mercosul (ABC1D23) ou antiga (ABC-1234 / ABC1234)
  [/\b[A-Z]{3}-?\d[A-Z0-9]\d{2}\b/g, '[PLACA_REDACTED]'],
  // Telefone BR: (11) 99999-9999, +55 11 99999-9999, 11999999999
  [/(?:\+?55\s?)?\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}\b/g, '[PHONE_REDACTED]'],
];

/** Substitui PII por marcadores. Use antes de persistir qualquer texto livre. */
export function redact(text: string): string {
  if (!text) return text;
  let out = text;
  for (const [re, tag] of PATTERNS) out = out.replace(re, tag);
  return out;
}
