// The categories on a list's home (src/ui/categories.ts), and the one a link seems to belong to (shared/dream.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CategoryView, Dream, ListView } from '../shared/api.ts';
import { baseOf, CATEGORIES, DRAWINGS, guessCategory, isCategory, type Category } from '../shared/dream.ts';
import { shownCategories, tilePhotos } from '../src/ui/categories.ts';

const dream = (category: Category, more: Partial<Dream> = {}): Dream =>
  ({ category, status: 'someday', photos: [], memoryPhotos: [], ...more }) as Dream;
const toSort = { own: { inbox: true } } as Partial<Dream>;
const app: CategoryView[] = CATEGORIES.map(id => ({ id, name: null, drawing: null }));
const mine = (dreams: Dream[], hidden: Category[] = [], categories = app): ListView => ({
  name: 'A',
  dreams,
  categories,
  own: { shares: [], hidden, link: null, follow: false, oddsTheme: 'plain', garden: null },
});
const ids = (l: ListView, hide: boolean): string[] => shownCategories(l, hide).shown.map(c => c.id);

test('my empty categories: shown, or hidden when asked', () => {
  const l = mine([dream('travel'), dream('object', { status: 'done' }), dream('food', toSort)]);
  assert.deepEqual(ids(l, false), [...CATEGORIES]);
  assert.deepEqual(ids(l, true), ['travel', 'object'], 'one with only dreams come true is not empty, one with only finds to sort is');
  for (const hide of [true, false]) assert.equal(shownCategories(l, hide).empty, CATEGORIES.length - 2);
  assert.deepEqual(ids(mine([...l.dreams, dream('food')]), true), ['travel', 'object', 'food'], 'a dream brings its category back');
});
test('those hidden in the settings stay so either way, and are not counted', () => {
  const l = mine([dream('travel')], ['career', 'dare']);
  assert.ok(!ids(l, false).includes('career') && !ids(l, true).includes('career'));
  assert.equal(shownCategories(l, false).empty, CATEGORIES.length - 3);
});
test('a list without a dream shows them all, with nothing to hide', () => {
  for (const l of [mine([]), mine([dream('food', toSort)])]) {
    assert.deepEqual(ids(l, true), [...CATEGORIES]);
    assert.equal(shownCategories(l, true).empty, 0);
  }
});
test('someone else never sees an empty category, nor that there is one', () => {
  for (const hide of [true, false]) {
    assert.deepEqual(shownCategories({ name: 'A', dreams: [dream('joy')], categories: app }, hide), {
      shown: [{ id: 'joy', of: [dream('joy')] }],
      empty: 0,
    });
    assert.deepEqual(shownCategories({ name: 'A', dreams: [], categories: app }, hide), { shown: [], empty: 0 });
  }
});

test('love and weddings are guessed from a link', () => {
  for (const t of ['Organiser son mariage', 'Se marier en automne', 'Robes de mariée', 'Our wedding day', "Lettres d'amour", 'Noces d’or'])
    assert.equal(guessCategory(t), 'family', t);
  for (const t of ['Voyage de noces aux Maldives', 'Sainte-Marie', 'Lovely Lisbon']) assert.equal(guessCategory(t), 'travel', t);
  assert.equal(guessCategory('Bottes de mariage'), 'object', 'what is said before still wins');
});

test('a category of mine: in my order, and never without a place for its dreams', () => {
  const boat: CategoryView = { id: 'boat', name: 'Voile', drawing: 'fjord' },
    d = dream('travel', { custom: { id: 'boat', drawing: 'fjord' } });
  assert.deepEqual(ids(mine([d], [], [boat, ...app]), true), ['boat']);
  assert.equal(ids(mine([d], [], [boat, ...app]), false)[0], 'boat');
  assert.equal(shownCategories(mine([dream('joy')], [], [boat, ...app]), false).empty, CATEGORIES.length, 'an empty one of mine counts');
  assert.deepEqual(ids(mine([d]), true), ['travel'], 'gone, the dream shows in the one of the app it keeps');
  for (const k of DRAWINGS) assert.ok(isCategory(baseOf(k)), k);
});

test('a tile shows every photo of its dreams, those of a memory too, the main ones first and well mixed', () => {
  const photos = (p: string, n: number) =>
      Array.from({ length: n }, (_, i) => ({ id: p + i, url: p + i, author: null, license: null, source: null })),
    times = (l: ReturnType<typeof photos>) => l.map((p, i) => ({ id: 't' + i, on: '2024', thanks: null, memory: null, photos: [p] })),
    many = dream('joy', { photos: photos('a', 12) }),
    done = dream('joy', { status: 'done', photos: photos('b', 2), times: times(photos('m', 2)) }),
    one = dream('joy', { photos: photos('c', 1) }),
    undone = dream('joy', { times: times(photos('n', 1)) });
  const l = tilePhotos([dream('joy'), many, done, one, undone]);
  assert.deepEqual(l.slice(0, 3), ['a0', 'm0', 'c0'], 'the main one of each');
  assert.deepEqual([l.length, new Set(l).size], [17, 17], 'all of them, once');
  assert.ok(!l.includes('n0'), 'a memory only once it is one');
  const round = [...l, ...l].map(x => x[0]).join('');
  assert.ok(!/[a]{5}/.test(round) && !/([mbc])\1/.test(round), round);
  assert.deepEqual(tilePhotos([dream('joy'), dream('travel')]), [], 'none: the drawing stands for it');
});
