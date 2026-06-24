import { Mastra } from '@mastra/core';
import { registerApiRoute } from '@mastra/core/server';
import type { ContextWithMastra } from '@mastra/core/server';
import { store } from '../platform/persistence';
import { ensureSchema } from '../platform/schema';
import { extractionAgent } from '../language/extraction/extraction-agent';
import { voiceAgent } from '../language/voice/voice-agent';
import {
  omniWebhookHandler,
  omniWebhookHealth,
  type WebhookResult,
} from '../channels/omni/webhook';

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

/**
 * Adapter Hono <-> handler de canal. O handler do omni e transport-agnostic (fala WebhookRequest/
 * WebhookResult); aqui, na composition root, traduzimos o Context do server (Hono/Mastra) para a
 * request minima e a WebhookResult de volta num Response nativo. Este e o UNICO ponto que conhece
 * o framework — trocar o host HTTP (ex.: subir um Hono proprio dono do socket, Mastra so como lib)
 * e reescrever so este arquivo, sem tocar em channels/omni.
 */
function toResponse(result: WebhookResult): Response {
  if (result.body === undefined) return new Response(null, { status: result.status });
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { 'content-type': 'application/json' },
  });
}

export const mastra = new Mastra({
  // UM agente conceitual = dois pensamentos finos (sem tools): PERCEPCAO (extracao, dados
  // estruturados, readOnly) + VOZ (toda fala ao lead, incluindo as cifras — proveniencia R2.1).
  // A orquestracao e o codigo (conversation/orchestrator).
  agents: { extractionAgent, voiceAgent },
  storage: store,
  server: {
    apiRoutes: [
      // Seam do omni: o omni (ou o emulador) faz POST aqui a cada mensagem do WhatsApp.
      registerApiRoute('/omni/webhook', {
        method: 'POST',
        handler: async (c: ContextWithMastra) => {
          const result = await omniWebhookHandler({
            header: (name) => c.req.header(name),
            json: () => c.req.json(),
          });
          return toResponse(result);
        },
      }),
      // Healthcheck: o omni bate um HEAD na webhookUrl. (Hono trata HEAD como GET.)
      registerApiRoute('/omni/webhook', {
        method: 'GET',
        handler: () => toResponse(omniWebhookHealth()),
      }),
    ],
  },
});
