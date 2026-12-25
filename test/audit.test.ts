import assert from 'node:assert/strict';
import { test } from 'node:test';
import { audit, formatAudit, formatValues, MAX_VALUES, survey } from '../src/audit.ts';
import type { EdgeSpacing, Inset, PairSpacing } from '../src/measure.ts';

const NONE: Inset = { total: 0, padding: 0 };
const ROOT = { id: '1:1', name: 'Screen' };
const pair = (visual: number, extra: Partial<PairSpacing> = {}): PairSpacing => ({
  kind: 'pair', container: { id: '1:2', name: 'List' }, axis: 'y', from: { id: '1:3', name: 'Title' },
  to: { id: '1:4', name: 'Item' }, visual, gap: visual, fromInset: NONE, toInset: NONE, gapSource: 'declared', ...extra,
});
const edge = (visual: number, extra: Partial<EdgeSpacing> = {}): EdgeSpacing => ({
  kind: 'edge', container: ROOT, side: 'top', to: { id: '1:2', name: 'List' }, visual, outer: visual, outerPadding: visual, toInset: NONE, ...extra,
});
const SCALE = [0, 8, 16, 24];
const nearest = (visual: number, scale = SCALE) => audit([pair(visual)], scale).deviations.map(d => d.nearest);

test('returns the nearest accepted value for a value off the scale', () => {
  assert.deepEqual(nearest(10), [[8]]);
  assert.deepEqual(nearest(40), [[24]]);
  assert.deepEqual(nearest(15, [24, 0, 16]), [[16]]);
});

test('on a tie, returns both values', () => {
  assert.deepEqual(nearest(12), [[8, 16]]);
  assert.deepEqual(nearest(12, [16, 8, 8]), [[8, 16]]);
});

test('accepts a difference of 0.5 px', () => {
  assert.deepEqual(nearest(8.5), []);
  assert.deepEqual(nearest(7.5), []);
  assert.deepEqual(nearest(8.51), [[8]]);
});

test('compares the visual spacing, not the gap', () => {
  const padded = pair(28, { gap: 16, fromInset: { total: 12, padding: 12 } });
  assert.equal(audit([padded], SCALE).deviations.length, 1);
});

test('skips spacing with a free part', () => {
  const free = { total: 40, padding: 10 };
  const result = audit([pair(56, { fromInset: free }), pair(56, { toInset: free }), edge(44, { toInset: free })], SCALE);
  assert.deepEqual(result, { deviations: [], skipped: 3, checked: 0 });
});

test('skips a negative gap', () => {
  assert.deepEqual(audit([pair(-5), edge(-4, { outerPadding: 0 })], SCALE), { deviations: [], skipped: 2, checked: 0 });
});

test('prints equal deviations once, with a count', () => {
  const out = formatAudit(ROOT, audit([pair(12), pair(12, { container: { id: '9:9', name: 'List' } }), edge(10), pair(8)], SCALE));
  assert.equal(out, [
    'Screen [1:1]: 3 of 4 spacings off scale',
    'List [1:2] y Title → Item: 12, scale 8 or 16 ×2',
    'Screen [1:1] top → List: 10, scale 8',
  ].join('\n'));
});

test('without a deviation the output is one line', () => {
  assert.equal(formatAudit(ROOT, audit([pair(8), pair(-2)], SCALE)), 'Screen [1:1]: 0 of 1 spacings off scale, 1 skipped (size, alignment or position sets them)');
});

test('a fractional scale has no float noise and is printed as written', () => {
  assert.deepEqual(nearest(4.4, [3.9]), []);
  const result = audit([pair(10)], [0, 4.25]);
  assert.match(formatAudit(ROOT, result), /10, scale 4\.25$/);
});

test('skips what size or alignment sets', () => {
  const spacings = [pair(143.7, { gapSource: 'auto' }), pair(13, { gapSource: 'derived' }), edge(40, { outerPadding: 16 })];
  assert.deepEqual(audit(spacings, SCALE), { deviations: [], skipped: 3, checked: 0 });
});

test('line breaks in layer names do not break the line', () => {
  const broken = pair(12, { container: { id: '1:2', name: 'Li\nst' }, from: { id: '1:3', name: 'Ti\u2028tle' }, to: { id: '1:4', name: '' } });
  const out = formatAudit({ id: '1:1', name: 'Scr\r\neen' }, audit([broken, edge(10, { to: { id: '1:2', name: 'a\nb' } })], SCALE));
  assert.deepEqual(out.split('\n'), [
    'Scr een [1:1]: 2 of 2 spacings off scale',
    'Li st [1:2] y Ti tle → "": 12, scale 8 or 16',
    'Screen [1:1] top → a b: 10, scale 8',
  ]);
});

const lines = (spacings: Parameters<typeof survey>[0], variables: number[] = [], all = false) =>
  formatValues(ROOT, survey(spacings), variables, all).split('\n');
const padded = (from: number, gap: number, to = 0) =>
  pair(from + gap + to, { gap, fromInset: { total: from, padding: from }, toInset: { total: to, padding: to } });
const HEAD = 'Screen [1:1]: no scale,';
const AT = 'List [1:2] y Title → Item';

test('lists each value with its count and an example, the most frequent first and then the smallest', () => {
  assert.deepEqual(lines([pair(24), pair(8), edge(16), pair(8)]), [
    `${HEAD} 3 values in 4 declared spacings`,
    `8 ×2: ${AT}`,
    '16 ×1: Screen [1:1] top → List',
    `24 ×1: ${AT}`,
  ]);
});

test('a value is grouped as it is printed, with one decimal', () => {
  assert.deepEqual(lines([pair(16), pair(16.04), pair(15.8)]).slice(1), [`16 ×2: ${AT}`, `15.8 ×1: ${AT}`]);
});

test('a value that is always the same sum shows its parts', () => {
  const inside = edge(20, { outer: 16, outerPadding: 16, toInset: { total: 4, padding: 4 } });
  assert.deepEqual(lines([padded(16, 12), padded(16, 12), inside]).slice(1), [
    `28 = 16 + 12 ×2: ${AT}`,
    '20 = 16 + 4 ×1: Screen [1:1] top → List',
  ]);
});

test('a value declared alone and as a sum counts each sum, and the example is one declared alone', () => {
  const sum = { ...padded(8, 8), container: { id: '9:9', name: 'Card' } };
  assert.deepEqual(lines([sum, pair(16), sum, padded(4, 8, 4)]).slice(1), [`16 ×4 (8 + 8 ×2, 4 + 8 + 4 ×1): ${AT}`]);
});

test('a value with different sums and none alone shows them all, and the example has the most frequent', () => {
  const rare = { ...padded(12, 16), container: { id: '9:9', name: 'Card' } };
  assert.deepEqual(lines([rare, padded(16, 12), padded(16, 12)]).slice(1), [`28 ×3 (16 + 12 ×2, 12 + 16 ×1): ${AT}`]);
});

test('spacing that the design does not declare is not listed, and no value is a deviation', () => {
  const out = lines([pair(8), pair(143.7, { gapSource: 'auto' }), edge(12, { position: 12, outerPadding: 0 })]);
  assert.deepEqual(out, [`${HEAD} 1 values in 1 declared spacings, 2 skipped (size, alignment or position sets them)`, `8 ×1: ${AT}`]);
  assert.doesNotMatch(out.join('\n'), /off scale|deviation/);
});

test('the gap variables of the design are one line after the summary', () => {
  assert.equal(lines([pair(8)], [0, 4, 8.5])[1], 'gap variables in this file: 0, 4, 8.5');
});

test('past the limit, says how many rarer values are left out and how to see them', () => {
  const many = Array.from({ length: MAX_VALUES + 3 }, (_, i) => pair(i + 1));
  const out = lines(many);
  assert.equal(out.length, MAX_VALUES + 2);
  assert.equal(out.at(-1), '3 rarer values left out (--all lists them)');
  assert.equal(lines(many, [], true).length, MAX_VALUES + 4);
  assert.equal(lines(many.slice(0, MAX_VALUES)).length, MAX_VALUES + 1);
});

test('free space inside the tolerance does not change the value and does not make a sum', () => {
  const stroke = edge(24.5, { outer: 0, outerPadding: 0, toInset: { total: 24.5, padding: 24 } });
  const short = pair(7.5, { gap: 8, fromInset: { total: -0.5, padding: 0 } });
  const extra = pair(10.5, { gap: 10, fromInset: { total: 0.5, padding: 0 } });
  const outer = edge(16.4, { outer: 16.4, outerPadding: 16 });
  assert.deepEqual(lines([stroke, short, extra, outer]).slice(1), [
    `8 ×1: ${AT}`,
    `10 ×1: ${AT}`,
    '16 ×1: Screen [1:1] top → List',
    '24 ×1: Screen [1:1] top → List',
  ]);
});
