// Nothing a test starts outlives it: its server and its Chrome are stopped, and their folders erased, however its process
// ends, killed included. A process apart sees to it: it is told what to stop, and does so once this one is gone.
import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

let keeper;
/** What is to be stopped (a process's number, or a group's with « - ») or erased (a folder) if this process ends first. */
export const keep = what => tell('+', what);
/** Stopped or erased already. */
export const release = what => tell('-', what);
function tell(sign, what) {
  if (!what) return;
  if (!keeper) {
    // Detached: Ctrl-C in a terminal must not stop it too.
    keeper = spawn(process.execPath, [import.meta.filename], { detached: true, stdio: ['pipe', 'ignore', 'ignore'] });
    keeper.stdin.on('error', () => {});
    keeper.unref();
    keeper.stdin.unref();
  }
  keeper.stdin.write(`${sign}${what}\n`);
}

if (process.argv[1] === import.meta.filename) {
  let told = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', x => (told += x));
  process.stdin.on('end', async () => {
    const left = new Set();
    for (const line of told.split('\n').filter(Boolean)) {
      if (line[0] === '+') left.add(line.slice(1));
      else left.delete(line.slice(1));
    }
    const all = [...left];
    for (const pid of all.filter(x => /^-?\d+$/.test(x))) {
      try {
        process.kill(Number(pid), 'SIGKILL');
      } catch {}
    }
    // More than once: what a Chrome leaves behind may still write there for a moment.
    const dirs = all.filter(x => x.startsWith('/'));
    for (let i = 0; i < 20 && dirs.some(d => existsSync(d)); i++) {
      for (const dir of dirs) {
        try {
          rmSync(dir, { recursive: true, force: true });
        } catch {}
      }
      await sleep(250);
    }
  });
}
