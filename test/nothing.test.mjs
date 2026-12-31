// The shared way to look for what is readable (nothing.mjs): it finds a word wherever it is in clear, never what chance spells.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { nothingOf } from './nothing.mjs';

const finds = (words, where, says = /is readable/, how) => assert.throws(() => nothingOf(words, where, 'here', how), says);
const sealed = randomBytes(300).toString('base64url');

test('a word in clear is found, wherever it is', () => {
  for (const text of [
    'la pluie',
    '{"title":"pluie"}',
    '/dreams/pluie',
    '/api/garden/AbCdEfGhIjKlMnOp/entries/pluie',
    '#c=garden&d=pluie',
    `{"data":"${sealed}","title":"pluie"}`,
  ])
    finds('pluie', text);
  finds('Danser sous la pluie', `<h1>Danser sous la pluie</h1>`);
  finds(['héron', 'étoiles'], 'un héron');
  finds('blob:', '<img src="blob:x">');
  finds('SECRET', 'un secret', /is readable/, { cases: false });
  // A long one, even in the middle of what looks encrypted.
  for (const w of ['marmottes', 'Secret1']) finds(w, `${sealed}${w}${sealed}`);
  finds('pluie', ['rien', 'la pluie']);
});
test('in bytes too, accents included; and what is only written in base64', () => {
  const some = Buffer.concat([randomBytes(50), Buffer.from('un héron'), randomBytes(50)]);
  finds('héron', some);
  finds('héron', new Uint8Array(some));
  const plain = Buffer.from('{"title":"Danser sous la pluie, un héron"}');
  for (const way of ['base64', 'base64url']) finds('héron', `{"data":"${plain.toString(way)}"}`, /in base64/);
});
test('what chance spells in random text is no leak', () => {
  nothingOf('pluie', `${sealed}pluie${sealed}`);
  nothingOf(['pluie', 'Danser sous la pluie', 'héron', 'blob:'], [sealed, randomBytes(4000), 'le lac']);
});
test('a word chance may spell is refused, and so is a search of nothing or nowhere', () => {
  for (const w of ['S3', 'told', '1950', '', undefined]) finds(w, 'rien', /chance may spell it/);
  finds([], 'rien', /nothing is looked for/);
  finds('pluie', [], /nowhere to look/);
  finds('pluie', undefined, /neither a text/);
});
test('what is found is said with what surrounds it, not with the whole page', () => {
  try {
    nothingOf('Danser sous la pluie', `${'x '.repeat(5000)}<b>Danser sous la pluie</b>${' y'.repeat(5000)}`, 'the page');
  } catch (e) {
    assert.match(e.message, /^the page: « Danser sous la pluie » is readable: …".*<b>Danser sous la pluie<\/b>.*"…$/);
    return assert.ok(e.message.length < 400);
  }
  assert.fail('not found');
});
