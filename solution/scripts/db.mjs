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
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import pg from 'pg';

const here = dirname(fileURLToPath(import.meta.url));

const PORT = process.env.OMNI_PG_PORT ?? '5544';
const SOCKET_DIR = process.env.OMNI_PG_SOCKET_DIR ?? '/tmp/pgserve-autoseguro';
const DATA = process.env.OMNI_PG_DATA ?? resolve(here, '..', '.pgdata');
const DB = process.env.OMNI_PG_DB ?? 'autoseguro';

// Identificador SQL simples — o DB vem de env, default constante; guarda contra injecao.
if (!/^[a-z_][a-z0-9_]*$/i.test(DB)) {
  console.error(`[db] nome de banco invalido: ${DB}`);
  process.exit(1);
}

const child = spawn(
  'pgserve',
  ['postmaster', '--port', PORT, '--socket-dir', SOCKET_DIR, '--data', DATA, '--pgvector', '--log', 'info'],
  { stdio: 'inherit' },
);
child.on('error', (e) => {
  console.error(`[db] falha ao iniciar pgserve (instalado? \`pnpm install\`): ${e.message}`);
  process.exit(1);
});
child.on('exit', (code) => process.exit(code ?? 0));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function ensureDb() {
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    const admin = new pg.Client({ host: SOCKET_DIR, port: Number(PORT), user: 'postgres', database: 'postgres' });
    try {
      await admin.connect();
      const ex = await admin.query('select 1 from pg_database where datname=$1', [DB]);
      if (!ex.rowCount) {
        await admin.query(`CREATE DATABASE ${DB}`);
        console.log(`[db] banco "${DB}" criado`);
      }
      await admin.end();
      console.log(`[db] pronto: ${DB} @ ${SOCKET_DIR} (porta ${PORT}, dados em ${DATA})`);
      console.log('[db] OMNI_PG_URL=' + `postgresql://postgres@/${DB}?host=${SOCKET_DIR}&port=${PORT}`);
      return;
    } catch {
      await admin.end().catch(() => {});
    }
  }
  console.error('[db] postgres nao ficou pronto a tempo');
}
ensureDb();

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
