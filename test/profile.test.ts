import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatText } from '../src/format.ts';
import { measure, type Chains } from '../src/measure.ts';
import type { DesignNode } from '../src/node.ts';
import { applyProfile, type Profile } from '../src/profile.ts';

type Box = [number, number, number, number];
let next = 0;
function node(name: string, [x, y, width, height]: Box, extra: Partial<DesignNode> = {}): DesignNode {
  return { id: `2:${++next}`, name, type: 'FRAME', absoluteBoundingBox: { x, y, width, height }, ...extra };
}
const text = (name: string, box: Box) => node(name, box, { type: 'TEXT' });
const column = (name: string, box: Box, extra: Partial<DesignNode>) => node(name, box, { layoutMode: 'VERTICAL', ...extra });
const FILL = [{ opacity: 1 }];

function apply(root: DesignNode, profile: Profile) {
  const chains: Chains = new Map();
  const spacings = measure(root, chains);
  return applyProfile(spacings, chains, profile);
}
const pairsOf = (root: DesignNode, profile: Profile) => apply(root, profile).spacings.filter(s => s.kind === 'pair');

/** Title (16 of bottom padding), 12 of gap, Item: 28 to a person. */
const list = (title: Partial<DesignNode>, item: Partial<DesignNode> = {}) => column('List', [0, 0, 100, 72], { itemSpacing: 12, children: [
  column('Layer A', [0, 0, 100, 38], { paddingBottom: 16, children: [text('T', [0, 0, 100, 22])], ...title }),
  node('Layer B', [0, 50, 100, 22], { type: 'TEXT', ...item }),
] });

test('apply is the visual spacing minus the inset the component has in code', () => {
  const root = list({ component: 'Title' });
  const [pair] = pairsOf(root, { Title: { bottom: 16 } });
  assert.equal(pair?.visual, 28);
  assert.equal(pair?.apply, 12);
  assert.deepEqual(pair?.discounts, [{ component: 'Title', side: 'bottom', value: 16 }]);
  const { spacings, noProfile } = apply(root, { Title: { bottom: 16 } });
  assert.match(formatText(root, spacings, false, noProfile), /y Layer A → Layer B: 28 = 16 padding in Layer A \+ 12 gap → apply 12$/m);
});

test('both sides are discounted, and a missing side is 0', () => {
  const root = list({ component: 'Title' }, { component: 'Item' });
  assert.equal(pairsOf(root, { Title: { bottom: 16 }, Item: { top: 4 } })[0]?.apply, 8);
  assert.equal(pairsOf(root, { Title: { top: 16 }, Item: {} })[0]?.apply, 28);
  assert.deepEqual(apply(root, { Title: { top: 16 }, Item: {} }).noProfile, []);
});

test('the first component with a profile wins, from the outside in, and insets do not add up', () => {
  const inner = column('Inner', [0, 8, 100, 14], { component: 'Inner', children: [text('T', [0, 8, 100, 14])] });
  const root = list({ component: 'Outer', children: [inner] });
  const profile = { Outer: { bottom: 10 }, Inner: { bottom: 4 } };
  assert.equal(pairsOf(root, profile)[0]?.apply, 18);
  assert.equal(pairsOf(root, { Inner: { bottom: 4 } })[0]?.apply, 24);
  assert.deepEqual(apply(root, { Inner: { bottom: 4 } }).noProfile, []);
});

test('a painted component is discounted too, and the chain ends there', () => {
  const label = column('Label', [0, 10, 100, 18], { component: 'Label', children: [text('T', [0, 10, 100, 18])] });
  const root = list({ component: 'Button', fills: FILL, children: [label] });
  assert.equal(pairsOf(root, { Button: { bottom: 4 } })[0]?.apply, 8);
  assert.equal(pairsOf(root, { Label: { bottom: 4 } })[0]?.apply, 12);
  // Button is also a painted container: the edges inside it start at Label.
  assert.deepEqual(apply(root, {}).noProfile, ['Button', 'Label']);
});

test('at the edge of a container only the side of the child is discounted', () => {
  const root = column('Card', [0, 0, 100, 36], { component: 'Card', fills: FILL, paddingTop: 16, children: [
    column('Chip', [0, 16, 100, 20], { component: 'Chip', fills: FILL, children: [] }),
  ] });
  const top = apply(root, { Card: { top: 8 }, Chip: { top: 4, bottom: 2 } }).spacings.find(s => s.kind === 'edge' && s.side === 'top');
  assert.equal(top?.apply, 12);
  assert.deepEqual(top?.discounts, [{ component: 'Chip', side: 'top', value: 4 }]);
});

test('lines of a wrapped container start the chain at the child that reaches closest', () => {
  const root = node('Tags', [0, 0, 100, 50], { layoutMode: 'HORIZONTAL', layoutWrap: 'WRAP', counterAxisSpacing: 8, component: 'Tags', children: [
    node('A', [0, 0, 40, 20], { type: 'TEXT', component: 'Tag' }), text('B', [48, 0, 40, 10]),
    node('C', [0, 28, 40, 20], { type: 'TEXT', component: 'Chip' }),
  ] });
  const line = apply(root, { Tags: { bottom: 99 }, Tag: { bottom: 2 }, Chip: { top: 1 } }).spacings.find(s => s.kind === 'pair' && s.lines);
  assert.equal(line?.apply, 5);
});

test('a component without a profile is named once, by the outermost one, and gets no discount', () => {
  const inner = column('Inner', [0, 0, 100, 22], { component: 'Inner', children: [text('T', [0, 0, 100, 22])] });
  const root = column('Screen', [0, 0, 100, 200], { children: [list({ component: 'Title\ntext', children: [inner] }), list({ component: 'Title\ntext' })] });
  const { spacings, noProfile } = apply(root, { Other: { bottom: 16 } });
  assert.deepEqual(noProfile, ['Title\ntext']);
  assert.ok(spacings.every(s => s.discounts.length === 0 && s.apply === s.visual));
  const out = formatText(root, spacings, false, noProfile);
  assert.equal(out.match(/no profile/g)?.length, 1);
  assert.match(out, /^no profile: Title text$/m);
});

test('a negative result is a conflict with the value', () => {
  const root = list({ component: 'Title' });
  const { spacings } = apply(root, { Title: { bottom: 32 } });
  assert.equal(spacings.find(s => s.kind === 'pair')?.apply, -4);
  assert.equal(spacings.find(s => s.kind === 'pair')?.conflict, true);
  assert.match(formatText(root, spacings), /→ conflict -4$/m);
  assert.equal(apply(root, { Title: { bottom: 28 } }).spacings.find(s => s.kind === 'pair')?.conflict, undefined);
});

test('a discounted spacing shows even without an inset in the design', () => {
  const root = column('List', [0, 0, 100, 48], { itemSpacing: 8, children: [
    node('A', [0, 0, 100, 20], { type: 'TEXT', component: 'Label' }), text('B', [0, 28, 100, 20]),
  ] });
  assert.doesNotMatch(formatText(root, measure(root)), /A → B/);
  assert.match(formatText(root, apply(root, { Label: { bottom: 2 } }).spacings), /y A → B: 8 = 8 gap → apply 6/);
});

test('a discounted derived gap stays out of the summary of a crowded container', () => {
  let y = 0;
  const children = Array.from({ length: 11 }, (_, i) => {
    const child = node(`n${i}`, [0, y, 10, 10], { type: 'TEXT', ...(i === 0 ? { component: 'Label' } : {}) });
    y += 11 + i;
    return child;
  });
  const root = node('Board', [0, 0, 10, y], { children });
  const out = formatText(root, apply(root, { Label: { bottom: 1 } }).spacings);
  assert.match(out, /y n0 → n1: 1 = 1 derived gap → apply 0/);
  assert.match(out, /y 9 derived gaps:/);
});
