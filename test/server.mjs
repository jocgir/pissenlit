// The app on throwaway local databases, for a test file: Pissenlit's migrations, the shared database's real schema, and
// made-up people. The same as test/api.test.mjs does, for tests that start from an empty Pissenlit.
import { spawn, execFile } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** `people`: signs each in with the session « t-<name> »; `sql`: their groups, in the shared database. */
export async function startApp(people, sql) {
  const port = 9391 + Math.floor(Math.random() * 100),
    base = `http://127.0.0.1:${port}`,
    dir = mkdtempSync(join(tmpdir(), 'pissenlit-garden-')),
    wrangler = (...args) => run('npx', ['wrangler', ...args, '--local', '--persist-to', dir]),
    at = `'${new Date().toISOString()}'`,
    hash = t => createHash('sha256').update(t).digest('hex'),
    values = f => people.map(f).join(', ');
  // One after the other: two starting at once in the same new folder get in each other's way.
  await wrangler('d1', 'migrations', 'apply', 'DB');
  await wrangler('d1', 'execute', 'PL', '--file', 'node_modules/descaps-common/schema.sql');
  await wrangler(
    'd1',
    'execute',
    'PL',
    '--command',
    `INSERT INTO accounts (id,email,created) VALUES ${values(p => `('acc-${p}','${p}@exemple.test',${at})`)};
    INSERT INTO account_emails (email,account_id,confirmed) VALUES ${values(p => `('${p}@exemple.test','acc-${p}',${at})`)};
    INSERT INTO sessions (hash,account_id,created,seen,agent) VALUES ${values(p => `('${hash('t-' + p)}','acc-${p}',${at},${at},NULL)`)};
    ${sql.replaceAll('$NOW', at)}`,
  );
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
  const args = ['wrangler', 'pages', 'dev', 'public', '--ip', '127.0.0.1', '--port', String(port), '--persist-to', dir];
  for (const b of ['DEV=1', 'OFFLINE=1', 'ACCOUNTS_SECRET=test-secret']) args.push('--binding', b);
  const server = spawn('npx', [...args, '--show-interactive-dev-session=false'], { stdio: 'ignore', detached: true });
  const stop = () => {
    for (const db of Object.values(dbs)) db.close();
    try {
      process.kill(-server.pid);
    } catch {}
    rmSync(dir, { recursive: true, force: true });
  };
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(base + '/')).ok)
        return {
          base,
          dir,
          stop,
          /** SQL in a database while the app runs: 'DB' (Pissenlit's) or 'PL' (the shared one). A SELECT gives its rows. */
          sql: (db, command) =>
            /^SELECT/.test(command)
              ? dbs[db]
                  .prepare(command)
                  .all()
                  .map(r => ({ ...r }))
              : dbs[db].exec(command),
        };
    } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  stop();
  throw new Error('Test server did not start');
}
