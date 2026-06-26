/**
 * PII redaction — a privacy invariant of the domain (R6). CPF, e-mail, telefone e placa nunca
 * sao necessarios para cotar e nunca podem vazar para memoria, trace ou buffer. Pura: texto→texto,
 * idempotente, sem dependencia de framework. Por isso vive no dominio e e importada onde o dado
 * cruza uma fronteira — o ingresso do canal (R6.1) e o egresso da voz (R6.3, via processor Mastra).
 */

const PATTERNS: Array<[RegExp, string]> = [
  // CPF: 000.000.000-00 ou 00000000000
  [/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, "[CPF_REDACTED]"],
  // E-mail
  [/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, "[EMAIL_REDACTED]"],
  // Placa Mercosul (ABC1D23) ou antiga (ABC-1234 / ABC1234)
  [/\b[A-Z]{3}-?\d[A-Z0-9]\d{2}\b/g, "[PLACA_REDACTED]"],
  // Telefone BR: (11) 99999-9999, +55 11 99999-9999, 11999999999
  [/(?:\+?55\s?)?\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}\b/g, "[PHONE_REDACTED]"],
];

/** Substitui PII por marcadores. Idempotente — use antes de persistir/emitir qualquer texto livre. */
export function redact(text: string): string {
  if (!text) return text;
  let out = text;
  for (const [re, tag] of PATTERNS) out = out.replace(re, tag);
  return out;
}
