import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatText } from '../src/format.ts';
import { measure, withApply, type Chains, type Spacing } from '../src/measure.ts';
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

test('rule 1: negative free space goes back into apply', () => {
  const spacing = pair(measure(overflow()));
  assert.equal(spacing.visual, 4);
  assert.equal(withApply(spacing).apply, 18);
  assert.equal(pair(applied(overflow(), {})).apply, 18);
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

test('rule 2: without free space, or with negative free space, the whole discount goes out', () => {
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
  assert.match(formatText(padded(), measure(padded())), /28 = 16 padding in Title \+ 12 gap$/m);
  assert.ok(!('apply' in withApply(pair(measure(padded())))));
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
