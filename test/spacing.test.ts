import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Fit } from '../src/locate.ts';
import type { DesignNode } from '../src/node.ts';
import { check, plan } from '../src/spacing.ts';

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const block = (id: string, x: number, y: number, more: Partial<DesignNode> = {}): DesignNode =>
  ({ id, name: id, type: 'VECTOR', absoluteBoundingBox: box(x, y, 40, 20), ...more });
const frame = (children: DesignNode[], more: Partial<DesignNode> = {}): DesignNode =>
  ({ id: '1:1', name: 'Frame', type: 'FRAME', layoutMode: 'HORIZONTAL', itemSpacing: 16, absoluteBoundingBox: box(0, 0, 200, 40), children, ...more });

/** The check when each layer is where `offsets` says, or not moved. */
function run(root: DesignNode, offsets: Record<string, Partial<Fit>> = {}) {
  const wanted = plan(root);
  return check(wanted, wanted.layers.map(id => ({ dx: 0, dy: 0, ...offsets[id] })));
}

test('on the horizontal axis, only the side that a text is aligned to says where it is', () => {
  const sides = (textAlignHorizontal?: string) => {
    const text = block('text', 56, 10, { type: 'TEXT', ...(textAlignHorizontal && { style: { textAlignHorizontal } }) });
    const wanted = plan(frame([block('a', 0, 10), text, block('b', 112, 10)]));
    const limits = wanted.spacings.flatMap((s, i) => s.kind === 'pair'
      ? [[`${s.from.id} → ${s.to.id}`, wanted.sides[i]!.every(group => group.length > 0)] as const] : []);
    return Object.fromEntries(limits);
  };
  assert.deepEqual(sides(), { 'a → text': true, 'text → b': false });
  assert.deepEqual(sides('RIGHT'), { 'a → text': false, 'text → b': true });
  assert.deepEqual(sides('CENTER'), { 'a → text': false, 'text → b': false });
});

test('a spacing without a side that can be located is not checked', () => {
  const root = frame([block('a', 0, 10), block('text', 56, 10, { type: 'TEXT' }), block('b', 112, 10)]);
  const moved = run(root, { b: { dx: -4 } });
  assert.ok(!moved.differences.some(d => d.spacing.kind === 'pair'));
  assert.ok(moved.checked < moved.total);
});

test('flexible spacings that are left out are counted', () => {
  // The right edge of the frame is free space: it takes what the gap gained.
  const result = run(frame([block('a', 0, 10), block('b', 56, 10)]), { b: { dx: 8 } });
  assert.deepEqual([result.differences.map(d => d.change), result.hidden], [[8], 1]);
});

test('a screen that moved as a whole is told apart from a change of one space', () => {
  const root = frame([block('a', 0, 10), block('b', 56, 10)]);
  assert.equal(run(root, { a: { dy: 24 }, b: { dy: 24 } }).shifted, 24);
  assert.equal(run(root, { b: { dy: 24 } }).shifted, undefined);
  assert.equal(run(root).shifted, undefined);
  // With the first layer in its place, what moved below it is a change of the screen, not a bar above it.
  const column = frame([block('a', 0, 0), block('b', 0, 36), block('c', 0, 72), block('d', 0, 108), block('e', 0, 144), block('f', 0, 180)],
    { layoutMode: 'VERTICAL', absoluteBoundingBox: box(0, 0, 40, 200) });
  const below = { b: { dy: 24 }, c: { dy: 24 }, d: { dy: 24 }, e: { dy: 24 }, f: { dy: 24 } };
  assert.equal(run(column, below).shifted, undefined);
  assert.equal(run(column, { a: { dy: 24 }, ...below }).shifted, 24);
});

test('a layer that another one covers is not located: the image of the design shows the other one', () => {
  const cover = (fills: DesignNode['fills']) => {
    const dialog = block('dialog', 0, 0, { type: 'RECTANGLE', ...(fills && { fills }), absoluteBoundingBox: box(0, 0, 40, 40) });
    const root = { ...frame([frame([block('a', 0, 10), block('b', 56, 10)], { id: '2:1' }), dialog]), layoutMode: 'NONE' };
    const wanted = plan(root);
    return wanted.spacings.flatMap((s, i) => s.container.id === '2:1' && s.kind === 'pair' ? [wanted.sides[i]!.map(g => g.length)] : []);
  };
  assert.deepEqual(cover([{ type: 'SOLID' }]), [[0, 1]]);
  // A dimming layer or no fill at all lets the layers below show.
  assert.deepEqual(cover([{ type: 'SOLID', opacity: 0.4 }]), [[1, 1]]);
  assert.deepEqual(cover([{ type: 'SOLID', color: { a: 0.4 } }]), [[1, 1]]);
  assert.deepEqual(cover(undefined), [[1, 1]]);
});

test('a side is certain only when every layer that limits it is found', () => {
  const column = frame([block('a', 0, 10), block('b', 0, 40)], { id: '2:1', layoutMode: 'VERTICAL', absoluteBoundingBox: box(0, 10, 40, 50) });
  const root = frame([column, block('c', 56, 10)]);
  const wanted = plan(root);
  const fits = wanted.layers.map(id => id === 'a' ? undefined : { dx: id === 'c' ? 8 : 0, dy: 0 });
  assert.ok(!check(wanted, fits).differences.some(d => d.spacing.kind === 'pair' && d.spacing.axis === 'x'));
});

test('coverage counts only the part of a layer inside the node', () => {
  // 'b' is 400 wide and the node shows 40 of it, all under the dialog: less than 10% of the whole layer.
  const wide = block('b', 56, 10, { absoluteBoundingBox: box(56, 10, 400, 20) });
  const dialog = block('dialog', 52, 0, { type: 'RECTANGLE', fills: [{ type: 'SOLID' }], absoluteBoundingBox: box(52, 0, 28, 40) });
  const root = { ...frame([frame([block('a', 0, 10), wide], { id: '2:1' }), dialog]), layoutMode: 'NONE', absoluteBoundingBox: box(0, 0, 80, 40) };
  const wanted = plan(root);
  const pair = wanted.spacings.findIndex(s => s.container.id === '2:1' && s.kind === 'pair' && s.axis === 'x');
  assert.deepEqual(wanted.sides[pair]!.map(g => g.length), [1, 0]);
});

test('a frame without children can change on one side only, so each side is found on its own', () => {
  const picture = block('p', 0, 10, { type: 'FRAME', fills: [{ type: 'IMAGE' }] });
  const wanted = plan(frame([picture, block('b', 56, 10)]));
  assert.deepEqual(wanted.anchors.filter((_, i) => wanted.layers[i] === 'p').map(a => a.side).filter(side => !side), []);
});

test('the padding of a container without paint is not checked: an image does not show its edge', () => {
  const inner = (fills: DesignNode['fills']) => plan(frame([block('inner', 0, 0, { type: 'FRAME', layoutMode: 'VERTICAL', paddingTop: 10, ...(fills && { fills }),
    children: [block('text', 0, 10), block('badge', 0, 2, { layoutPositioning: 'ABSOLUTE' })] })]));
  const edges = (fills?: DesignNode['fills']) => inner(fills).spacings.filter(s => s.kind === 'edge' && s.container.id === 'inner');
  assert.equal(edges().length, 0);
  assert.ok(edges([{ opacity: 1 }]).length > 0);
});
