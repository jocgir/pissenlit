// The test files shared out over several machines, by how long each takes (times.json, in seconds, as measured on GitHub's
// machines). A time that is wrong or missing only makes a machine wait for another: every file is always in one part.
/** Part `n` (from 1) of `of`. The longest first, each to the part that has the least to do. */
export function part(files, times, n, of) {
  if (!Number.isInteger(n) || !Number.isInteger(of) || n < 1 || n > of) throw new Error(`No part ${n} of ${of}`);
  const time = f => times[f] ?? 15;
  const parts = Array.from({ length: of }, () => ({ files: [], sum: 0 }));
  for (const f of [...files].sort((a, b) => time(b) - time(a) || (a < b ? -1 : 1))) {
    const least = parts.reduce((a, b) => (b.sum < a.sum ? b : a));
    least.files.push(f);
    least.sum += time(f);
  }
  return parts[n - 1].files;
}
