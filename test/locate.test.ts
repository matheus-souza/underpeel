import assert from 'node:assert/strict';
import { test } from 'node:test';
import { locate, type Anchor, type Gray } from '../src/locate.ts';

function image(width: number, height: number): Gray {
  return { width, height, data: new Uint8Array(width * height).fill(255) };
}

/** A block of noise that only `seed` gives, so that no other block looks like it. */
function paint(to: Gray, seed: number, x: number, y: number, width: number, height: number): void {
  let state = seed;
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      state = (state * 1103515245 + 12345) % 2147483648;
      if (column % 3 === 0) state = (state * 1103515245 + 12345) % 2147483648;
      to.data[(y + row) * to.width + x + column] = (state >> 16) % 200;
    }
  }
}

const anchor = (x: number, y: number, width = 60, height = 16, more: Partial<Anchor> = {}): Anchor =>
  ({ box: { x, y, width, height }, axis: 'y', ...more });

/** Draws blocks in the design, and again in the capture, each one moved by its own offset. */
function scene(blocks: { x: number; y: number; dx?: number; dy?: number; seed?: number }[], scale = 1) {
  const design = image(400 * scale, 600 * scale), capture = image(400 * scale, 600 * scale);
  blocks.forEach(({ x, y, dx = 0, dy = 0, seed }, i) => {
    const [w, h] = [60 * scale, 16 * scale];
    paint(design, seed ?? i + 1, x * scale, y * scale, w, h);
    paint(capture, seed ?? i + 1, Math.round((x + dx) * scale), Math.round((y + dy) * scale), w, h);
  });
  return { design, capture };
}

const offsets = (found: ReturnType<typeof locate>) => found.map(f => f && [Math.round(f.dx * 10) / 10, Math.round(f.dy * 10) / 10]);

test('a block is found where it moved, on both axes and at any density', () => {
  for (const scale of [1, 2, 2.625, 3]) {
    for (const move of [0, 2, 4, 8, 40]) {
      const { design, capture } = scene([{ x: 40, y: 40, dy: move }, { x: 200, y: 120, dx: move }], scale);
      const found = locate(design, capture, [anchor(40, 40), anchor(200, 120, 60, 16, { axis: 'x' })], scale);
      const off = [found[0]!.dy - move, found[0]!.dx, found[1]!.dx - move, found[1]!.dy];
      assert.ok(off.every(o => Math.abs(o) <= 1 / scale), `scale ${scale}, move ${move}: ${off}`);
    }
  }
});

test('the search follows the offset of the neighbors, past its own window', () => {
  const blocks = [0, 1, 2, 3].map(i => ({ x: 40, y: 40 + i * 80, dy: i * 40 }));
  const { design, capture } = scene(blocks);
  assert.deepEqual(offsets(locate(design, capture, blocks.map(b => anchor(b.x, b.y)), 1)), [[0, 0], [0, 40], [0, 80], [0, 120]]);
});

test('equal blocks are each one in its place', () => {
  const blocks = [0, 1, 2, 3].map(i => ({ x: 40, y: 40 + i * 28, seed: 7 }));
  const { design, capture } = scene(blocks);
  assert.deepEqual(offsets(locate(design, capture, blocks.map(b => anchor(b.x, b.y)), 1)), [[0, 0], [0, 0], [0, 0], [0, 0]]);
});

test('a block that could be any of two equal ones is not found', () => {
  const { design } = scene([{ x: 40, y: 100 }]);
  const capture = image(400, 600);
  paint(capture, 1, 40, 70, 60, 16);
  paint(capture, 1, 40, 130, 60, 16);
  assert.deepEqual(locate(design, capture, [anchor(40, 100)], 1), [undefined]);
});

test('a block that is gone is not found in the place of an equal one', () => {
  const blocks = [0, 1, 2].map(i => ({ x: 40, y: 40 + i * 40, seed: 7 }));
  const { design } = scene(blocks);
  const capture = image(400, 600);
  for (const y of [40, 80]) paint(capture, 7, 40, y, 60, 16);
  assert.deepEqual(offsets(locate(design, capture, blocks.map(b => anchor(b.x, b.y)), 1)), [[0, 0], [0, 0], undefined]);
});

test('a flat layer, a different drawing and a layer out of the capture are not found', () => {
  const { design, capture } = scene([{ x: 40, y: 40 }]);
  paint(design, 5, 40, 200, 60, 16);
  paint(capture, 6, 40, 200, 60, 16);
  paint(design, 8, 40, 560, 60, 16);
  const cut: Gray = { width: 400, height: 500, data: capture.data.subarray(0, 400 * 500) };
  assert.deepEqual(locate(design, cut, [anchor(200, 300), anchor(40, 200), anchor(40, 560)], 1), [undefined, undefined, undefined]);
});

test('one side of a box that grew is found by the band of that side', () => {
  const design = image(400, 600), capture = image(400, 600);
  const card = (to: Gray, height: number) => {
    for (let y = 100; y < 100 + height; y++) to.data.fill(200, y * 400 + 20, y * 400 + 220);
  };
  card(design, 120);
  card(capture, 160);
  const box = { x: 20, y: 100, width: 200, height: 120 };
  const [top, bottom] = locate(design, capture, [{ box, axis: 'y', side: 'top' }, { box, axis: 'y', side: 'bottom' }], 1);
  assert.deepEqual(offsets([top, bottom]), [[0, 0], [0, 40]]);
});

test('a text with other letters is estimated by the center of its ink, on the vertical only', () => {
  const design = image(400, 600);
  paint(design, 1, 40, 100, 60, 16);
  const other = (y: number, height = 16) => {
    const capture = image(400, 600);
    paint(capture, 99, 40, y, 66, height);
    return locate(design, capture, [anchor(40, 100, 60, 16, { text: true })], 1)[0];
  };
  assert.deepEqual(other(103), { dx: 0, dy: 3, estimate: true });
  // Two lines in the place of one are other content, and there is no estimate of a horizontal offset.
  assert.equal(other(100, 32), undefined);
  assert.equal(locate(design, image(400, 600), [anchor(40, 100, 60, 16, { text: true })], 1)[0], undefined);
});

test('a text in a stack of lines of one height has no estimate', () => {
  const design = image(400, 600), capture = image(400, 600);
  paint(design, 1, 40, 100, 60, 16);
  paint(design, 2, 40, 134, 60, 16);
  paint(capture, 99, 40, 103, 60, 16);
  const texts = [100, 134].map(y => anchor(40, y, 60, 16, { text: true }));
  assert.deepEqual(locate(design, capture, texts, 1), [undefined, undefined]);
});
