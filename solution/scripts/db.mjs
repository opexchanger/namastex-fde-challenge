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
// script `db` carrega o .env (vide package.json) e DERIVA user/host/porta/nome do banco DAQUI. Sem
// variaveis paralelas: muda a URL num lugar so e tanto o db quanto o app concordam.
// O default precisa casar com o default do schema em src/config.ts.
//
// Forma TCP-localhost: `postgresql://USER:PASS@HOST:PORT/DB`. Uma URL que node-pg E o Bun.SQL (admin
// pool do pgserve) parseiam — a forma socket (`@/db?host=...`) tem host vazio que o parser WHATWG
// `new URL` do Bun rejeita. Por ser TCP padrao, `new URL` parseia direto (sem parse a mao). O
// listener TCP do pgserve e `--auth-host=password` (o socket e trust), entao a URL leva a senha
// default `postgres`.
const DEFAULT_DATABASE_URL =
  "postgresql://postgres:postgres@127.0.0.1:5544/autoseguro";
const url = new URL(process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL);
const USER = url.username || "postgres";
const PASSWORD = url.password || "postgres";
const HOST = url.hostname || "127.0.0.1";
const PORT = url.port || "5544";
const DB = decodeURIComponent(url.pathname.replace(/^\//, "")) || "autoseguro";
// Socket-dir do pgserve: o engine SEMPRE abre um socket unix; e interno ao engine, nao um parametro
// de conexao que o app use (o app fala TCP via DATABASE_URL). Default fixo. Idem o data-dir (onde os
// arquivos vivem em disco), ancorado na raiz do pacote.
const SOCKET_DIR = "/tmp/pgserve-autoseguro";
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
      host: HOST,
      port: Number(PORT),
      user: USER,
      password: PASSWORD,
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
      console.log(`[db] DATABASE_URL=postgresql://${USER}@${HOST}:${PORT}/${DB}`);
      return;
    } catch {
      await admin.end().catch(() => {});
    }
  }
  console.error("[db] postgres nao ficou pronto a tempo");
}
ensureDb();

for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
