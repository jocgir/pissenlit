// A test file killed in the middle leaves nothing running, nor its folders (test/keeper.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { skip, sleep } from './chrome.mjs';

const running = pid => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test('killed in the middle, a test takes its server and its Chrome down with it', { skip }, async () => {
  const script = `
    const { startApp } = await import('./test/server.mjs'), { startChrome } = await import('./test/chrome.mjs');
    const app = await startApp(['jules'], ''), chrome = await startChrome(app.base, 't-jules');
    console.log('READY ' + JSON.stringify({ pids: [app.pid, chrome.pid], dirs: [app.dir, chrome.dir] }));
    setInterval(() => {}, 1000);`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
  let said = '';
  for await (const x of child.stdout) {
    said += x;
    if (/READY .*\n/.test(said)) break;
  }
  const { pids, dirs } = JSON.parse(said.match(/READY (.*)\n/)[1]);
  assert.deepEqual(
    [pids.map(running), dirs.map(d => existsSync(d))],
    [
      [true, true],
      [true, true],
    ],
  );
  child.kill('SIGKILL');
  for (let i = 0; i < 200 && (pids.some(running) || dirs.some(d => existsSync(d))); i++) await sleep(50);
  await sleep(500);
  assert.deepEqual(
    [pids.map(running), dirs.map(d => existsSync(d))],
    [
      [false, false],
      [false, false],
    ],
  );
});
