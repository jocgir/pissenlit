// The app on throwaway local databases, for a test file: Pissenlit's migrations, the shared database's real schema, and
// made-up people. It runs on Miniflare, what `wrangler pages dev` itself runs on, without wrangler's own server in front:
// that one takes seconds to start, watches the files, and may lose its connection to the app (it then only repeats the reads).
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { keep, release } from './keeper.mjs';
import { unstable_getMiniflareWorkerOptions as optionsOf } from 'wrangler';

// Wrangler's own version of it, always.
const { convertV4MiniflareOptions, Miniflare } = createRequire(createRequire(import.meta.url).resolve('wrangler'))('miniflare');
const run = promisify(execFile);
/** How the shared database keeps a session's token. */
export const hash = t => createHash('sha256').update(t).digest('hex');

/** What every test file starts from, in a new folder: the server's code, and the two databases, empty but for their tables. */
export async function prepare() {
  const dir = mkdtempSync(join(tmpdir(), 'pissenlit-ready-'));
  keep(dir);
  const wrangler = (...args) => run('npx', ['wrangler', ...args]),
    d1 = (...args) => wrangler('d1', ...args, '--local', '--persist-to', join(dir, 'data'));
  await Promise.all([
    wrangler('pages', 'functions', 'build', '--outdir', join(dir, 'server')),
    // One after the other: two starting at once in the same new folder get in each other's way.
    d1('migrations', 'apply', 'DB').then(() => d1('execute', 'PL', '--file', 'node_modules/descaps-common/schema.sql')),
  ]);
  return dir;
}

/** The number of the server's process, which Miniflare does not give: this one's child. */
async function workerd() {
  const { stdout } = await run('ps', ['-A', '-o', 'pid=,ppid=,command=']);
  const line = stdout.split('\n').find(l => Number(l.trim().split(/\s+/)[1]) === process.pid && l.includes('workerd'));
  assert.ok(line, 'the server runs');
  return Number(line.trim().split(/\s+/)[0]);
}

/**
 * `people`: signs each in with the session « t-<name> »; `sql`: their groups, in the shared database; `web`: answers in the place
 * of the whole internet what the server asks for (a Request, to a Response), which is otherwise out of reach.
 */
export async function startApp(people, sql, web = () => new Response(null, { status: 502 })) {
  const made = process.env.PISSENLIT_TEST_READY,
    ready = made ?? (await prepare()),
    dir = mkdtempSync(join(tmpdir(), 'pissenlit-app-')),
    at = `'${new Date().toISOString()}'`,
    values = f => people.map(f).join(', ');
  keep(dir);
  cpSync(ready, dir, { recursive: true });
  if (!made) rmSync(ready, { recursive: true, force: true });
  // Read and written directly while the app runs, as wrangler does, without starting it each time.
  const files = readdirSync(dir, { recursive: true }).filter(f => f.endsWith('.sqlite') && !f.endsWith('metadata.sqlite'));
  const open = table => {
    for (const f of files) {
      const db = new DatabaseSync(join(dir, f), { timeout: 5000 });
      if (db.prepare('SELECT 1 FROM sqlite_master WHERE name=?').get(table)) return db;
      db.close();
    }
    throw new Error(`No database with ${table}`);
  };
  const dbs = { DB: open('dream_lists'), PL: open('accounts') };
  dbs.PL.exec(`INSERT INTO accounts (id,email,created) VALUES ${values(p => `('acc-${p}','${p}@exemple.test',${at})`)};
    INSERT INTO account_emails (email,account_id,confirmed) VALUES ${values(p => `('${p}@exemple.test','acc-${p}',${at})`)};
    INSERT INTO sessions (hash,account_id,created,seen,agent) VALUES ${values(p => `('${hash('t-' + p)}','acc-${p}',${at},${at},NULL)`)};
    ${sql.replaceAll('$NOW', at)}`);
  const { workerOptions } = optionsOf('wrangler.toml');
  const app = new Miniflare(
    convertV4MiniflareOptions({
      host: '127.0.0.1',
      port: 0,
      resourcePersistencePath: join(dir, 'data', 'v3'),
      ...workerOptions,
      name: 'pissenlit',
      modules: [
        // Around the server, only here: its requests wait while a test writes in the same database (patient.mjs).
        {
          type: 'ESModule',
          path: join(dir, 'server', 'patient.js'),
          contents: readFileSync(new URL('patient.mjs', import.meta.url), 'utf8'),
        },
        { type: 'ESModule', path: join(dir, 'server', 'index.js') },
      ],
      modulesRoot: join(dir, 'server'),
      modulesRules: undefined,
      bindings: { ...workerOptions.bindings, DEV: '1', OFFLINE: '1', ACCOUNTS_SECRET: 'test-secret' },
      outboundService: web,
      // As Cloudflare Pages does: the functions first, then the files, and the page for an unknown address.
      assets: {
        directory: 'public',
        binding: 'ASSETS',
        routerConfig: { has_user_worker: true, invoke_user_worker_ahead_of_assets: true },
        assetConfig: { not_found_handling: 'single-page-application' },
      },
    }),
  );
  let pid;
  const stop = async () => {
    for (const db of Object.values(dbs)) db.close();
    await app.dispose();
    release(pid);
    rmSync(dir, { recursive: true, force: true });
    release(dir);
  };
  try {
    const base = (await app.ready).origin;
    pid = await workerd();
    keep(pid);
    return {
      base,
      dir,
      pid,
      stop,
      /** SQL in a database while the app runs: 'DB' (Pissenlit's) or 'PL' (the shared one). A SELECT gives its rows. */
      sql: (db, command) =>
        /^\s*SELECT/.test(command)
          ? dbs[db]
              .prepare(command)
              .all()
              .map(r => ({ ...r }))
          : dbs[db].exec(command),
    };
  } catch (e) {
    await stop();
    throw e;
  }
}
