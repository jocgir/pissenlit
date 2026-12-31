// After the tests, how long each file took, the longest first: what times.json is made from.
import { basename } from 'node:path';

export default async function* fileTimes(events) {
  const all = [];
  for await (const { type, data } of events)
    if (type === 'test:summary' && data.file) all.push([basename(data.file), Math.round(data.duration_ms / 1000)]);
  yield `Seconds by file: ${JSON.stringify(Object.fromEntries(all.sort((a, b) => b[1] - a[1])))}\n`;
}
