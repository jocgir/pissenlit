// « For when? »: what is taken, how it is said as time goes by, what sorts it, and the seasons of both hemispheres.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANGS } from 'descaps-common/i18n';
import {
  aboutAhead,
  aboutDue,
  aheadOf,
  dueRank,
  isSouthern,
  nextSeason,
  readDue,
  SEASONS,
  seasonDue,
  seasonEnd,
  type Due,
  type Status,
} from '../shared/dream.ts';
import { isSouth } from '../src/ui/hemisphere.ts';
import { uiText } from './catalogs.ts';

const TODAY = '2026-12-30';

test('what is taken, and what makes no sense', () => {
  for (const d of [
    { kind: 'year', at: '2028' },
    { kind: 'about', at: '2146-12' },
    { kind: 'month', at: '2027-06' },
    { kind: 'summer', at: '2027-06' },
    { kind: 'summer', at: '2027-12' },
    { kind: 'day', at: '2028-02-29' },
    { kind: 'year', at: '2020' },
  ])
    assert.deepEqual(readDue({ ...d, more: 1 }), d);
  for (const d of [
    null,
    'soon',
    { kind: 'year' },
    { kind: 'year', at: 2028 },
    { kind: 'year', at: '2028-06' },
    { kind: 'about', at: '2028' },
    { kind: 'month', at: '2027-13' },
    { kind: 'summer', at: '2027-07' },
    { kind: 'day', at: '2027-02-29' },
    { kind: 'year', at: '3028' },
    { kind: 'monsoon', at: '2027-06' },
  ])
    assert.equal(readDue(d), null, JSON.stringify(d));
});

test('about: less is left as time goes by, and then it is soon, never late', () => {
  const d = aboutDue(24, TODAY);
  assert.deepEqual(d, { kind: 'about', at: '2028-12' });
  assert.deepEqual(aheadOf(d, TODAY), { n: 2, unit: 'years' });
  assert.deepEqual(aboutAhead(d, '2027-12-30'), { n: 1, unit: 'years' });
  assert.deepEqual(aboutAhead(d, '2027-06-15'), { n: 1, unit: 'half' });
  assert.deepEqual(aboutAhead(d, '2028-10-01'), { n: 2, unit: 'months' });
  assert.equal(aboutAhead(d, '2031-01-01').n, 0);
  assert.deepEqual(aboutDue(1, '2026-12-31'), { kind: 'about', at: '2027-01' });
});

test('a season starts six months later south of the equator', () => {
  assert.deepEqual(
    SEASONS.map(s => [seasonDue(s, '2027', false).at, seasonDue(s, '2027', true).at]),
    [
      ['2027-03', '2027-09'],
      ['2027-06', '2027-12'],
      ['2027-09', '2027-03'],
      ['2027-12', '2027-06'],
    ],
  );
  for (const s of SEASONS)
    for (const south of [false, true]) {
      const d = seasonDue(s, '2027', south);
      assert.deepEqual([readDue(d), isSouthern(d)], [d, south]);
    }
  assert.equal(isSouthern({ kind: 'month', at: '2027-06' }), null);
  assert.equal(seasonEnd(seasonDue('winter', '2027', false)), '2028-02');
  assert.deepEqual(nextSeason(TODAY, false), { kind: 'spring', at: '2027-03' });
  assert.deepEqual(nextSeason('2027-04-02', true), { kind: 'winter', at: '2027-06' });
  for (const z of ['Australia/Sydney', 'America/Sao_Paulo', 'America/Argentina/Buenos_Aires', 'Africa/Johannesburg', 'Pacific/Auckland'])
    assert.ok(isSouth(z), z);
  for (const z of ['America/Toronto', 'America/Port-au-Prince', 'Europe/Paris', 'Asia/Kolkata', 'Pacific/Honolulu', 'UTC', ''])
    assert.ok(!isSouth(z), z);
});

test('the soonest first; gone by, after those to come; then the words, nothing, and those come true', () => {
  const d = (dueOn: Due | null, due: string | null = null, status: Status = 'someday') => ({ dueOn, due, status }),
    order = [
      d({ kind: 'day', at: TODAY }),
      // Gone by, but still « soon ».
      d({ kind: 'about', at: '2024-01' }),
      d({ kind: 'winter', at: '2026-12' }),
      d({ kind: 'month', at: '2027-06' }),
      d({ kind: 'summer', at: '2027-06' }),
      d({ kind: 'year', at: '2027' }),
      d({ kind: 'about', at: '2028-12' }),
      d({ kind: 'year', at: '2025' }),
      d({ kind: 'day', at: '2026-12-29' }),
      d(null, 'à la retraite'),
      d(null),
      d({ kind: 'year', at: '2027' }, null, 'done'),
    ],
    ranks = order.map(x => dueRank(x, TODAY));
  assert.deepEqual([...ranks].sort(), ranks);
  assert.ok(dueRank(d({ kind: 'year', at: '2026' }), TODAY).startsWith('0'), 'this year is not over');
});

test('said in every language', () => {
  const fr = uiText('fr');
  assert.equal(fr('due.season', { season: 'summer', year: '2027' }), 'été 2027');
  assert.equal(fr('due.season', { season: 'winter', year: '2027–2028' }), 'hiver 2027–2028');
  assert.equal(fr('due.about', { n: 1 }), 'dans environ 1 an');
  assert.equal(fr('due.aboutHalf', { n: 1 }), 'dans environ un an et demi');
  assert.equal(uiText('ja')('due.season', { season: 'autumn', year: '2027' }), '2027年秋');
  assert.match(uiText('ru')('due.about', { n: 5 }), /5 лет$/);
  for (const lang of LANGS) {
    const t = uiText(lang);
    for (const key of ['due.about', 'due.aboutMonths', 'due.aboutHalf'] as const)
      assert.equal(new Set([1, 2, 3, 4].map(n => t(key, { n }))).size, 4, `${lang} ${key}`);
    assert.equal(new Set(SEASONS.map(season => t('form.season', { season }))).size, 4, lang);
    for (const season of SEASONS) assert.match(t('due.season', { season, year: '2027' }), /2027/, lang);
  }
});
