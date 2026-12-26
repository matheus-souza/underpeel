import assert from 'node:assert/strict';
import { test } from 'node:test';
import { audit, survey } from '../src/audit.ts';
import { formatText } from '../src/format.ts';
import { measure, withApply, type Chains, type Spacing } from '../src/measure.ts';
import type { DesignNode } from '../src/node.ts';
import { applyProfile, type Profile } from '../src/profile.ts';

type Box = [number, number, number, number];
let next = 0;
function node(name: string, [x, y, width, height]: Box, extra: Partial<DesignNode> = {}): DesignNode {
  return { id: `4:${++next}`, name, type: 'FRAME', absoluteBoundingBox: { x, y, width, height }, ...extra };
}
const text = (name: string, box: Box) => node(name, box, { type: 'TEXT' });
const padding = (n: number) => ({ paddingTop: n, paddingRight: n, paddingBottom: n, paddingLeft: n });
const row = (children: DesignNode[], itemSpacing: number, extra: Partial<DesignNode> = {}) =>
  node('Row', [0, 0, 400, 40], { layoutMode: 'HORIZONTAL', itemSpacing, children, ...extra });

/** A button with a fixed size of 40 and 16 of padding: the text is 11 from the border. */
const day = (x: number, extra: Partial<DesignNode> = {}) => node('Day', [x, 0, 40, 40], {
  layoutMode: 'HORIZONTAL', ...padding(16), component: 'Day', children: [text('T', [x + 11, 9, 18, 22])], ...extra,
});
const days = () => row([day(0), day(41)], 1);
/** `28 = 12 padding in Button + 16 gap`, the button as a component. */
const button = (name: string, y: number, extra: Partial<DesignNode> = {}) => node(name, [0, y, 100, 40], {
  layoutMode: 'VERTICAL', ...padding(12), component: name, children: [text('T', [12, y + 12, 76, 16])], ...extra,
});
const stack = () => node('Stack', [0, 0, 100, 96], {
  layoutMode: 'VERTICAL', itemSpacing: 16, children: [button('Button', 0), text('Next', [12, 56, 76, 16])],
});

function pair(spacings: Spacing[]) {
  const found = spacings.find(s => s.kind === 'pair');
  assert.ok(found?.kind === 'pair');
  return found;
}
const edge = (spacings: Spacing[], side: string) => spacings.find(s => s.kind === 'edge' && s.side === side)!;
function applied(root: DesignNode, profile: Profile) {
  const chains: Chains = new Map();
  return applyProfile(measure(root, chains), chains, profile).spacings;
}
const out = (root: DesignNode) => formatText(root, measure(root), true);

test('rule 1: a padding that does not fit in the box is only the real distance', () => {
  const spacing = pair(measure(days()));
  assert.equal(spacing.visual, 23);
  assert.deepEqual([spacing.fromInset.padding, spacing.fromInset.total], [11, 11]);
  assert.equal(withApply(spacing).apply, undefined);
});

test('rule 1: content that leaves the box has a padding of 0 and keeps the negative free space', () => {
  const root = node('List', [0, 0, 100, 52], { layoutMode: 'VERTICAL', itemSpacing: 10, children: [
    node('Box', [0, 0, 100, 20], { layoutMode: 'VERTICAL', paddingBottom: 8, children: [text('T', [0, 0, 100, 26])] }),
    text('Next', [0, 30, 100, 22]),
  ] });
  assert.match(out(root), /y Box → Next: 4 = -6 free in Box \+ 10 gap → apply 10$/m);
});

test('rule 1: the padding of the edge of a container fits in the distance to the child', () => {
  const root = node('Card', [0, 0, 100, 30], {
    layoutMode: 'VERTICAL', paddingTop: 16, paddingBottom: 16, fills: [{ opacity: 1 }], children: [text('T', [0, 8, 100, 30])],
  });
  assert.match(out(root), /top → T: 8 = 8 padding$/m);
  assert.match(out(root), /bottom → T: -8 = -8 free → apply 0$/m);
});

test('rule 1: the inside of a child that overflows does not take the padding of the container', () => {
  const root = node('Card', [0, 0, 100, 52], { layoutMode: 'VERTICAL', paddingTop: 16, fills: [{ opacity: 1 }], children: [
    node('Box', [0, 16, 100, 36], { children: [text('T', [0, 11, 100, 41])] }),
  ] });
  assert.match(out(root), /top → Box: 11 = 16 padding \+ -5 free in Box → apply 16$/m);
});

test('rule 1: a padding that does not fit is not a decision that the scale judges', () => {
  const spacings = measure(days());
  assert.deepEqual(audit(spacings, [8, 16]), { deviations: [], checked: 0, skipped: spacings.length });
  assert.deepEqual(survey(spacings).values, []);
  const card = node('Card', [0, 0, 100, 30], { layoutMode: 'VERTICAL', paddingTop: 16, children: [text('T', [0, 8, 100, 22])] });
  assert.equal(survey([edge(measure(card), 'top')]).checked, 0);
});

test('rule 1: a discount takes only the padding that fits in the box', () => {
  const spacing = applied(days(), { Day: { left: 16, right: 16 } }).find(s => s.kind === 'pair')!;
  assert.deepEqual([spacing.apply, spacing.conflict], [1, undefined]);
});

test('rule 2: the padding inside a component is marked, with the name of the component layer', () => {
  assert.match(out(stack()), /y Button → Next: 28 = 12 padding in component Button \+ 16 gap/);
  assert.match(out(stack()), /top → Button: 12 = 12 padding in component Button/);
});

test('rule 2: padding outside the box of the outermost component belongs to the frame', () => {
  const inner = node('Chip', [8, 8, 56, 32], { layoutMode: 'VERTICAL', ...padding(4), component: 'Chip', children: [text('T', [12, 12, 48, 24])] });
  const wrapper = node('Wrapper', [0, 0, 72, 48], { layoutMode: 'VERTICAL', ...padding(8), children: [inner] });
  const root = row([wrapper, text('Next', [88, 0, 30, 16])], 16);
  assert.match(out(root), /x Wrapper → Next: 28 = 8 padding in Wrapper \+ 4 padding in component Chip \+ 16 gap → apply 28, 24 between boxes$/m);
  // The outermost component holds all that is inside it.
  wrapper.component = 'Card';
  assert.match(out(root), /x Wrapper → Next: 28 = 12 padding in component Wrapper \+ 16 gap → apply 28, 16 between boxes$/m);
});

test('rule 2: a component without padding is not marked, and its free space stays as it was', () => {
  const root = row([
    node('Icon', [0, 0, 16, 16], { component: 'Icon', children: [node('V', [4, 4, 8, 8], { type: 'VECTOR' })] }),
    text('Value', [24, 0, 30, 16]),
  ], 8);
  assert.match(out(root), /x Icon → Value: 12 = 4 free in Icon \+ 8 gap → apply 8$/m);
  assert.ok(!('component' in pair(measure(root)).fromInset));
});

test('rule 3: a line with component padding has apply and the space between the boxes', () => {
  assert.match(out(stack()), /28 = 12 padding in component Button \+ 16 gap → apply 28, 16 between boxes$/m);
  assert.match(out(days()), /23 = 11 padding in component Day \+ 1 gap \+ 11 padding in component Day → apply 23, 1 between boxes$/m);
});

test('rule 4: with a platform, the format does not change', () => {
  const lines = formatText(stack(), applied(stack(), { Button: { bottom: 12 } }), true);
  assert.match(lines, /y Button → Next: 28 = 12 padding in Button \+ 16 gap → apply 16$/m);
  assert.doesNotMatch(lines, /component Button|between boxes/);
});

test('rule 5: a component changes the mark, not the visual spacing', () => {
  const frames = stack();
  delete frames.children![0]!.component;
  assert.deepEqual(measure(stack()).map(s => s.visual), measure(frames).map(s => s.visual));
});

test('the order of layers equally close does not change the mark', () => {
  const layers = () => [
    node('A', [0, 0, 40, 40], { layoutMode: 'VERTICAL', paddingBottom: 8, component: 'A', children: [text('T', [0, 0, 40, 32])] }),
    node('B', [50, 0, 40, 40], { layoutMode: 'VERTICAL', paddingBottom: 8, children: [text('T', [50, 0, 40, 32])] }),
  ];
  const result = (children: DesignNode[]) => edge(measure(row(children, 10, { fills: [{ opacity: 1 }] })), 'bottom').to.name;
  // One of the two is not a component, so the line does not promise that the component has the padding.
  assert.deepEqual([result(layers()), result(layers().toReversed())], ['B', 'B']);
});

test('a difference inside the tolerance keeps the declared padding', () => {
  const root = node('Card', [0, 0, 100, 40], { layoutMode: 'VERTICAL', paddingTop: 16, children: [text('T', [0, 15.5, 100, 24.5])] });
  assert.match(out(root), /top → T: 15\.5 = 16 padding \+ -0\.5 free → apply 16$/m);
});
