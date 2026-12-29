// The categories on a list's home (src/ui/categories.ts), and the one a link seems to belong to (shared/dream.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CategoryView, Dream, ListView } from '../shared/api.ts';
import { baseOf, CATEGORIES, DRAWINGS, guessCategory, isCategory, type Category } from '../shared/dream.ts';
import { shownCategories } from '../src/ui/categories.ts';

const dream = (category: Category, more: Partial<Dream> = {}): Dream => ({ category, status: 'someday', ...more }) as Dream;
const toSort = { own: { inbox: true } } as Partial<Dream>;
const app: CategoryView[] = CATEGORIES.map(id => ({ id, name: null, drawing: null }));
const mine = (dreams: Dream[], hidden: Category[] = [], categories = app): ListView => ({
  name: 'A',
  dreams,
  categories,
  own: { shares: [], hidden, link: null, garden: null },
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
