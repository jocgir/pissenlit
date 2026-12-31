// « Since the age of 8 », « before I am 50 »: the years worked out from a date of birth. Every date here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANGS } from 'descaps-common/i18n';
import { ageOn, dueRank, readDue, readSince, sinceRank, yearOfAge, yearsSince, type Due, type Since } from '../shared/dream.ts';
import { aged, birth, setBirth } from '../src/ui/birth.ts';
import { ageless, clean, same } from '../src/ui/garden/content.ts';
import { uiText } from './catalogs.ts';

test('an age and its year are taken; what makes no sense is not', () => {
  for (const read of [readSince, readDue]) {
    assert.deepEqual(read({ kind: 'age', at: '1988', age: 8, more: 1 }), { kind: 'age', at: '1988', age: 8 });
    assert.deepEqual(read({ kind: 'age', age: 8 }), { kind: 'age', at: null, age: 8 });
    for (const age of [0, -1, 7.5, 121, '8', null, undefined]) assert.equal(read({ kind: 'age', at: null, age }), null, String(age));
    for (const at of ['1988-05-31', 'soon', '1788', 1e9]) assert.equal(read({ kind: 'age', at, age: 8 }), null, String(at));
  }
});

test('the age on a day: the birthday not reached yet, that day, and 29 February', () => {
  assert.equal(ageOn('1980-12-31', '2026-12-30'), 45);
  assert.equal(ageOn('1980-12-30', '2026-12-30'), 46);
  assert.equal(ageOn('1980-01-01', '2026-12-30'), 46);
  // Out of a leap year, a year older on 1 March.
  assert.equal(ageOn('2000-02-29', '2026-02-28'), 25);
  assert.equal(ageOn('2000-02-29', '2026-03-01'), 26);
  assert.equal(ageOn('2000-02-29', '2028-02-29'), 28);
  // The year of an age is that of its birthday, whatever the day.
  for (const b of ['1980-01-01', '1980-02-29', '1980-12-31']) assert.deepEqual([yearOfAge(b, 8), yearOfAge(b, 50)], ['1988', '2030']);
  assert.equal(yearOfAge(null, 8), null);
});

test('no time zone moves them', () => {
  const was = process.env.TZ;
  try {
    for (const tz of ['Pacific/Kiritimati', 'America/Toronto', 'Pacific/Pago_Pago']) {
      process.env.TZ = tz;
      assert.deepEqual(
        [yearOfAge('1980-01-01', 8), ageOn('1980-01-01', '2026-01-01'), ageOn('1980-12-31', '2026-12-30')],
        ['1988', 46, 45],
        tz,
      );
    }
  } finally {
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
  }
});

test('sorted by the year worked out; without it, beside childhood, and after the deadlines that have a date', () => {
  const since = (kind: Since['kind'], at: string | null, age?: number): Since => ({ kind, at, ...(age ? { age } : {}) }),
    inOrder = [since('age', null, 8), since('year', '1987'), since('age', '1988', 8), since('year', '1989'), since('unknown', null)];
  assert.deepEqual(
    [...inOrder].reverse().sort((a, b) => sinceRank(a).localeCompare(sinceRank(b))),
    inOrder,
  );
  assert.equal(yearsSince(since('age', '1988', 8), '2026-12-30'), 38);
  const rank = (dueOn: Due | null, due: string | null = null) => dueRank({ dueOn, due, status: 'someday' }, '2026-12-30'),
    ranks = [
      rank({ kind: 'day', at: '2030-06-01' }),
      rank({ kind: 'age', at: '2030', age: 50 }),
      rank({ kind: 'year', at: '2031' }),
      rank({ kind: 'age', at: '2020', age: 40 }),
      rank({ kind: 'age', at: null, age: 50 }),
      rank(null),
    ];
  assert.deepEqual([...ranks].sort(), ranks);
});

test('worked out for the person signed in; not known is not the same as none', () => {
  const said = { kind: 'age', at: '1988', age: 8 } as const;
  try {
    setBirth(undefined);
    assert.deepEqual([birth(), aged(said).at], [null, '1988']);
    setBirth('1982-02-28');
    assert.equal(aged(said).at, '1990');
    setBirth(null);
    assert.deepEqual(aged(said), { kind: 'age', at: null, age: 8 });
    const year = { kind: 'year', at: '1988' } as const;
    assert.equal(aged(year), year);
    assert.equal(aged(null), null);
  } finally {
    setBirth(undefined);
  }
});

test('in a locked category, only the year may differ', () => {
  const c = (at: string | null, age = 8) => clean({ title: 'Voler', since: { kind: 'age', at, age }, dueOn: { kind: 'age', at, age: 50 } });
  assert.ok(!same(c('1988'), c('1990')));
  assert.ok(same(ageless(c('1988')), ageless(c(null))));
  assert.ok(!same(ageless(c('1988')), ageless(c('1988', 9))));
});

test('said in every language, with the age and the years', () => {
  for (const l of LANGS) {
    const tx = uiText(l);
    for (const age of [1, 2, 5, 21]) {
      const said = tx('since.age', { age });
      for (const s of [said, tx('since.doneAge', { age }), tx('due.age', { age })]) assert.ok(s.includes(String(age)), `${l}: ${s}`);
      for (const k of ['since.ageAgo', 'since.ageFor'] as const) {
        const s = tx(k, { said, n: 38 });
        assert.ok(s.includes(said) && s.includes('38'), `${l}: ${s}`);
      }
    }
    assert.ok(tx('form.badAge', { max: 46 }).includes('46'), l);
    assert.ok(tx('form.badAhead', { min: 47, max: 120 }).includes('47'), l);
  }
  const fr = uiText('fr');
  assert.equal(fr('since.ageAgo', { said: fr('since.age', { age: 8 }), n: 38 }), "J'en rêve depuis l'âge de 8 ans, il y a environ 38 ans");
  assert.equal(
    uiText('en')('since.ageAgo', { said: uiText('en')('since.age', { age: 8 }), n: 1 }),
    'I have dreamed of it since the age of 8, about 1 year ago',
  );
});
