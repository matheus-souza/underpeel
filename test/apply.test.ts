import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatText, shown } from '../src/format.ts';
import { isDeclared, measure, withApply, type Chains, type EdgeSpacing, type Spacing } from '../src/measure.ts';
import type { DesignNode } from '../src/node.ts';
import { applyProfile, type Profile } from '../src/profile.ts';

type Box = [number, number, number, number];
let next = 0;
function node(name: string, [x, y, width, height]: Box, extra: Partial<DesignNode> = {}): DesignNode {
  return { id: `3:${++next}`, name, type: 'FRAME', absoluteBoundingBox: { x, y, width, height }, ...extra };
}
const text = (name: string, box: Box) => node(name, box, { type: 'TEXT' });
const row = (children: DesignNode[], itemSpacing: number) => node('Row', [0, 0, 400, 20], { layoutMode: 'HORIZONTAL', itemSpacing, children });

/** `12 = 8 gap + 4 free in Icon`: the box of the icon is larger than its drawing. */
const icon = () => row([
  node('Icon', [0, 0, 16, 16], { component: 'Icon', children: [node('V', [4, 4, 8, 8], { type: 'VECTOR' })] }),
  text('Value', [24, 0, 30, 16]),
], 8);
/** `134 = 118 free in Title + 16 gap`: a column with a fixed width. */
const fixed = () => row([node('Title', [0, 0, 200, 20], { children: [text('T', [0, 0, 82, 20])] }), text('Links', [216, 0, 50, 20])], 16);
/** `28 = 16 padding in Title + 12 gap`. */
const padded = () => node('List', [0, 0, 100, 72], { layoutMode: 'VERTICAL', itemSpacing: 12, children: [
  node('Title', [0, 0, 100, 38], { layoutMode: 'VERTICAL', paddingBottom: 16, component: 'Title', children: [text('T', [0, 0, 100, 22])] }),
  text('Item', [0, 50, 100, 22]),
] });
/** `4 = 8 padding in Box + -14 free in Box + 10 gap`: the content passes the box. */
const overflow = () => node('List', [0, 0, 100, 52], { layoutMode: 'VERTICAL', itemSpacing: 10, children: [
  node('Box', [0, 0, 100, 20], { layoutMode: 'VERTICAL', paddingBottom: 8, component: 'Box', children: [text('T', [0, 0, 100, 26])] }),
  text('Next', [0, 30, 100, 22]),
] });
/** 16 of padding and 10 free in the card, then 4 free inside the chip. */
const card = () => node('Card', [0, 0, 100, 60], { layoutMode: 'VERTICAL', paddingTop: 16, fills: [{ opacity: 1 }], children: [
  node('Chip', [0, 26, 100, 20], { component: 'Chip', children: [text('T', [0, 30, 100, 16])] }),
] });

function pair<T extends Spacing>(spacings: T[]): T {
  const found = spacings.find(s => s.kind === 'pair');
  assert.ok(found);
  return found;
}
function applied(root: DesignNode, profile: Profile) {
  const chains: Chains = new Map();
  return applyProfile(measure(root, chains), chains, profile).spacings;
}

test('rule 1: the free space of the children is not part of apply', () => {
  assert.equal(withApply(pair(measure(icon()))).apply, 8);
  assert.equal(withApply(pair(measure(fixed()))).apply, 16);
});

test('rule 1: the negative free space of content that leaves its box goes back into apply', () => {
  const spacing = pair(measure(overflow()));
  assert.equal(spacing.visual, 4);
  assert.equal(withApply(spacing).apply, 10);
  assert.equal(pair(applied(overflow(), {})).apply, 10);
});

test('rule 1: the free space at the edge of a container is not part of apply', () => {
  const top = measure(card()).find(s => s.kind === 'edge' && s.side === 'top')!;
  assert.equal(top.visual, 30);
  assert.equal(withApply(top).apply, 16);
});

test('rule 2: the free space of a side absorbs the discount of that side', () => {
  assert.equal(pair(applied(icon(), {})).apply, 8);
  assert.equal(pair(applied(icon(), { Icon: { right: 4 } })).apply, 8);
  // Only what passes the free space goes out.
  assert.equal(pair(applied(icon(), { Icon: { right: 6 } })).apply, 6);
  assert.equal(pair(applied(fixed(), {})).apply, 16);
});

test('rule 2: without free space the whole discount goes out, and a padding that does not fit gives none', () => {
  assert.equal(pair(applied(padded(), {})).apply, 28);
  assert.equal(pair(applied(padded(), { Title: { bottom: 16 } })).apply, 12);
  assert.equal(pair(applied(overflow(), { Box: { bottom: 8 } })).apply, 10);
});

test('rule 2: the free space of the container does not absorb the discount of the child', () => {
  const top = applied(card(), { Chip: { top: 6 } }).find(s => s.kind === 'edge' && s.side === 'top');
  assert.equal(top?.apply, 14);
});

test('a discount that the free space absorbs is not a conflict', () => {
  const root = row([
    node('Icon', [0, 0, 16, 16], { component: 'Icon', children: [node('V', [4, 4, 8, 8], { type: 'VECTOR' })] }),
    text('Value', [8, 0, 30, 16]),
  ], -8);
  assert.deepEqual(pick(pair(applied(root, { Icon: { right: 4 } }))), [-8, undefined]);
  assert.deepEqual(pick(pair(applied(root, { Icon: { right: 6 } }))), [-10, true]);
});
const pick = (s: { apply?: number; conflict?: true }) => [s.apply, s.conflict];

test('rule 3: without a platform, apply shows only when it differs from the visual spacing', () => {
  assert.match(formatText(icon(), measure(icon())), /12 = 4 free in Icon \+ 8 gap → apply 8$/m);
  const frames = padded();
  delete frames.children![0]!.component;
  assert.match(formatText(frames, measure(frames)), /28 = 16 padding in Title \+ 12 gap$/m);
  assert.ok(!('apply' in withApply(pair(measure(frames)))));
});

test('rule 3: with a platform, apply is in every line', () => {
  assert.match(formatText(padded(), applied(padded(), {})), /28 = 16 padding in Title \+ 12 gap → apply 28$/m);
});

test('rule 4: apply does not change the visual spacing or its parts', () => {
  const root = icon();
  const spacing = pair(measure(root));
  const { apply, ...rest } = withApply(spacing);
  assert.deepEqual([apply, rest], [8, spacing]);
  const { apply: _, discounts: __, ...measured } = pair(applied(root, { Icon: { right: 6 } }));
  assert.deepEqual(measured, spacing);
});

test('a line without a profile has apply and no discounts, and is not treated as discounted', () => {
  const root = node('Cell', [0, 0, 100, 100], { layoutMode: 'VERTICAL', children: [text('T', [0, 40, 100, 20])] });
  const plain = measure(root).map(withApply);
  assert.doesNotThrow(() => shown(plain));
  assert.deepEqual(shown(plain), []);
  assert.doesNotMatch(formatText(root, plain), /→ T/);
});

/** 32 of padding around the text, and a button that is placed by position near the top right corner. */
const floating = (extra: Partial<DesignNode> = {}) => node('Card', [0, 0, 200, 100], { layoutMode: 'VERTICAL', paddingTop: 32, fills: [{ opacity: 1 }], children: [
  text('Text', [0, 32, 200, 20]),
  node('Close', [160, 8, 32, 32], { layoutPositioning: 'ABSOLUTE', component: 'Close', children: [
    node('V', [168, 21, 16, 16], { type: 'VECTOR' }),
  ], paddingTop: 8, layoutMode: 'VERTICAL' }),
], ...extra });
const edgesOn = <T extends Spacing>(spacings: T[], side: string) =>
  spacings.filter((s): s is T & EdgeSpacing => s.kind === 'edge' && s.side === side);

test('an absolute child closer to the edge does not hide the padding of the flow', () => {
  const root = floating();
  const [flow, absolute, ...rest] = edgesOn(measure(root), 'top');
  assert.equal(rest.length, 0);
  assert.deepEqual([flow?.to.name, flow?.visual, flow?.outerPadding, flow?.position], ['Text', 32, 32, undefined]);
  assert.deepEqual([absolute?.to.name, absolute?.visual, absolute?.position, absolute?.outerPadding], ['Close', 21, 8, 0]);
  // The offset of the box of the button.
  assert.equal(withApply(absolute!).apply, 8);
  const out = formatText(root, measure(root), true);
  assert.match(out, /top → Text: 32 = 32 padding$/m);
  assert.match(out, /top → Close: 21 = 8 position \+ 8 padding in component Close \+ 5 free in Close → apply 8 between boxes$/m);
});

test('without --all, the padding of the flow comes with the line of the absolute child on that side', () => {
  const out = formatText(floating(), measure(floating()));
  assert.match(out, /top → Text: 32 = 32 padding$/m);
  assert.match(out, /top → Close: 21 = 8 position/);
  assert.doesNotMatch(out, /left → Text/);
});

test('in a container without paint, an absolute child does not hide the padding of the flow', () => {
  const root = node('Root', [0, 0, 200, 100], { children: [floating({ fills: [] })] });
  const lines = measure(root).filter(s => s.kind === 'edge').map(s => [s.side, s.to.name, s.outerPadding, s.position]);
  // The other sides have no padding that something hides.
  assert.deepEqual(lines, [['top', 'Text', 32, undefined], ['top', 'Close', 0, 8]]);
});

test('a padding deeper in the flow is not hidden either', () => {
  const root = node('Root', [0, 0, 200, 100], { children: [node('Field', [0, 0, 200, 60], { layoutMode: 'VERTICAL', children: [
    node('Inner', [0, 0, 200, 60], { layoutMode: 'VERTICAL', paddingTop: 16, children: [text('Text', [0, 16, 200, 20])] }),
    node('Label', [10, 2, 40, 10], { type: 'TEXT', layoutPositioning: 'ABSOLUTE' }),
  ] })] });
  assert.match(formatText(root, measure(root)), /top → Inner: 16 = 16 padding in Inner$/m);
});

test('a background that is placed by position and fills the box brings no lines without --all', () => {
  const root = node('Card', [0, 0, 200, 52], { layoutMode: 'VERTICAL', paddingTop: 16, paddingBottom: 16, children: [
    node('Back', [0, 0, 200, 52], { type: 'RECTANGLE', layoutPositioning: 'ABSOLUTE' }), text('Text', [0, 16, 200, 20]),
  ] });
  assert.doesNotMatch(formatText(root, measure(root)), /→/);
  assert.match(formatText(root, measure(root), true), /top → Text: 16 = 16 padding/);
});

test('between two layers that are equal in all, the order of the file does not change the name', () => {
  const twin = (id: string, x: number) => node(id, [x, 10, 20, 20], { id: `9:${id}`, type: 'TEXT' });
  const named = (...children: DesignNode[]) => edgesOn(measure(node('Card', [0, 0, 100, 40], { layoutMode: 'HORIZONTAL', paddingTop: 10, children })), 'top')[0]?.to.name;
  const a = twin('A', 10), b = twin('B', 40), same = twin('C', 10);
  assert.deepEqual([named(a, b), named(b, a), named(a, same), named(same, a)], ['A', 'A', 'A', 'A']);
});

test('an absolute child farther than the flow has no line, and without flow it has one', () => {
  assert.deepEqual(edgesOn(measure(floating()), 'bottom').map(s => s.to.name), ['Text']);
  const alone = node('Card', [0, 0, 40, 40], { layoutMode: 'VERTICAL', paddingTop: 16, children: [
    node('B', [10, 4, 20, 20], { type: 'TEXT', layoutPositioning: 'ABSOLUTE' }),
  ] });
  assert.deepEqual(edgesOn(measure(alone), 'top').map(s => [s.to.name, s.position, s.outerPadding]), [['B', 4, 0]]);
});

test('the discounts of each edge line look only at the children of that line', () => {
  const root = floating();
  const top = edgesOn(applied(root, { Close: { top: 10 } }), 'top');
  assert.deepEqual(top.map(s => [s.apply, s.discounts.length]), [[32, 0], [11, 1]]);
});

test('a background placed at the edge does not look like a padding of 0', () => {
  const root = node('Card', [0, 0, 100, 84], { layoutMode: 'VERTICAL', paddingTop: 32, children: [
    node('Background', [0, 0, 100, 84], { type: 'RECTANGLE', layoutPositioning: 'ABSOLUTE' }), text('Text', [0, 32, 100, 20]),
  ] });
  const out = formatText(root, measure(root), true);
  assert.match(out, /top → Text: 32 = 32 padding$/m);
  assert.match(out, /top → Background: 0 = 0 position$/m);
});

test('a position is not a decision that the scale judges', () => {
  const root = node('Card', [0, 0, 40, 40], { layoutMode: 'VERTICAL', children: [
    node('B', [0, 0, 40, 20], { type: 'TEXT', layoutPositioning: 'ABSOLUTE' }),
  ] });
  for (const line of [...measure(root), ...edgesOn(measure(floating()), 'top').slice(1)]) assert.equal(isDeclared(line), false);
});

test('a container without paint still passes the inset of its closest child, absolute or not', () => {
  const root = node('List', [0, 0, 200, 140], { layoutMode: 'VERTICAL', itemSpacing: 10, children: [
    text('Above', [0, 0, 200, 30]), floating({ fills: [], absoluteBoundingBox: { x: 0, y: 40, width: 200, height: 100 }, children: [
      text('Text', [0, 72, 200, 20]), node('B', [0, 48, 20, 20], { type: 'TEXT', layoutPositioning: 'ABSOLUTE' }),
    ] }),
  ] });
  assert.deepEqual(pair(measure(root)).toInset, { total: 8, padding: 0 });
});

test('with layers equally close, the one with more padding wins in any order', () => {
  const layers = () => [
    node('A', [0, 0, 40, 40], { layoutMode: 'VERTICAL', paddingBottom: 8, children: [text('T', [0, 0, 40, 32])] }),
    node('B', [50, 0, 40, 40], { children: [text('T', [50, 0, 40, 32])] }),
  ];
  const result = (children: DesignNode[]) => {
    const box = node('Box', [0, 0, 100, 40], { layoutMode: 'HORIZONTAL', fills: [{ opacity: 1 }], children });
    const root = node('List', [0, 0, 100, 62], { layoutMode: 'VERTICAL', itemSpacing: 12, children: [
      node('Row', [0, 0, 100, 40], { layoutMode: 'HORIZONTAL', children }), text('Below', [0, 52, 100, 10]),
    ] });
    const below = measure(root).find(s => s.kind === 'pair' && s.to.name === 'Below')!;
    const [edge] = edgesOn(measure(box), 'bottom');
    return [withApply(below).apply ?? below.visual, edge && (withApply(edge).apply ?? edge.visual)];
  };
  assert.deepEqual(result(layers()), [20, 8]);
  assert.deepEqual(result(layers().toReversed()), [20, 8]);
});
