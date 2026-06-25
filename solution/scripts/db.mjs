#!/usr/bin/env node
/**
 * Sobe o autopg (pgserve) — Postgres 18 embarcado — e garante o banco da aplicacao.
 *
 * autopg = binario nativo (sem docker, sem credenciais): expoe socket unix com auth `trust`
 * + TCP em localhost. O `postmaster` NAO auto-provisiona o banco por nome (isso e do router
 * em modo daemon), entao aqui criamos o DB `autoseguro` se faltar. Vide spec/architecture.md §3.1.
 *
 * Uso: `pnpm db:up` (deixe rodando num terminal; `pnpm dev` em outro).
 * Encerrar: Ctrl-C.
 */
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const here = dirname(fileURLToPath(import.meta.url));

// Fonte unica de verdade: DATABASE_URL — a MESMA var que o app/config usam (src/config.ts). O
// script `db` carrega o .env (vide package.json) e DERIVA porta/socket/nome do banco DAQUI. Sem
// variaveis paralelas: muda a URL num lugar so e tanto o db quanto o app concordam.
// O default precisa casar com o default do schema em src/config.ts.
const DEFAULT_DATABASE_URL =
  "postgresql://postgres@/autoseguro?host=/tmp/pgserve-autoseguro&port=5544";
// Forma socket (pgserve): `postgresql://USER@/DB?host=SOCKET_DIR&port=PORT`. `new URL` rejeita o
// host vazio dessa forma, entao parseamos a mao: query (host/port) via URLSearchParams, user/db via
// regex. socket-dir + port vivem na query porque a conexao e por socket unix, nao TCP.
const raw = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
const [authority, query = ""] = raw.replace(/^postgres(ql)?:\/\//, "").split("?");
const params = new URLSearchParams(query);

const USER = authority.match(/^([^@/]+)@/)?.[1] ?? "postgres";
const DB = authority.split("/").slice(1).join("/") || "autoseguro";
const SOCKET_DIR = params.get("host") ?? "/tmp/pgserve-autoseguro";
const PORT = params.get("port") ?? "5544";
// Diretorio de dados do pgserve — concern SO do script (onde os arquivos vivem em disco): NAO e
// parametro de conexao, nao mora na URL. Default ancorado na raiz do pacote.
const DATA = resolve(here, "..", ".pgdata");

// Identificador SQL simples — o DB vem de env, default constante; guarda contra injecao.
if (!/^[a-z_][a-z0-9_]*$/i.test(DB)) {
  console.error(`[db] nome de banco invalido: ${DB}`);
  process.exit(1);
}

const child = spawn(
  "pgserve",
  [
    "postmaster",
    "--port",
    PORT,
    "--socket-dir",
    SOCKET_DIR,
    "--data",
    DATA,
    "--pgvector",
    "--log",
    "info",
  ],
  { stdio: "inherit" },
);
child.on("error", (e) => {
  console.error(
    `[db] falha ao iniciar pgserve (instalado? \`pnpm install\`): ${e.message}`,
  );
  process.exit(1);
});
child.on("exit", (code) => process.exit(code ?? 0));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function ensureDb() {
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    const admin = new pg.Client({
      host: SOCKET_DIR,
      port: Number(PORT),
      user: USER,
      database: "postgres",
    });
    try {
      await admin.connect();
      const ex = await admin.query(
        "select 1 from pg_database where datname=$1",
        [DB],
      );
      if (!ex.rowCount) {
        await admin.query(`CREATE DATABASE ${DB}`);
        console.log(`[db] banco "${DB}" criado`);
      }
      await admin.end();
      console.log(
        `[db] pronto: ${DB} @ ${SOCKET_DIR} (porta ${PORT}, dados em ${DATA})`,
      );
      console.log(
        "[db] DATABASE_URL=" +
          `postgresql://${USER}@/${DB}?host=${SOCKET_DIR}&port=${PORT}`,
      );
      return;
    } catch {
      await admin.end().catch(() => {});
    }
  }
  console.error("[db] postgres nao ficou pronto a tempo");
}
ensureDb();

for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
