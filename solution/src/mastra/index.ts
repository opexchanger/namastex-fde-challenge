import { Mastra } from "@mastra/core";
import type { ContextWithMastra } from "@mastra/core/server";
import { registerApiRoute } from "@mastra/core/server";
import { buildDeps } from "../composition";
import { loadConfig } from "../config";
import { extractionAgent, voiceAgent } from "../infra/llm/agents";
import { store } from "../infra/llm/persistence";
import {
  omniWebhookHandler,
  omniWebhookHealth,
  type WebhookResult,
} from "../infra/messaging/inbound/webhook";

/**
 * Composition root (lives here by Mastra CLI convention — `mastra dev`/`build` resolve the
 * instance via --dir, default src/mastra). Wiring only: load config, build deps, register routes.
 */

const configResult = loadConfig();
if (configResult.isErr()) {
  const issues = configResult.error.issues
    .map((i) => `${i.path}: ${i.message}`)
    .join("; ");
  throw new Error(`config inválida: ${issues}`);
}
const deps = buildDeps(configResult.value);

/** Hono <-> channel-handler adapter. The omni handler is transport-agnostic; this is the only
 * point that knows the framework — swapping the HTTP host rewrites just this file. */
function toResponse(result: WebhookResult): Response {
  if (result.body === undefined)
    return new Response(null, { status: result.status });
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { "content-type": "application/json" },
  });
}

export const mastra = new Mastra({
  agents: { extractionAgent, voiceAgent },
  storage: store,
  server: {
    apiRoutes: [
      registerApiRoute("/omni/webhook", {
        method: "POST",
        handler: async (c: ContextWithMastra) => {
          const result = await omniWebhookHandler(
            {
              header: (name) => c.req.header(name),
              json: () => c.req.json(),
            },
            deps,
          );
          return toResponse(result);
        },
      }),
      registerApiRoute("/omni/webhook", {
        method: "GET",
        handler: () => toResponse(omniWebhookHealth()),
      }),
    ],
  },
});
