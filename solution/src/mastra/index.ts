import { Mastra } from '@mastra/core';
import { registerApiRoute } from '@mastra/core/server';
import { store } from '../platform/persistence';
import { ensureSchema } from '../platform/schema';
import { extractionAgent } from '../language/extraction/extraction-agent';
import { draftAgent } from '../language/drafting/draft-agent';
import { omniWebhookHandler, omniWebhookHealth } from '../channels/omni/webhook';

/**
 * Composition root. Fica em src/mastra/index.ts por convencao da CLI (`mastra dev`/`build`
 * resolvem o instance aqui, via --dir cujo default e src/mastra). E so wiring: importa os
 * componentes dos modulos de dominio/plataforma/canal e os monta. Nenhuma logica vive aqui.
 */

// Garante a tabela de flow-state (+ buffer) no boot. Memoizada; idempotente.
void ensureSchema().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('[flow-state] falha ao criar schema:', err instanceof Error ? err.message : err);
});

export const mastra = new Mastra({
  // Dois agentes finos (sem tools): extracao (dados estruturados) + redacao (prosa). O preco
  // nunca passa por nenhum deles (R2.2). A orquestracao e o codigo (conversation/orchestrator).
  agents: { extractionAgent, draftAgent },
  storage: store,
  server: {
    apiRoutes: [
      // Seam do omni: o omni (ou o emulador) faz POST aqui a cada mensagem do WhatsApp.
      registerApiRoute('/omni/webhook', {
        method: 'POST',
        handler: omniWebhookHandler,
      }),
      // Healthcheck: o omni bate um HEAD na webhookUrl. (Hono trata HEAD como GET.)
      registerApiRoute('/omni/webhook', {
        method: 'GET',
        handler: omniWebhookHealth,
      }),
    ],
  },
});
