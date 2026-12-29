// « Since when, about… »: what is typed, the start it makes, and how it is said as time goes by.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANGS } from 'descaps-common/i18n';
import {
  aboutLong,
  aboutSince,
  agoOf,
  readAgo,
  readNumber,
  readSince,
  sinceAt,
  sinceFrom,
  sinceRank,
  yearsSince,
  type Since,
} from '../shared/dream.ts';
import { uiText } from './catalogs.ts';

const TODAY = '2026-12-29';
const about = (months: number, day = TODAY): Since => aboutSince(months, day);

test('the number: a comma or a point, the digits of any keyboard, and nothing else', () => {
  for (const [text, n] of [
    ['1,5', 1.5],
    ['1.5', 1.5],
    [' 10 ', 10],
    [',5', 0.5],
    ['2,', 2],
    ['1½', 1.5],
    ['१.५', 1.5],
    ['１．５', 1.5],
  ] as const)
    assert.equal(readNumber(text), n, text);
  for (const text of ['', '-1', '1,5,2', '1e3', 'dix', '.', '1/2']) assert.ok(Number.isNaN(readNumber(text)), text);
});

test('above zero, and 120 years at most', () => {
  assert.equal(readAgo('1,5', 'years'), 18);
  assert.equal(readAgo('8', 'months'), 8);
  assert.equal(readAgo('0,01', 'years'), 1, 'one month at least');
  assert.equal(readAgo('120', 'years'), 1440);
  assert.equal(readAgo('1440', 'months'), 1440);
  for (const [text, unit] of [
    ['0', 'years'],
    ['0,0', 'months'],
    ['-2', 'years'],
    ['120,5', 'years'],
    ['1441', 'months'],
    ['', 'years'],
  ] as const)
    assert.equal(readAgo(text, unit), null, text);
});

test('a start in the past, over the end of a year too', () => {
  assert.deepEqual(about(18), { kind: 'about', at: '2025', month: 6 });
  assert.deepEqual(about(12), { kind: 'about', at: '2025', month: 12 });
  assert.deepEqual(about(1, '2027-01-31'), { kind: 'about', at: '2026', month: 12 });
  assert.equal(sinceAt(about(1440)), '1906-12');
  assert.ok(readSince(about(1440)));
});

test('what is typed reads the same the same day, whatever the month', () => {
  for (const day of [TODAY, '2027-01-01', '2024-02-29', '2026-06-30']) {
    for (let tenths = 10; tenths <= 1200; tenths++) {
      const months = readAgo(String(tenths / 10), 'years')!,
        { n, unit } = agoOf(about(months, day), day);
      // In months when a fraction of a year would not say it: 1.2 years are 14 months.
      if (unit === 'months') assert.equal(n, months);
      else assert.ok(Math.abs(n - tenths / 10) <= 0.05 + 1e-9, `${tenths / 10}: ${n}`);
    }
    for (const n of [1, 1.5, 2, 2.25, 2.5, 7.5, 10, 120])
      assert.deepEqual(agoOf(about(readAgo(String(n), 'years')!, day), day), { n, unit: 'years' });
    for (const n of [1, 6, 8, 11, 14]) assert.deepEqual(agoOf(about(n, day), day), { n, unit: 'months' });
  }
});

test('said in months under a year, to the half under five, then in years', () => {
  const said = (m: number) => {
    const { n, unit } = aboutLong(about(m), TODAY)!;
    return `${n} ${unit}`;
  };
  assert.deepEqual([0, 8, 11, 12, 14, 15, 18, 20, 21, 30, 57, 60, 65, 66, 120].map(said), [
    '0 months',
    '8 months',
    '11 months',
    '1 years',
    '1 years',
    '1 half',
    '1 half',
    '1 half',
    '2 years',
    '2 half',
    '5 years',
    '5 years',
    '5 years',
    '6 years',
    '10 years',
  ]);
  const s = about(8);
  assert.deepEqual(aboutLong(s, '2027-10-01'), { n: 1, unit: 'half' }, 'time goes on');
  assert.deepEqual(aboutLong(s, '2020-01-01'), { n: 0, unit: 'months' }, 'never less than nothing');
});

test('a year alone, from before, stays as it is', () => {
  const old: Since = { kind: 'about', at: '2016' };
  assert.deepEqual(readSince(old), old);
  assert.deepEqual(sinceFrom('about', '2016'), old);
  assert.equal(aboutLong(old, TODAY), null);
  assert.equal(yearsSince(old, TODAY), 10);
  assert.deepEqual(agoOf(old, TODAY), { n: 10, unit: 'years' });
});

test('kept as one text, sorted, and refused when it makes no sense', () => {
  const s: Since = { kind: 'about', at: '2016', month: 4 };
  assert.equal(sinceAt(s), '2016-04');
  assert.deepEqual(sinceFrom('about', '2016-04'), s);
  assert.deepEqual(sinceFrom('day', '2016-04-02'), { kind: 'day', at: '2016-04-02' });
  assert.ok(sinceRank({ kind: 'about', at: '2016' }) < sinceRank(s) && sinceRank(s) < sinceRank({ kind: 'day', at: '2016-05-01' }));
  for (const month of [0, 13, 1.5, '4', null]) assert.equal(readSince({ ...s, month }), null, String(month));
  assert.deepEqual(readSince({ kind: 'year', at: '2016', month: 4 }), { kind: 'year', at: '2016' }, 'only for « about »');
});

test('said naturally, with the forms of each language', () => {
  const fr = uiText('fr'),
    ru = uiText('ru'),
    hi = uiText('hi');
  assert.equal(fr('since.aboutMonths', { n: 8 }), "J'en rêve depuis environ 8 mois");
  assert.equal(fr('since.aboutHalf', { n: 1 }), "J'en rêve depuis environ un an et demi");
  assert.equal(fr('since.aboutHalf', { n: 2 }), "J'en rêve depuis environ 2 ans et demi");
  assert.equal(fr('since.doneAboutHalf', { n: 1 }), 'Rêvé pendant environ un an et demi');
  assert.deepEqual([fr('form.years', { n: 1.5 }), fr('form.years', { n: 2 }), fr('form.months', { n: 1 })], ['an', 'ans', 'mois']);
  assert.equal(uiText('en')('since.aboutHalf', { n: 2 }), 'I have dreamed of it for about 2 and a half years');
  assert.equal(uiText('de')('since.aboutHalf', { n: 3 }), 'Ich träume seit etwa 3½ Jahren davon');
  assert.match(ru('since.aboutMonths', { n: 1 }), /1 месяца$/);
  assert.match(ru('since.aboutMonths', { n: 3 }), /3 месяцев$/);
  assert.match(ru('since.aboutHalf', { n: 1 }), /полутора лет$/);
  assert.match(hi('since.aboutHalf', { n: 2 }), /ढाई साल/);
  for (const lang of LANGS)
    for (const key of ['since.aboutMonths', 'since.aboutHalf', 'since.doneAboutMonths', 'since.doneAboutHalf'] as const)
      assert.equal(new Set([1, 2, 3, 4].map(n => uiText(lang)(key, { n }))).size, 4, `${lang} ${key}`);
});
