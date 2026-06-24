import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Contexto da requisicao (traceId, chatId, remetente), propagado via AsyncLocalStorage.
 *
 * Por que: o canal recebe a identidade do lead (do omni), mas os servicos (quote, handoff) so
 * recebem seus inputs. Em vez de poluir as assinaturas com traceId/chatId, o orquestrador roda
 * dentro de `runWithOmniContext(...)` e os servicos leem daqui para correlacionar os traces.
 * E contexto de logging transversal — por isso vive na plataforma.
 */

export interface OmniContext {
  traceId: string;
  chatId: string;
  sender?: string;
}

const als = new AsyncLocalStorage<OmniContext>();

export function runWithOmniContext<T>(ctx: OmniContext, fn: () => Promise<T>): Promise<T> {
  return als.run(ctx, fn);
}

export function currentOmniContext(): OmniContext | undefined {
  return als.getStore();
}
