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
      const { design, capture } = scene([{ x: 40, y: 40, dy: move }, { x: 160, y: 40, dy: move }, { x: 200, y: 200, dx: move }, { x: 200, y: 240, dx: move }], scale);
      const found = locate(design, capture, [anchor(40, 40), anchor(160, 40), anchor(200, 200, 60, 16, { axis: 'x' }), anchor(200, 240, 60, 16, { axis: 'x' })], scale);
      assert.ok(found.every(Boolean), `scale ${scale}, move ${move}: ${JSON.stringify(found)}`);
      const off = [found[0]!.dy - move, found[1]!.dy - move, found[2]!.dx - move, found[3]!.dx - move, found[0]!.dx, found[2]!.dy];
      assert.ok(off.every(o => Math.abs(o) <= 1 / scale), `scale ${scale}, move ${move}: ${off}`);
    }
  }
});

test('the search follows the offset of the neighbors, past its own window', () => {
  const blocks = [0, 1, 2, 3, 4, 5].map(i => ({ x: 40, y: 40 + i * 80, dy: Math.floor(i / 2) * 40 }));
  const { design, capture } = scene(blocks);
  assert.deepEqual(offsets(locate(design, capture, blocks.map(b => anchor(b.x, b.y)), 1)), [[0, 0], [0, 0], [0, 40], [0, 40], [0, 80], [0, 80]]);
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
  // What comes below moved with the bottom of the card.
  paint(design, 2, 40, 260, 60, 16);
  paint(capture, 2, 40, 300, 60, 16);
  const box = { x: 20, y: 100, width: 200, height: 120 };
  const found = locate(design, capture, [{ box, axis: 'y', side: 'top' }, { box, axis: 'y', side: 'bottom' }, anchor(40, 260)], 1);
  assert.deepEqual(offsets(found), [[0, 0], [0, 40], [0, 40]]);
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

test('a drawing that fits its own design moved along the axis says nothing about that axis', () => {
  const design = image(400, 600);
  // Two vertical rules: the band of this side looks the same at every height.
  for (let y = 196; y < 306; y++) for (const x of [40, 45]) design.data[y * 400 + x] = 120;
  const box = { x: 40, y: 200, width: 40, height: 100 };
  const sides: Anchor[] = [{ box, axis: 'y', side: 'left' }, { box, axis: 'y', side: 'top' }];
  assert.deepEqual(locate(design, design, sides, 1), [undefined, undefined]);
});

test('a jump far from the neighbors counts only when another layer agrees', () => {
  const { design } = scene([{ x: 40, y: 200 }, { x: 40, y: 300 }]);
  const moved = (rows: [seed: number, y: number][]) => {
    const capture = image(400, 600);
    for (const [seed, y] of rows) paint(capture, seed, 40, y, 60, 16);
    return offsets(locate(design, capture, [anchor(40, 200), anchor(40, 300)], 1));
  };
  // One drawing 46 px away can be a similar one: alone, it is not a measure.
  assert.deepEqual(moved([[1, 154], [2, 300]]), [undefined, [0, 0]]);
  assert.deepEqual(moved([[1, 240], [2, 340]]), [[0, 40], [0, 40]]);
  // A small move needs no second layer.
  assert.deepEqual(moved([[1, 192], [2, 300]]), [[0, -8], [0, 0]]);
});

test('the two sides of one layer confirm a jump', () => {
  const design = image(400, 600), capture = image(400, 600);
  paint(design, 3, 40, 200, 60, 60);
  paint(capture, 3, 40, 240, 60, 60);
  const box = { x: 40, y: 200, width: 60, height: 60 };
  const sides: Anchor[] = [{ box, axis: 'y', side: 'top' }, { box, axis: 'y', side: 'bottom' }];
  assert.deepEqual(offsets(locate(design, capture, sides, 1)), [[0, 40], [0, 40]]);
});

/** Black letters in a 60x16 box; `other` of the 120 cells differ, which lowers the score. */
function letters(to: Gray, x: number, y: number, other = 0): void {
  for (let cell = 0; cell < 120; cell++) {
    const dark = (cell * 37 + (cell >> 3)) % 5 < 2;
    if (dark !== cell < other) for (let dy = 0; dy < 4; dy++) to.data.fill(0, (y + 4 * (cell % 4) + dy) * to.width + x + 2 * (cell >> 2), (y + 4 * (cell % 4) + dy) * to.width + x + 2 * (cell >> 2) + 2);
  }
}

test('a text that only fits roughly is an estimate', () => {
  const design = image(400, 600), same = image(400, 600), rough = image(400, 600);
  letters(design, 40, 100);
  letters(same, 40, 103);
  letters(rough, 40, 103, 8);
  const of = (capture: Gray) => locate(design, capture, [anchor(40, 100, 60, 16, { text: true })], 1)[0];
  assert.equal(of(same)!.estimate, undefined);
  assert.deepEqual([of(rough)!.dy, of(rough)!.estimate], [3, true]);
});

test('the better fit keeps a place that two layers claim', () => {
  const design = image(400, 600), capture = image(400, 600);
  letters(design, 40, 100);
  letters(design, 40, 116, 8);
  // The first line is gone, and the second one took its place.
  letters(capture, 40, 100, 8);
  const texts = [100, 116].map(y => anchor(40, y, 60, 16, { text: true }));
  assert.deepEqual(offsets(locate(design, capture, texts, 1)), [undefined, [0, -16]]);
});

test('a side band without a visible edge is not a measure: it shows what is behind or inside the box', () => {
  const design = image(400, 600), capture = image(400, 600);
  // A picture that goes on past the box, which draws nothing itself.
  for (const to of [design, capture]) paint(to, 4, 20, 180, 120, 100);
  const box = { x: 40, y: 200, width: 60, height: 40 };
  assert.deepEqual(locate(design, capture, [{ box, axis: 'y', side: 'bottom' }], 1), [undefined]);
});

test('a side on the border of the image has nothing outside to show its edge', () => {
  const design = image(400, 600), capture = image(400, 600);
  // Something inside the box, near its top, moves down: the box itself starts at the border.
  paint(design, 7, 0, 1, 400, 20);
  paint(capture, 7, 0, 5, 400, 20);
  const box = { x: 0, y: 0, width: 400, height: 80 };
  assert.deepEqual(locate(design, capture, [{ box, axis: 'y', side: 'top' }], 1), [undefined]);
});

test('a paragraph with a line less has no estimate: its center moved half a line', () => {
  const design = image(400, 600), capture = image(400, 600);
  // 10 lines of 12 px in the design, 9 in the capture, in other letters.
  for (let line = 0; line < 10; line++) paint(design, 7 + line, 40, 100 + 24 * line, 200, 12);
  for (let line = 0; line < 9; line++) paint(capture, 40 + line, 40, 100 + 24 * line, 200, 12);
  const box = { x: 40, y: 98, width: 220, height: 240 };
  assert.deepEqual(locate(design, capture, [{ box, axis: 'y', text: true }], 1), [undefined]);
});

test('two layers with one drawing do not confirm each other: they can find the same wrong jump', () => {
  const design = image(400, 600), capture = image(400, 600);
  for (const x of [40, 180]) {
    paint(design, 5, x, 200, 60, 16);
    paint(capture, 5, x, 240, 60, 16);
  }
  assert.deepEqual(locate(design, capture, [anchor(40, 200), anchor(180, 200)], 1), [undefined, undefined]);
});

test('the opposite sides of one box confirm a jump, even with one drawing', () => {
  const design = image(400, 600), capture = image(400, 600);
  for (const y of [200, 388]) {
    paint(design, 3, 40, y, 60, 12);
    paint(capture, 3, 40, y + 40, 60, 12);
  }
  const box = () => ({ x: 40, y: 200, width: 60, height: 200 });
  const sides: Anchor[] = [{ box: box(), axis: 'y', side: 'top' }, { box: box(), axis: 'y', side: 'bottom' }];
  assert.deepEqual(offsets(locate(design, capture, sides, 1)), [[0, 40], [0, 40]]);
});

test('far from its place in the design, a fit that only comes near the offset of a neighbor needs another layer', () => {
  const { design } = scene([{ x: 40, y: 200 }, { x: 40, y: 300 }]);
  const capture = image(400, 600);
  paint(capture, 1, 40, 208, 60, 16);
  paint(capture, 2, 40, 320, 60, 16);
  // 20 px is 12 px from the offset of the neighbor, but not that offset.
  assert.deepEqual(offsets(locate(design, capture, [anchor(40, 200), anchor(40, 300)], 1)), [[0, 8], undefined]);
});
