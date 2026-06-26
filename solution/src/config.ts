import { z } from "zod";

import { err, ok, type Result } from "./domain/core/result";

/**
 * Single validated source of truth for environment configuration.
 *
 * `ConfigSchema` covers every env var the app reads — defaults live here (zod `.default`) so no
 * adapter re-hardcodes them. The entrypoint (src/mastra/index.ts) calls `loadConfig()` and fails
 * fast on error; `buildDeps(config)` then flows the validated `Config` into the infra adapters
 * (composition root), so no adapter reads `process.env` directly.
 *
 * Two platform vars (`DATABASE_URL`, `LOG_DIR`) are also consumed by module-load singletons
 * (persistence `store`, trace) that run BEFORE `loadConfig()`. They read the same defaults via
 * `loadPlatformConfig()` — a never-throwing subset parse — to keep one source of truth without
 * coupling the import-time path to the required `OPENAI_API_KEY`. See those modules for detail.
 */
const ConfigSchema = z.object({
  OPENAI_API_KEY: z.string().min(1, "OPENAI_API_KEY is required"),

  // omni inbound (webhook auth): no default — unset means "open" (dev). Keep optional.
  OMNI_WEBHOOK_SECRET: z.string().optional(),

  // omni outbound (REST send).
  OMNI_API_URL: z.string().default("http://localhost:8882"),
  OMNI_API_KEY: z.string().default("dev-key"),
  OMNI_INSTANCE_ID: z.string().default("whatsapp-default"),

  // ops handoff target: no default — unset means "no operator configured". Keep optional.
  OPERATOR_NUMBER: z.string().optional(),

  // external /quote service.
  QUOTE_API_URL: z.string().default("http://localhost:8000"),

  // persistence (autopg). TCP-localhost form: one URL that node-pg AND Bun.SQL (pgserve's admin pool)
  // both parse — the socket form (`@/db?host=...`) has an empty host that Bun's WHATWG URL parser
  // rejects. pgserve's TCP listener is `--auth-host=password` (socket is trust), so the URL carries
  // the default password `postgres`. Default must match scripts/db.mjs.
  DATABASE_URL: z
    .string()
    .default("postgresql://postgres:postgres@127.0.0.1:5544/autoseguro"),

  // trace log dir: no static default here — the real default is computed from the package root
  // at runtime in trace.ts (join(AGENT_ROOT, "logs")). Keep optional.
  LOG_DIR: z.string().optional(),
});

export type Config = z.infer<typeof ConfigSchema>;

export interface ConfigError {
  issues: { path: string; message: string }[];
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
): Result<Config, ConfigError> {
  const result = ConfigSchema.safeParse(env);
  if (!result.success) {
    return err({
      issues: result.error.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      })),
    });
  }
  return ok(result.data);
}

/**
 * Platform-level config consumed by module-load singletons (persistence/trace) that run BEFORE the
 * entrypoint validates the full config. This is a strict SUBSET of `ConfigSchema` (same keys, same
 * defaults) with NO required fields, so it never throws at import time regardless of
 * `OPENAI_API_KEY` — the full fail-fast validation still happens at the entrypoint via
 * `loadConfig()`.
 */
const PlatformConfigSchema = ConfigSchema.pick({
  DATABASE_URL: true,
  LOG_DIR: true,
});

export type PlatformConfig = z.infer<typeof PlatformConfigSchema>;

export function loadPlatformConfig(
  env: NodeJS.ProcessEnv = process.env,
): PlatformConfig {
  // `.pick` keeps the same `.default`/`.optional`, and all picked fields are non-required, so this
  // parse cannot fail; `.parse` is safe here.
  return PlatformConfigSchema.parse(env);
}
