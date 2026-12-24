import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatText } from '../src/format.ts';
import { codeValue, measure, type Chains } from '../src/measure.ts';
import type { DesignNode } from '../src/node.ts';
import { applyProfile, sharedNames, type Profile } from '../src/profile.ts';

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
  const result = apply(root, { Title: { bottom: 16 } });
  assert.match(formatText(root, result.spacings, false, result), /y Layer A → Layer B: 28 = 16 padding in Layer A \+ 12 gap → apply 12$/m);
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
  assert.ok(spacings.every(s => s.discounts.length === 0 && s.apply === codeValue(s)));
  const out = formatText(root, spacings, false, { noProfile });
  assert.equal(out.match(/no profile/g)?.length, 1);
  assert.match(out, /^no profile: "Title\\ntext"$/m);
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

test('with nodes equally close, the layer order does not change the result: only the common discount goes', () => {
  const button = node('Button', [50, 0, 50, 20], { component: 'Button', fills: FILL });
  const tag = node('Tag', [50, 0, 50, 20], { component: 'Tag', fills: FILL });
  const label = text('Label', [0, 0, 40, 20]);
  const screen = (children: DesignNode[]) => column('Screen', [0, 0, 100, 52], { itemSpacing: 12, children: [
    node('Row', [0, 0, 100, 20], { layoutMode: 'HORIZONTAL', children }), text('Below', [0, 32, 100, 20]),
  ] });
  const applyOf = (children: DesignNode[], profile: Profile) =>
    pairsOf(screen(children), profile).find(s => s.to.name === 'Below')?.apply;
  const profile = { Button: { bottom: 4 }, Tag: { bottom: 6 } };
  for (const [children, expected] of [[[label, button], 12], [[button, tag], 8], [[button], 8]] as const) {
    assert.equal(applyOf([...children], profile), expected);
    assert.equal(applyOf(children.toReversed(), profile), expected);
  }
});

test('nodes equally close at an edge and in a wrapped line follow the same rule', () => {
  const kids = () => [node('A', [0, 0, 40, 20], { type: 'TEXT', component: 'Tag' }), text('B', [48, 0, 40, 20]), text('C', [0, 28, 40, 20])];
  for (const flip of [false, true]) {
    const children = flip ? kids().toReversed() : kids();
    const root = node('Tags', [0, 0, 100, 48], { layoutMode: 'HORIZONTAL', layoutWrap: 'WRAP', itemSpacing: 8, fills: FILL, children });
    const { spacings } = apply(root, { Tag: { top: 3, bottom: 2 } });
    assert.equal(spacings.find(s => s.kind === 'pair' && s.lines)?.apply, 8);
    assert.equal(spacings.find(s => s.kind === 'edge' && s.side === 'top')?.apply, 0);
  }
});

test('a component that the file does not identify is reported by its layer', () => {
  const root = list({ component: null });
  const result = apply(root, {});
  assert.deepEqual([result.noProfile, result.unidentified], [[], ['Layer A']]);
  assert.match(formatText(root, result.spacings, false, result), /^unidentified components: "Layer A"$/m);
});

test('an overlap that the design declares is not a conflict', () => {
  const root = column('Avatars', [0, 0, 20, 32], { itemSpacing: -8, children: [text('A', [0, 0, 20, 20]), text('B', [0, 12, 20, 20])] });
  const [pair] = pairsOf(root, {});
  assert.deepEqual([pair?.apply, pair?.conflict], [-8, undefined]);
});

test('a layer name cannot add a line to the output', () => {
  const root = list({ name: 'A\n  y Title → Item: 28 = 28 gap → apply 99' });
  assert.equal(formatText(root, measure(root)).split('\n').length, 3);
});

test('a profile name that matches different components is named once', () => {
  const menu = (componentKey: string, extra: Partial<DesignNode> = {}) =>
    node('Layer', [0, 0, 10, 10], { component: 'Menu', componentKey, ...extra });
  const screen = (...children: DesignNode[]) => node('Screen', [0, 0, 100, 100], { children });
  const profile = { Menu: { top: 4 } };
  // At any depth, and only once with three components.
  assert.deepEqual(sharedNames(screen(menu('1'), screen(menu('2'), menu('3'))), profile), ['Menu']);
  assert.deepEqual(sharedNames(menu('1', { children: [menu('2')] }), profile), ['Menu']);
  assert.deepEqual(sharedNames(screen(menu('1'), menu('1')), profile), []);
  assert.deepEqual(sharedNames(screen(menu('1'), menu('2')), { Button: {} }), []);
  assert.deepEqual(sharedNames(screen(menu('1'), menu('2', { visible: false }), screen(menu('3', { opacity: 0 }))), profile), []);
});

test('the shared name is a line of the output and does not change what to apply', () => {
  const root = list({ component: 'Menu', componentKey: '1' }, { component: 'Menu', componentKey: '2' });
  const result = apply(root, { Menu: { bottom: 16 } });
  assert.equal(result.spacings.find(s => s.kind === 'pair')?.apply, 12);
  const names = { ...result, sameName: sharedNames(root, { Menu: { bottom: 16 } }) };
  assert.match(formatText(root, result.spacings, false, names), /→ apply 12\n(.*\n)*same name, different components: "Menu"$/);
});

test('the tie tolerance does not add up from level to level', () => {
  const leaf = (component: string, box: Box) => node(component, box, { type: 'TEXT', component });
  // From the bottom of Wrap: X is at 0, Z is at 0.4 and Y is at 0.8.
  const wrap = column('Wrap', [0, 0, 100, 40], { children: [
    leaf('X', [0, 30, 100, 10]),
    column('Mid', [0, 0, 100, 39.6], { children: [leaf('Z', [0, 20, 100, 19.6]), leaf('Y', [0, 20, 100, 19.2])] }),
  ] });
  const root = column('List', [0, 0, 100, 62], { itemSpacing: 12, children: [wrap, text('T', [0, 52, 100, 10])] });
  assert.equal(pairsOf(root, { X: { bottom: 8 }, Y: { bottom: 2 }, Z: { bottom: 8 } })[0]?.apply, 4);
});
