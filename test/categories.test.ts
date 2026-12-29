// The categories on a list's home (src/ui/categories.ts), and the one a link seems to belong to (shared/dream.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Dream, ListView } from '../shared/api.ts';
import { CATEGORIES, guessCategory, type Category } from '../shared/dream.ts';
import { shownCategories } from '../src/ui/categories.ts';

const dream = (category: Category, more: Partial<Dream> = {}): Dream => ({ category, status: 'someday', ...more }) as Dream;
const toSort = { own: { inbox: true } } as Partial<Dream>;
const mine = (dreams: Dream[], hidden: Category[] = []): ListView => ({ name: 'A', dreams, own: { shares: [], hidden, link: null } });
const ids = (l: ListView, hide: boolean): Category[] => shownCategories(l, hide).shown.map(c => c.id);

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
    assert.deepEqual(shownCategories({ name: 'A', dreams: [dream('joy')] }, hide), {
      shown: [{ id: 'joy', of: [dream('joy')] }],
      empty: 0,
    });
    assert.deepEqual(shownCategories({ name: 'A', dreams: [] }, hide), { shown: [], empty: 0 });
  }
});

test('love and weddings are guessed from a link', () => {
  for (const t of ['Organiser son mariage', 'Se marier en automne', 'Robes de mariée', 'Our wedding day', "Lettres d'amour", 'Noces d’or'])
    assert.equal(guessCategory(t), 'family', t);
  for (const t of ['Voyage de noces aux Maldives', 'Sainte-Marie', 'Lovely Lisbon']) assert.equal(guessCategory(t), 'travel', t);
  assert.equal(guessCategory('Bottes de mariage'), 'object', 'what is said before still wins');
});
