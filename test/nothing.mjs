// « Nothing readable is sent, or left »: one way to look for it. What is encrypted, an id or a hash is random text, and a short
// word is spelled there now and then: a test that looks for « S3 » anywhere fails by chance, and one that skips what is encrypted
// would not see a text left in clear beside it. So a word that chance may spell is refused, not looked for less.
import assert from 'node:assert/strict';

/** In random text, 64 letters are possible at each place: six in a row are spelled once in 7 × 10^10 places, five once in 10^9. */
const LONG = 6,
  SHORT = 5;
const random = /^[\w+/=-]+$/,
  // Without « / » when a word is looked for: an address may hold one after an id.
  sealed = /[\w-]{24,}/g,
  runs = /[\w+/=-]{24,}/g;

function around(text, at, length) {
  const cut = text.slice(Math.max(0, at - 80), at + length + 80);
  return JSON.stringify(cut);
}
/** Where `word` is in `text`, or -1; a short one inside a long run of letters and figures, as what is encrypted is, is chance. */
function find(text, word) {
  if (word.length >= LONG || !random.test(word)) return text.indexOf(word);
  const hidden = text.replace(sealed, run => ' '.repeat(run.length));
  return hidden.indexOf(word);
}
/** What was only put in base64, not encrypted, is readable too. */
const opened = text => [...text.matchAll(runs)].map(([run]) => Buffer.from(run, 'base64').toString('latin1'));

/**
 * None of these words is in `where`: a text, bytes, or a list of them. `what` says which, when one is found; `cases`: false when
 * capitals count for nothing. A word is at least five letters, or has something random text never has (a space, an accent, « : »).
 */
export function nothingOf(words, where, what = '', { cases = true } = {}) {
  const lower = s => (cases ? s : s.toLowerCase()),
    all = [words].flat();
  assert.ok(all.length, 'nothing is looked for');
  for (const w of all)
    assert.ok(
      typeof w === 'string' && (w.length >= SHORT || (w.length > 1 && !random.test(w))),
      `« ${w} »: chance may spell it, take a longer word`,
    );
  const texts = [where].flat();
  assert.ok(texts.length, `${what}: nowhere to look`);
  for (const x of texts) {
    const bytes = typeof x !== 'string';
    assert.ok(!bytes || x instanceof Uint8Array, `${what}: neither a text nor bytes`);
    const text = lower(bytes ? Buffer.from(x.buffer, x.byteOffset, x.byteLength).toString('latin1') : x),
      clear = lower(opened(text).join('\n'));
    for (const w of all) {
      const word = lower(w),
        // Bytes are read one by one: so is the word, whatever its accents.
        raw = Buffer.from(word).toString('latin1');
      for (const [in_, seek, how] of [
        [text, bytes ? raw : word, ''],
        [clear, raw, ', in base64'],
      ]) {
        const at = how ? in_.indexOf(seek) : find(in_, seek);
        // Not the whole page: the word and what surrounds it.
        if (at >= 0) assert.fail(`${what && what + ': '}« ${w} » is readable${how}: …${around(in_, at, seek.length)}…`);
      }
    }
  }
}

/**
 * A change of the garden as the server can read it: all of it but the ids and what is encrypted. Those are random, and a word of
 * four letters is spelled there now and then; so they are looked at apart: nothing in what is encrypted reads as text.
 */
export const readable = body => {
  const { index, put = [], ...rest } = JSON.parse(body);
  for (const sealed of [index, ...put.map(p => p.data)]) {
    assert.match(sealed, /^[\w-]{1000,}$/);
    assert.doesNotMatch(Buffer.from(sealed, 'base64url').toString('latin1'), /[\w\s":,{}]{24}/, 'encrypted');
  }
  for (const p of put) assert.match(p.id, /^[\w-]{16}$/);
  return JSON.stringify([rest, put.map(({ id, data, ...more }) => more)]);
};
