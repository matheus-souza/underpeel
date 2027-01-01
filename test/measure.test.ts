import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatText } from '../src/format.ts';
import { isComposed, isDeclared, measure, type EdgeSpacing, type PairSpacing } from '../src/measure.ts';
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
  const root = node('List', [0, 0, 100, 100], { layoutMode: 'VERTICAL', itemSpacing: 8, children: [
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
  const list = (x: number) => node('List', [x, 0, 100, 100], { layoutMode: 'VERTICAL', itemSpacing: 5, children: [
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
  assert.deepEqual(pairs(root).filter(p => !p.lines).map(p => [p.from.name, p.to.name, p.visual]), [['A', 'B', 8]]);
});

const summary = (root: DesignNode) => pairs(root).map(p => [p.axis, p.from.name, p.to.name, p.visual, p.gapSource]);
const wrapped = (children: DesignNode[], extra: Partial<DesignNode> = {}) =>
  node('Tags', [0, 0, 100, 60], { layoutMode: 'HORIZONTAL', layoutWrap: 'WRAP', itemSpacing: 8, children, ...extra });
const linePairs = (root: DesignNode) => pairs(root).filter(p => p.lines);

test('a wrapped row measures the distance between lines with the insets of each line', () => {
  const root = wrapped([
    text('A', [0, 0, 40, 14]),
    node('B', [48, 0, 40, 24], { layoutMode: 'VERTICAL', paddingBottom: 4, children: [text('b', [48, 0, 40, 20])] }),
    node('C', [0, 32, 40, 24], { layoutMode: 'VERTICAL', paddingTop: 6, children: [text('c', [0, 38, 40, 18])] }),
  ]);
  const [between, ...others] = linePairs(root);
  assert.equal(others.length, 0);
  assert.deepEqual([between?.axis, between?.from.name, between?.to.name], ['y', 'B', 'C']);
  assert.equal(between?.gap, 8);
  assert.deepEqual(between?.fromInset, { total: 4, padding: 4 });
  assert.deepEqual(between?.toInset, { total: 6, padding: 6 });
  assert.equal(between?.visual, 18);
});

test('the offset of a short child inside its line is free space', () => {
  const root = wrapped([text('A', [0, 2, 40, 16]), text('C', [0, 28, 40, 20])]);
  const tall = wrapped([text('A', [0, 2, 40, 16]), text('Tall', [48, 0, 40, 20]), text('C', [0, 28, 40, 20])]);
  assert.equal(linePairs(root)[0]?.visual, 10);
  assert.equal(linePairs(tall)[0]?.from.name, 'Tall');
  assert.equal(linePairs(tall)[0]?.visual, 8);
});

test('wrapped lines do not depend on the stored order of the children', () => {
  const root = wrapped([text('C', [0, 28, 40, 20]), text('B', [48, 0, 40, 20]), text('A', [0, 0, 40, 20])]);
  assert.deepEqual(summary(root), [['x', 'A', 'B', 8, 'declared'], ['y', 'A', 'C', 8, 'declared']]);
});

test('a container without auto layout measures neighbors on the axis where they do not overlap', () => {
  const root = node('Free', [0, 0, 100, 100], { children: [
    text('B', [52, 0, 40, 20]), text('A', [0, 0, 40, 20]), text('C', [0, 30, 40, 20]),
  ] });
  assert.deepEqual(summary(root), [['x', 'A', 'B', 12, 'derived'], ['y', 'A', 'C', 10, 'derived']]);
});

test('a derived gap adds the insets of both neighbors', () => {
  const root = node('Free', [0, 0, 100, 100], { type: 'GROUP', children: [
    node('Title', [0, 0, 100, 30], { layoutMode: 'VERTICAL', paddingBottom: 10, children: [text('t', [0, 0, 100, 20])] }),
    text('Item', [0, 35, 100, 20]),
  ] });
  const [pair] = pairs(root);
  assert.deepEqual([pair?.visual, pair?.gap, pair?.fromInset.padding], [15, 5, 10]);
});

test('only neighbors that overlap on the other axis make a pair', () => {
  const root = node('Free', [0, 0, 100, 100], { children: [
    text('A', [0, 0, 20, 20]), text('Diagonal', [30, 30, 20, 20]),
    node('Back', [60, 60, 30, 30], { fills: FILL }), text('On top', [65, 65, 10, 10]),
  ] });
  assert.equal(pairs(root).length, 0);
});

test('a third sibling between two nodes ends the pair, a background behind them does not', () => {
  const row = [text('A', [0, 0, 20, 20]), text('B', [30, 0, 20, 20]), text('C', [60, 0, 20, 20])];
  const expected = [['x', 'A', 'B', 10, 'derived'], ['x', 'B', 'C', 10, 'derived']];
  assert.deepEqual(summary(node('Free', [0, 0, 80, 20], { children: row })), expected);
  const back = node('Back', [0, 0, 80, 20], { type: 'RECTANGLE' });
  assert.deepEqual(summary(node('Free', [0, 0, 80, 20], { children: [back, ...row] })), expected);
});

test('the shapes of a drawing are not measured', () => {
  const shape = (name: string, x: number, type: string) => node(name, [x, 0, 10, 10], { type });
  const icon = node('Icon', [0, 0, 40, 10], { children: [
    shape('Vector', 0, 'VECTOR'), node('Parts', [15, 0, 25, 10], { type: 'GROUP', children: [
      shape('Dot', 15, 'ELLIPSE'), shape('Bar', 30, 'RECTANGLE'),
    ] }),
  ] });
  assert.equal(pairs(icon).length, 0);
  const tiles = node('Grid', [0, 0, 30, 10], { children: [shape('One', 0, 'RECTANGLE'), shape('Two', 20, 'RECTANGLE')] });
  assert.equal(pairs(tiles).length, 1);
});

test('boards of the editor and the operands of a shape are not containers', () => {
  const children = () => [text('A', [0, 0, 20, 20]), text('B', [30, 0, 20, 20])];
  for (const type of ['SECTION', 'CANVAS', 'COMPONENT_SET', 'BOOLEAN_OPERATION']) {
    assert.equal(pairs(node('Board', [0, 0, 50, 20], { type, children: children() })).length, 0, type);
  }
});

test('space between gives an auto gap', () => {
  const root = node('Bar', [0, 0, 100, 20], { layoutMode: 'HORIZONTAL', primaryAxisAlignItems: 'SPACE_BETWEEN', children: [
    text('A', [0, 0, 20, 20]), text('B', [80, 0, 20, 20]),
  ] });
  assert.deepEqual(summary(root), [['x', 'A', 'B', 60, 'auto']]);
});

test('the distance between lines is auto only when the lines are spread', () => {
  const children = () => [text('A', [0, 0, 40, 20]), text('C', [0, 28, 40, 20])];
  assert.equal(linePairs(wrapped(children(), { primaryAxisAlignItems: 'SPACE_BETWEEN' }))[0]?.gapSource, 'declared');
  assert.equal(linePairs(wrapped(children(), { counterAxisAlignContent: 'SPACE_BETWEEN' }))[0]?.gapSource, 'auto');
});

test('the output marks auto and derived gaps and lines, and lists them without --all', () => {
  const free = node('Free', [0, 0, 50, 20], { children: [text('A', [0, 0, 20, 20]), text('B', [30, 0, 20, 20])] });
  assert.match(formatText(free, measure(free)), /0 of 1 spacings .*\n.*\n  x A → B: 10 = 10 derived gap/);
  const bar = node('Bar', [0, 0, 100, 20], { layoutMode: 'HORIZONTAL', primaryAxisAlignItems: 'SPACE_BETWEEN', children: [
    text('A', [0, 0, 20, 20]), text('B', [80, 0, 20, 20]),
  ] });
  assert.match(formatText(bar, measure(bar)), /x A → B: 60 = 60 auto gap/);
  const tags = wrapped([
    text('A', [0, 0, 40, 20]),
    node('C', [0, 28, 40, 24], { layoutMode: 'VERTICAL', paddingTop: 4, children: [text('c', [0, 32, 40, 20])] }),
  ]);
  assert.match(formatText(tags, measure(tags)), /y lines A → C: 12 = 8 gap \+ 4 padding in C/);
});

test('content that overflows its parent gives a negative inset', () => {
  const root = node('List', [0, 0, 100, 50], { layoutMode: 'VERTICAL', itemSpacing: 10, children: [
    node('Box', [0, 0, 100, 20], { layoutMode: 'VERTICAL', paddingBottom: 8, children: [text('t', [0, 0, 100, 26])] }),
    text('Item', [0, 30, 100, 20]),
  ] });
  const [pair] = pairs(root);
  assert.deepEqual(pair?.fromInset, { total: -6, padding: 0, squeezed: true });
  assert.equal(pair?.visual, 4);
  assert.match(formatText(root, measure(root)), /y Box → Item: 4 = -6 free in Box \+ 10 gap/);
});

test('a gap is declared only when the boxes are apart by the declared spacing', () => {
  const list = (itemSpacing?: number) => node('List', [0, 0, 100, 60], { layoutMode: 'VERTICAL', ...(itemSpacing === undefined ? {} : { itemSpacing }), children: [
    text('A', [0, 0, 100, 20]), text('B', [0, 32, 100, 20]),
  ] });
  assert.equal(pairs(list(12))[0]?.gapSource, 'declared');
  assert.equal(pairs(list(12.4))[0]?.gapSource, 'declared');
  assert.equal(pairs(list(16))[0]?.gapSource, 'auto');
  // The engine leaves the field out when the spacing is zero.
  assert.equal(pairs(list())[0]?.gapSource, 'auto');
});

test('lines are declared by the counter axis spacing, or by the item spacing when it is absent', () => {
  const children = () => [text('A', [0, 0, 40, 20]), text('C', [0, 44, 40, 20])];
  assert.equal(linePairs(wrapped(children(), { counterAxisSpacing: 24 }))[0]?.gapSource, 'declared');
  assert.equal(linePairs(wrapped(children(), { itemSpacing: 24 }))[0]?.gapSource, 'declared');
  assert.equal(linePairs(wrapped(children(), { itemSpacing: 24, counterAxisSpacing: 8 }))[0]?.gapSource, 'auto');
});

test('an edge separates the declared padding from the free space', () => {
  const centered = node('Cell', [0, 0, 100, 100], { layoutMode: 'VERTICAL', paddingTop: 16, children: [text('T', [0, 40, 100, 20])] });
  assert.equal(edge(centered, 'top')?.outer, 40);
  assert.equal(edge(centered, 'top')?.outerPadding, 16);
  assert.equal(edge(centered, 'bottom')?.outerPadding, 0);
  assert.match(formatText(centered, measure(centered), true), /top → T: 40 = 16 padding \+ 24 free → apply 16\n/);
  assert.match(formatText(centered, measure(centered), true), /bottom → T: 40 = 40 free → apply 0\n/);
  assert.match(formatText(centered, measure(centered), true), /left → T: 0 = 0$/);
});

test('content that overflows the padding shows negative free space and is not declared', () => {
  const overflow = node('Box', [0, 0, 100, 20], { layoutMode: 'VERTICAL', paddingTop: 16, paddingBottom: 8, children: [text('T', [0, 4, 100, 30])] });
  // The text is 4 from the top and leaves the box at the bottom.
  assert.equal(edge(overflow, 'top')?.outerPadding, 4);
  assert.equal(edge(overflow, 'bottom')?.outerPadding, 0);
  assert.equal(isDeclared(edge(overflow, 'top')!), false);
  assert.match(formatText(overflow, measure(overflow), true), /top → T: 4 = 4 padding\n/);
  const floating = node('Box', [0, 0, 100, 40], { layoutMode: 'VERTICAL', paddingTop: 8, children: [
    text('Badge', [0, 8, 10, 10], { layoutPositioning: 'ABSOLUTE' }),
  ] });
  assert.equal(edge(floating, 'top')?.outerPadding, 0);
});

test('free space inside a child stays free when the outer space already uses the padding', () => {
  const root = node('Screen', [0, 0, 100, 40], { layoutMode: 'VERTICAL', paddingTop: 16, children: [
    node('Wrapper', [0, 16, 100, 40], { children: [text('T', [0, 26, 100, 20])] }),
  ] });
  assert.deepEqual(edge(root, 'top')?.toInset, { total: 10, padding: 0 });
  assert.equal(edge(root, 'top')?.outerPadding, 16);
});

test('only declared padding and gap make a spacing declared', () => {
  const base: PairSpacing = {
    kind: 'pair', container: { id: '1', name: 'c' }, axis: 'y', from: { id: '2', name: 'a' }, to: { id: '3', name: 'b' },
    visual: 16, gap: 8, fromInset: { total: 4, padding: 4 }, toInset: { total: 4, padding: 4 }, gapSource: 'declared',
  };
  const side: EdgeSpacing = {
    kind: 'edge', container: { id: '1', name: 'c' }, side: 'top', to: { id: '2', name: 'a' },
    visual: 20, outer: 16, outerPadding: 16, toInset: { total: 4, padding: 4 },
  };
  assert.equal(isDeclared(base), true);
  assert.equal(isDeclared(side), true);
  const free = { total: 6, padding: 4 };
  assert.equal(isDeclared({ ...base, fromInset: free }), false, 'free space in from');
  assert.equal(isDeclared({ ...base, toInset: free }), false, 'free space in to');
  assert.equal(isDeclared({ ...base, gapSource: 'auto' }), false, 'auto gap');
  assert.equal(isDeclared({ ...base, gapSource: 'derived' }), false, 'derived gap');
  assert.equal(isDeclared({ ...base, gap: -8 }), false, 'negative gap');
  assert.equal(isDeclared({ ...base, fromInset: { total: -4, padding: 0 } }), false, 'negative inset');
  assert.equal(isDeclared({ ...side, toInset: free }), false, 'free space in the child');
  assert.equal(isDeclared({ ...side, outer: 40 }), false, 'free outer space');
  assert.equal(isDeclared({ ...side, visual: 0, outer: -4, outerPadding: 0 }), false, 'negative edge');
});

test('a crowded container without auto layout gets one summary line per axis', () => {
  const row = (count: number) => node('Row', [0, 0, 1000, 20], {
    children: Array.from({ length: count }, (_, i) => text(`T${i}`, [i * 30 + (i > 9 ? 2 : 0), 0, 20, 20])),
  });
  const few = row(9), many = row(12);
  assert.equal(formatText(few, measure(few)).split('\n').length, 10);
  assert.match(formatText(many, measure(many)), /\n  x 11 derived gaps: 10 ×10, 12 \(--all lists them\)$/);
  assert.equal(formatText(many, measure(many), true).split('\n').length, 13);
});

test('a grandchild that overflows does not hide the declared padding', () => {
  const root = node('List', [0, 0, 100, 100], { layoutMode: 'VERTICAL', itemSpacing: 8, children: [
    node('Box', [0, 0, 100, 36], { layoutMode: 'VERTICAL', paddingBottom: 16, children: [
      node('Row', [0, 0, 100, 20], { children: [text('Tall', [0, 0, 100, 26])] }),
    ] }),
    text('Next', [0, 44, 100, 20]),
  ] });
  const [pair] = pairs(root);
  assert.equal(pair?.visual, 18);
  assert.deepEqual(pair?.fromInset, { total: 10, padding: 16 });
  assert.equal(isDeclared(pair!), false);
});

test('a line with no thickness inside a sibling is not a neighbor of it', () => {
  const root = node('Free', [0, 0, 100, 100], { children: [
    node('Card', [0, 0, 100, 100], { fills: FILL }), node('Divider', [0, 50, 100, 0], { type: 'LINE' }),
  ] });
  assert.deepEqual(pairs(root), []);
});

test('icons in a frame are measured, but the shapes of one icon are not', () => {
  const icon = (x: number) => node('Icon', [x, 0, 24, 24], { type: 'INSTANCE', children: [
    node('a', [x, 0, 10, 24], { type: 'VECTOR' }), node('b', [x + 14, 0, 10, 24], { type: 'VECTOR' }),
  ] });
  const root = node('Icons', [0, 0, 104, 24], { children: [icon(0), icon(40), icon(80)] });
  assert.deepEqual(pairs(root).map(p => p.visual), [16, 16]);
});

test('a sibling that covers only one of the two is in between', () => {
  const root = node('Free', [0, 0, 100, 100], { children: [
    text('A', [0, 0, 100, 20]), node('Card', [0, 30, 100, 60], { fills: FILL }), text('Label', [10, 46, 80, 20]),
  ] });
  assert.deepEqual(pairs(root).map(p => [p.from.name, p.to.name, p.visual]), [['A', 'Card', 10]]);
});

test('children of a rotated group, laid out along the other axis, are not paired', () => {
  const root = node('Rotated', [0, 0, 500, 100], { layoutMode: 'VERTICAL', children: [
    text('A', [0, 0, 100, 100]), text('B', [120, 0, 100, 100]),
  ] });
  assert.deepEqual(pairs(root), []);
});

test('a shape that paints nothing gives an icon its box, and is not what a person sees', () => {
  const blank = { type: 'RECTANGLE', fills: [], strokes: [] };
  const glyph = () => node('Glyph', [11, 12, 14, 12], { type: 'VECTOR', fills: FILL, strokes: [] });
  const row = (bounds: Partial<DesignNode>) => pairs(node('Row', [0, 0, 84, 36], { layoutMode: 'HORIZONTAL', itemSpacing: 8, children: [
    node('Icon', [10, 10, 16, 16], { type: 'GROUP', children: [node('Bounds', [10, 10, 16, 16], bounds), glyph()] }), text('Label', [34, 10, 40, 16]),
  ] }))[0];
  for (const bounds of [blank, { ...blank, type: 'VECTOR' }, { ...blank, fills: [{ opacity: 0 }] }, { ...blank, fills: [{ visible: false }] }]) {
    const pair = row(bounds);
    assert.equal(pair?.visual, 9);
    assert.equal(pair?.gap, 8);
    assert.deepEqual(pair?.fromInset, { total: 1, padding: 0 });
  }
  // A stroke, an effect or a style whose values the file does not give can show.
  for (const extra of [{ strokes: FILL }, { effects: FILL }, { styles: { fill: '9:9' } }, { strokes: undefined }]) {
    assert.equal(row({ ...blank, ...extra })?.visual, 8, JSON.stringify(extra));
  }
});

test('the box of an icon counts on every side', () => {
  const bounds = { type: 'RECTANGLE', fills: [], strokes: [] };
  const icon = node('Icon', [10, 10, 16, 16], { type: 'GROUP', children: [
    node('Bounds', [10, 10, 16, 16], bounds), node('Glyph', [11, 12, 12, 11], { type: 'VECTOR', fills: FILL, strokes: [] })] });
  const button = node('Button', [0, 0, 36, 36], { layoutMode: 'HORIZONTAL', paddingTop: 10, paddingRight: 10, paddingBottom: 10, paddingLeft: 10, fills: FILL, children: [icon] });
  assert.deepEqual(['top', 'right', 'bottom', 'left'].map(side => edge(button, side)?.visual), [12, 13, 13, 11]);
  assert.deepEqual(['top', 'right', 'bottom', 'left'].map(side => edge(button, side)?.outerPadding), [10, 10, 10, 10]);
});

test('outside an icon, a shape that paints nothing keeps its place', () => {
  const blank = { type: 'RECTANGLE', fills: [], strokes: [] };
  // A spacer at the start and in the middle of an auto layout.
  const row = node('Row', [0, 0, 200, 16], { layoutMode: 'HORIZONTAL', paddingLeft: 16, itemSpacing: 8, fills: FILL, children: [
    node('Spacer', [16, 0, 20, 16], blank), text('A', [44, 0, 20, 16]), node('Other', [72, 0, 20, 16], blank), text('B', [100, 0, 20, 16]),
  ] });
  assert.equal(edge(row, 'left')?.to.name, 'Spacer');
  assert.deepEqual(pairs(row).map(p => [p.from.name, p.to.name, p.visual]), [['Spacer', 'A', 8], ['A', 'Other', 8], ['Other', 'B', 8]]);
  // An empty cell, as in a calendar, and an icon that shows nothing.
  const cell = (x: number, children: DesignNode[]) => node(`Cell ${x}`, [x, 0, 40, 40], { type: 'GROUP', children });
  const week = node('Week', [0, 0, 88, 40], { layoutMode: 'HORIZONTAL', itemSpacing: 8, children: [
    cell(0, [node('Empty', [0, 0, 40, 40], blank)]), cell(48, [node('None', [48, 0, 40, 40], { ...blank, type: 'VECTOR' })])] });
  assert.deepEqual(pairs(week).map(p => p.visual), [8]);
});

test('every way to give an icon a box of 16 has the same spaces', () => {
  const glyph = node('Glyph', [11, 12, 14, 12], { type: 'VECTOR', fills: FILL, strokes: [] });
  const bars = [12, 17, 22].map(y => node('Bar', [11, y, 14, 2], { type: 'RECTANGLE', fills: FILL, strokes: [] }));
  const empty = { fills: [], strokes: [] };
  const icons: [string, Partial<DesignNode>, number][] = [
    ['frame', { children: [glyph] }, 1],
    ['instance', { type: 'INSTANCE', component: 'Icon', children: [glyph] }, 1],
    ['hidden rectangle', { type: 'GROUP', children: [node('B', [10, 10, 16, 16], { type: 'RECTANGLE', visible: false, fills: FILL }), glyph] }, 1],
    ['empty rectangle', { type: 'GROUP', children: [node('B', [10, 10, 16, 16], { type: 'RECTANGLE', ...empty }), glyph] }, 1],
    ['rectangles only', { type: 'GROUP', children: [node('B', [10, 10, 16, 16], { type: 'RECTANGLE', ...empty }), ...bars] }, 1],
    ['a group in the group', { type: 'GROUP', children: [node('B', [10, 10, 16, 16], { type: 'RECTANGLE', ...empty }), node('G', [11, 12, 14, 12], { type: 'GROUP', children: [glyph] })] }, 1],
  ];
  for (const [name, icon, free] of icons) {
    const [pair] = pairs(node('Row', [0, 0, 84, 36], { layoutMode: 'HORIZONTAL', itemSpacing: 8, children: [node('Icon', [10, 10, 16, 16], icon), text('Label', [34, 10, 40, 16])] }));
    assert.deepEqual([pair?.visual, pair?.gap, pair?.fromInset.total, pair?.fromInset.padding], [8 + free, 8, free, 0], name);
  }
});

test('an icon with a box has its spaces beside anything, in any layout', () => {
  const glyph = (x: number, y: number) => node('Glyph', [x + 1, y + 2, 14, 12], { type: 'VECTOR', fills: FILL, strokes: [] });
  const icon = (x: number, y: number) => node('Icon', [x, y, 16, 16], { type: 'GROUP', children: [node('B', [x, y, 16, 16], { type: 'RECTANGLE', fills: [], strokes: [] }), glyph(x, y)] });
  // What is beside it, and how far its own paint starts from its box, across and down.
  const beside: [string, (x: number, y: number) => DesignNode, number, number][] = [
    ['text', (x, y) => text('T', [x, y, 40, 16]), 0, 0],
    ['button', (x, y) => node('Button', [x, y, 40, 16], { type: 'INSTANCE', fills: FILL, children: [text('T', [x + 4, y, 32, 16])] }), 0, 0],
    ['button without a fill', (x, y) => node('Button', [x, y, 48, 24], { type: 'INSTANCE', layoutMode: 'HORIZONTAL', paddingLeft: 4, paddingTop: 3, children: [text('T', [x + 4, y + 3, 40, 16])] }), 4, 3],
    ['picture', (x, y) => node('Picture', [x, y, 40, 16], { type: 'RECTANGLE', fills: [{ type: 'IMAGE', imageRef: 'a' }], strokes: [] }), 0, 0],
    ['avatar', (x, y) => node('Avatar', [x, y, 16, 16], { type: 'ELLIPSE', fills: FILL, strokes: [] }), 0, 0],
    ['another icon', icon, 1, 2],
    ['icon of a frame', (x, y) => node('Icon 2', [x, y, 16, 16], { children: [glyph(x, y)] }), 1, 2],
  ];
  for (const [name, make, across, down] of beside) {
    for (const layoutMode of ['HORIZONTAL', 'VERTICAL', 'NONE']) {
      const column = layoutMode === 'VERTICAL';
      const root = node('Root', [0, 0, 120, 80], { fills: FILL, layoutMode, itemSpacing: 8, children: [icon(10, 10), column ? make(10, 34) : make(34, 10)] });
      assert.deepEqual(pairs(root).map(p => [p.visual, p.gap]), [[8 + (column ? 2 + down : 1 + across), 8]], `${name}, ${layoutMode}`);
    }
  }
});

test('only an icon has a box: a logo, a wide frame and a part of an icon have none', () => {
  const vector = (name: string, box: [number, number, number, number]) => node(name, box, { type: 'VECTOR', fills: FILL, strokes: [] });
  const empty = (box: [number, number, number, number], extra: Partial<DesignNode> = {}) => node('Empty', box, { type: 'RECTANGLE', fills: [], strokes: [], ...extra });
  const group = (name: string, box: [number, number, number, number], children: DesignNode[], extra: Partial<DesignNode> = {}) => node(name, box, { type: 'GROUP', children, ...extra });
  // The box of a rotated group, or of one with a hidden layer to one side, is larger than what it draws.
  const petal = (x: number, extra: Partial<DesignNode>, more: DesignNode[] = []) => group(`Petal ${x}`, [x, 0, 30, 30], [vector('A', [x + 5, 5, 20, 20]), ...more], extra);
  assert.deepEqual(pairs(node('Logo', [0, 0, 64, 30], { children: [petal(0, { rotation: 0.7 }), petal(34, { rotation: 0.7 })] })), []);
  const hidden = (x: number) => [vector('H', [x, 0, 10, 30])].map(h => ({ ...h, visible: false }));
  assert.deepEqual(pairs(node('Logo', [0, 0, 64, 30], { children: [petal(0, {}, hidden(0)), petal(34, {}, hidden(34))] })), []);
  const beside = (root: DesignNode) => pairs(root).filter(p => p.container.name === 'Row');
  // A box in a box: the outer one counts.
  const inner = group('Inner', [4, 4, 16, 16], [empty([4, 4, 16, 16]), vector('Glyph', [5, 6, 14, 12])]);
  const outer = group('Icon', [0, 0, 24, 24], [empty([0, 0, 24, 24]), inner]);
  const row = (icon: DesignNode, height: number) => node('Row', [0, 0, 400, height], { layoutMode: 'HORIZONTAL', itemSpacing: 8, children: [icon, text('T', [icon.absoluteBoundingBox!.width + 8, 0, 40, height])] });
  assert.deepEqual(beside(row(outer, 24)).map(p => [p.visual, p.gap]), [[13, 8]]);
  // The bars of a menu icon can be in a group.
  const bars = group('Menu', [0, 0, 16, 16], [empty([0, 0, 16, 16]), group('Bars', [1, 2, 14, 12], [2, 7, 12].map(y => node('Bar', [1, y, 14, 2], { type: 'RECTANGLE', fills: FILL, strokes: [] })))]);
  assert.deepEqual(beside(row(bars, 16)).map(p => [p.visual, p.gap]), [[9, 8]]);
  // Empty cells at the ends of something wide keep their place.
  const wide = node('Wide', [0, 0, 300, 20], { children: [empty([0, 0, 40, 20]), vector('Line', [130, 9, 20, 2]), empty([260, 0, 40, 20])] });
  assert.deepEqual(beside(row(wide, 20)).map(p => [p.visual, p.gap]), [[8, 8]]);
});
