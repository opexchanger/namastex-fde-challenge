/**
 * Auth do webhook do omni. Se OMNI_WEBHOOK_SECRET estiver setado, exige o header
 * `Authorization: Bearer <secret>`. Sem secret configurado = aberto (dev).
 */
const WEBHOOK_SECRET = process.env.OMNI_WEBHOOK_SECRET;

/** Valida o header Authorization do request. Transport-agnostic: recebe o valor cru do header. */
export function isAuthorized(authHeader: string | undefined): boolean {
  if (!WEBHOOK_SECRET) return true; // sem secret = aberto (dev)
  return (authHeader ?? '') === `Bearer ${WEBHOOK_SECRET}`;
}
