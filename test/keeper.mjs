// Nothing a test starts outlives it: its server and its Chrome are stopped, and their folders erased, however its process
// ends, killed included. A process apart sees to it: it is told what to stop, and does so once this one is gone.
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';

let keeper;
/** What is to be stopped (a process's number) or erased (a folder) if this process ends first. */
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
  process.stdin.on('end', () => {
    const left = new Set();
    for (const line of told.split('\n').filter(Boolean)) {
      if (line[0] === '+') left.add(line.slice(1));
      else left.delete(line.slice(1));
    }
    const all = [...left];
    for (const pid of all.filter(x => /^\d+$/.test(x))) {
      try {
        process.kill(Number(pid), 'SIGKILL');
      } catch {}
    }
    for (const dir of all.filter(x => x.startsWith('/'))) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
}
