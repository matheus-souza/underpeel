import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatText } from '../src/format.ts';
import { isComposed, measure, type EdgeSpacing, type PairSpacing } from '../src/measure.ts';
import type { DesignNode } from '../src/node.ts';

const FILL = [{ opacity: 1 }];
let next = 0;
function node(name: string, [x, y, width, height]: [number, number, number, number], extra: Partial<DesignNode> = {}): DesignNode {
  return { id: `1:${++next}`, name, type: 'FRAME', absoluteBoundingBox: { x, y, width, height }, ...extra };
}
const text = (name: string, box: [number, number, number, number], extra: Partial<DesignNode> = {}) => node(name, box, { type: 'TEXT', ...extra });
const pairs = (root: DesignNode) => measure(root).filter((s): s is PairSpacing => s.kind === 'pair');
const edge = (root: DesignNode, side: string) => measure(root).find((s): s is EdgeSpacing => s.kind === 'edge' && s.side === side);

test('4 of container padding plus 4 inside the component is 8', () => {
  const component = node('Component', [0, 4, 100, 28], { layoutMode: 'VERTICAL', paddingTop: 4, paddingBottom: 4, children: [text('Label', [0, 8, 100, 20])] });
  const root = node('Screen', [0, 0, 100, 36], { layoutMode: 'VERTICAL', paddingTop: 4, paddingBottom: 4, fills: FILL, children: [component] });
  const top = edge(root, 'top');
  assert.equal(top?.visual, 8);
  assert.equal(top?.outer, 4);
  assert.deepEqual(top?.toInset, { total: 4, padding: 4 });
});

test('adds the padding of both siblings to the gap', () => {
  const root = node('List', [0, 0, 100, 100], { layoutMode: 'VERTICAL', itemSpacing: 12, children: [
    node('Title', [0, 0, 100, 38], { layoutMode: 'VERTICAL', paddingBottom: 16, children: [text('T', [0, 0, 100, 22])] }),
    node('Item', [0, 50, 100, 26], { layoutMode: 'VERTICAL', paddingTop: 4, children: [text('I', [0, 54, 100, 22])] }),
  ] });
  const [pair] = pairs(root);
  assert.equal(pair?.visual, 32);
  assert.equal(pair?.gap, 12);
  assert.equal(pair?.fromInset.padding, 16);
  assert.equal(pair?.toInset.padding, 4);
});

test('a painted child ends the measurement at its own box', () => {
  const root = node('List', [0, 0, 100, 100], { layoutMode: 'VERTICAL', children: [
    node('Card', [0, 0, 100, 40], { layoutMode: 'VERTICAL', paddingBottom: 16, fills: FILL, children: [text('T', [0, 0, 100, 24])] }),
    text('I', [0, 48, 100, 20]),
  ] });
  assert.equal(pairs(root)[0]?.visual, 8);
  assert.equal(isComposed(pairs(root)[0]!), false);
});

test('separates free space from padding', () => {
  const root = node('Row', [0, 0, 300, 20], { layoutMode: 'HORIZONTAL', children: [
    node('Column', [0, 0, 100, 20], { layoutMode: 'HORIZONTAL', paddingRight: 10, children: [text('A', [0, 0, 60, 20])] }),
    text('B', [116, 0, 50, 20]),
  ] });
  const [pair] = pairs(root);
  assert.equal(pair?.visual, 56);
  assert.deepEqual(pair?.fromInset, { total: 40, padding: 10 });
});

test('ignores hidden and absolute children, and transparent fills', () => {
  const root = node('List', [0, 0, 100, 100], { layoutMode: 'VERTICAL', children: [
    text('A', [0, 0, 100, 20]),
    text('Hidden', [0, 22, 100, 4], { visible: false }),
    text('Badge', [90, 21, 10, 5], { layoutPositioning: 'ABSOLUTE' }),
    node('B', [0, 30, 100, 24], { layoutMode: 'VERTICAL', paddingTop: 4, fills: [{ opacity: 0 }], children: [text('b', [0, 34, 100, 20])] }),
  ] });
  assert.equal(pairs(root).length, 1);
  assert.equal(pairs(root)[0]?.visual, 14);
});

test('overlapping children give a negative gap', () => {
  const root = node('Avatars', [0, 0, 60, 20], { layoutMode: 'HORIZONTAL', children: [
    node('A', [0, 0, 20, 20], { fills: FILL }), node('B', [15, 0, 20, 20], { fills: FILL }),
  ] });
  assert.equal(pairs(root)[0]?.visual, -5);
});

test('prints equal containers once', () => {
  const list = (x: number) => node('List', [x, 0, 100, 100], { layoutMode: 'VERTICAL', children: [
    node('Title', [x, 0, 100, 30], { layoutMode: 'VERTICAL', paddingBottom: 10, children: [text('t', [x, 0, 100, 20])] }),
    text('Item', [x, 35, 100, 20]),
  ] });
  const root = node('Row', [0, 0, 220, 100], { layoutMode: 'HORIZONTAL', children: [list(0), list(120)] });
  const out = formatText(root, measure(root));
  assert.match(out, /List \[1:\d+\] ×2\n  y Title → Item: 15 = 10 padding in Title \+ 5 gap/);
});

test('a wrapped row pairs only the children on the same line', () => {
  const root = node('Tags', [0, 0, 100, 50], { layoutMode: 'HORIZONTAL', layoutWrap: 'WRAP', children: [
    text('A', [0, 0, 40, 20]), text('B', [48, 0, 40, 20]), text('C', [0, 28, 40, 20]),
  ] });
  assert.deepEqual(pairs(root).map(p => [p.from.name, p.to.name, p.visual]), [['A', 'B', 8]]);
});
