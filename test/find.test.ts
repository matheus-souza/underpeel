import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatFound } from '../src/commands/find.ts';
import { formatRendered } from '../src/commands/render.ts';

const footer = { id: '175:4454', type: 'INSTANCE', name: 'Footer', path: ['Examples', 'Home Page'] };

test('one line per result with id, type, name and path from the page', () => {
  const text = formatFound('Footer', { results: [footer, { ...footer, id: '1:2' }], more: false, excluded: 0, complete: true }, 10);
  assert.equal(text, [
    '175:4454 INSTANCE Footer (Examples > Home Page)',
    '1:2 INSTANCE Footer (Examples > Home Page)',
  ].join('\n'));
});

test('line breaks in layer names do not break the line', () => {
  const text = formatFound('a', { results: [{ id: '1:2', type: 'TEXT', name: 'a\nb\u2028c', path: ['P\r\nQ', ''] }], more: false, excluded: 0, complete: true }, 10);
  assert.equal(text, '1:2 TEXT a b c (P Q > "")');
});

test('a page has no path', () => {
  assert.equal(formatFound('a', { results: [{ id: '0:1', type: 'CANVAS', name: 'a', path: [] }], more: false, excluded: 0, complete: true }, 10), '0:1 CANVAS a');
});

test('the last line says how to see more results', () => {
  const last = (limit: number) => formatFound('a', { results: [footer], more: true, excluded: 0, complete: true }, limit).split('\n').at(-1);
  assert.equal(last(10), 'more results: use --limit 40');
  assert.equal(last(100), 'more results: use --limit 200');
  assert.equal(last(200), 'more results: use a longer query');
});

test('no result is said', () => {
  assert.equal(formatFound('zzz', { results: [], more: false, excluded: 0, complete: true }, 10), 'no results for "zzz"');
});

test('says when matches were left out', () => {
  assert.equal(formatFound('Hint', { results: [], more: false, excluded: 18, complete: true }, 10), 'no results for "Hint" (18 in hidden layers or internal pages)');
});

const stopped = { results: [], more: false, excluded: 0, complete: false, deadline: 15 };

test('a search that stopped at the deadline with no result is an error', () => {
  assert.throws(() => formatFound('a', stopped, 10), { message: 'the search stopped after 15 s: run it again' });
  assert.throws(() => formatFound('a', { ...stopped, excluded: 3 }, 10), /run it again/);
});

test('a search that stopped at the deadline warns in the first line', () => {
  assert.equal(formatFound('a', { ...stopped, results: [footer] }, 10), [
    'warning: the search stopped after 15 s and results can be missing: run it again',
    '175:4454 INSTANCE Footer (Examples > Home Page)',
  ].join('\n'));
});

test('a search that stopped for another reason never says that there is no result', () => {
  const other = { results: [], more: false, excluded: 0, complete: false };
  assert.throws(() => formatFound('a', other, 10), { message: 'the search is incomplete and found nothing: use a longer query' });
  assert.match(formatFound('a', { ...other, results: [footer] }, 10), /^warning: the search is incomplete: use a longer query\n/);
});

test('the image shows path, size and every engine warning', () => {
  const image = { path: '/tmp/a.png', width: 1200, height: 468, warnings: ['shadow is\n\u001bapproximated', 'no font'] };
  assert.equal(formatRendered(image), '/tmp/a.png 1200x468\nwarning: shadow is approximated\nwarning: no font');
  assert.equal(formatRendered({ ...image, warnings: [] }), '/tmp/a.png 1200x468');
});

test('a search by groups of pages says every reason why it is not complete, and an upper number of hidden matches', () => {
  assert.match(formatFound('a', { ...stopped, results: [footer], skipped: ['0:3'] }, 10),
    /^warning: 1 page is too large for the engine and not searched: 0:3; the search stopped after 15 s/);
  assert.equal(formatFound('Hint', { results: [], more: false, excluded: 4, excludedAtMost: true, complete: true }, 10),
    'no results for "Hint" (up to 4 in hidden layers or internal pages)');
});
