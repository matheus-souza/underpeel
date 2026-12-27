import assert from 'node:assert/strict';
import { test } from 'node:test';
import { match, type Layer } from '../src/match.ts';

const box = (y: number, height = 20, x = 0, width = 300) => ({ x, y, width, height });
const layer = (id: string, type: string, y: number, over: Partial<Layer> = {}): Layer => ({ id, type, box: box(y), children: [], ...over });
const frame = box(0, 600);
const run = (a: Layer[], b: Layer[]) => {
  const found = match(a, frame, b, frame);
  return { pairs: found.pairs.map(([x, y]) => `${x.id}=${y.id}`), removed: found.removed.map(l => l.id), added: found.added.map(l => l.id), moved: found.moved.map(l => l.id) };
};
const text = (id: string, y: number, content: string) => layer(id, 'TEXT', y, { text: content });

test('equal texts are one layer, also out of order, and one of them moved', () => {
  const found = run([text('a', 0, 'one'), text('b', 30, 'two'), text('c', 60, 'three')], [text('B', 0, 'two'), text('A', 30, 'one'), text('C', 60, 'three')]);
  assert.deepEqual([found.pairs, found.moved.length, found.removed, found.added], [['a=A', 'b=B', 'c=C'], 1, [], []]);
});

test('equal layers keep their order, and one of them leaves', () => {
  const items = (ids: string) => [...ids].map((id, i) => layer(id, 'INSTANCE', i * 30, { component: 'row' }));
  assert.deepEqual(run(items('abc'), items('AB')), { pairs: ['a=A', 'b=B'], removed: ['c'], added: [], moved: [] });
});

test('another text in the same place is the same layer', () => {
  assert.deepEqual(run([text('a', 0, 'Ana')], [text('A', 0, 'Bruno')]).pairs, ['a=A']);
});

test('another component is the same layer only in the same place with the same box', () => {
  const use = (id: string, y: number, component: string) => layer(id, 'INSTANCE', y, { component });
  assert.deepEqual(run([use('a', 0, 'Banner')], [use('A', 0, 'Alert')]).pairs, ['a=A']);
  assert.deepEqual(run([use('a', 0, 'Banner')], [use('A', 500, 'Alert')]), { pairs: [], removed: ['a'], added: ['A'], moved: [] });
});

test('a text, a box and a shape are never one layer', () => {
  assert.deepEqual(run([text('a', 0, 'x')], [layer('A', 'RECTANGLE', 0)]).pairs, []);
  assert.deepEqual(run([layer('a', 'VECTOR', 0)], [layer('A', 'FRAME', 0)]).pairs, []);
  // A detached copy of an instance is still a box.
  assert.deepEqual(run([layer('a', 'INSTANCE', 0, { component: 'x' })], [layer('A', 'FRAME', 0)]).pairs, ['a=A']);
});

test('the alignment leaves out what has no partner in the middle', () => {
  const shapes = (ids: [string, number][]) => ids.map(([id, y]) => layer(id, 'RECTANGLE', y));
  const found = run(shapes([['a', 0], ['b', 100]]), shapes([['A', 0], ['N', 40], ['B', 100]]));
  assert.deepEqual([found.pairs, found.added], [['a=A', 'b=B'], ['N']]);
});

test('layers without a size are compared by their type', () => {
  const flat = (id: string): Layer => ({ id, type: 'LINE', box: { x: 0, y: 0, width: 0, height: 0 }, children: [] });
  assert.deepEqual(match([flat('a')], flat('').box, [flat('A')], flat('').box).pairs.length, 1);
});
