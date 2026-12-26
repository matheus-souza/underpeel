import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { cropPng, readGray } from '../src/png.ts';

const SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');

function chunk(name: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length);
  out.write(name, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

interface Header { width?: number; height?: number; depth?: number; type?: number; interlace?: number; rows?: Buffer; extra?: Buffer[] }
function png({ width = 1, height = 1, depth = 8, type = 2, interlace = 0, rows = Buffer.alloc(4), extra = [] }: Header = {}): Buffer {
  const header = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, depth, type, 0, 0, interlace]);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  return Buffer.concat([SIGNATURE, chunk('IHDR', header), ...extra, chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

/** Five rows of 2 px, one for each PNG filter. */
function filtered(channels: number): { pixels: number[][]; rows: Buffer } {
  const pixels = Array.from({ length: 5 }, (_, y) => Array.from({ length: 2 * channels }, (__, x) => (y * 71 + x * 37) % 256));
  const rows = pixels.map((row, filter) => [filter, ...row.map((value, x) => {
    const left = row[x - channels] ?? 0;
    const up = pixels[filter - 1]?.[x] ?? 0;
    const corner = pixels[filter - 1]?.[x - channels] ?? 0;
    const [a, b, c] = [Math.abs(up - corner), Math.abs(left - corner), Math.abs(left + up - 2 * corner)];
    const paeth = a <= b && a <= c ? left : b <= c ? up : corner;
    return (value - [0, left, up, (left + up) >> 1, paeth][filter]! + 256) % 256;
  })]);
  return { pixels, rows: Buffer.from(rows.flat()) };
}

/** The pixel rows of a PNG that `cropPng` wrote, which has no filter. */
function read(out: Buffer): { width: number; height: number; names: string[]; rows: number[][] } {
  const chunks: [string, Buffer][] = [];
  for (let at = 8; at < out.length; at += 12 + out.readUInt32BE(at)) {
    chunks.push([out.toString('latin1', at + 4, at + 8), out.subarray(at + 8, at + 8 + out.readUInt32BE(at))]);
  }
  const header = chunks[0]![1];
  const [width, height] = [header.readUInt32BE(0), header.readUInt32BE(4)];
  const raw = inflateSync(Buffer.concat(chunks.filter(c => c[0] === 'IDAT').map(c => c[1])));
  const length = raw.length / height;
  const rows = Array.from({ length: height }, (_, y) => [...raw.subarray(y * length + 1, (y + 1) * length)]);
  return { width, height, names: chunks.map(c => c[0]), rows };
}

test('cuts rows from the top and the bottom of RGB and RGBA, with every filter', () => {
  for (const [type, channels] of [[2, 3], [6, 4]] as const) {
    const { pixels, rows } = filtered(channels);
    const out = read(cropPng(png({ width: 2, height: 5, type, rows }), 2, 1));
    assert.deepEqual([out.width, out.height, out.rows], [2, 2, pixels.slice(2, 4)]);
    assert.deepEqual(read(cropPng(png({ width: 2, height: 5, type, rows }), 0, 0)).rows, pixels);
  }
});

test('keeps the chunks that change how the colors are read', () => {
  const out = read(cropPng(png({ height: 2, rows: Buffer.alloc(8), extra: [chunk('sRGB', Buffer.from([0]))] }), 1, 0));
  assert.deepEqual(out.names, ['IHDR', 'sRGB', 'IDAT', 'IEND']);
});

test('a format that it does not read is an error that says what to do', () => {
  for (const [header, found] of [[{ depth: 16 }, '16-bit'], [{ type: 3 }, 'palette'], [{ type: 0 }, 'grayscale'], [{ interlace: 1 }, 'interlaced']] as const) {
    assert.throws(() => cropPng(png(header), 0, 0), new RegExp(`is ${found}.*save it as an 8-bit RGB or RGBA PNG without interlace`));
  }
});

test('a damaged file is an error, before any large allocation', () => {
  assert.throws(() => cropPng(Buffer.from('not a png'), 0, 0), /not a PNG/);
  for (const size of [{ width: 0 }, { width: 100_000 }, { width: 20_000, height: 20_000 }]) {
    assert.throws(() => cropPng(png(size), 0, 0), /size/);
  }
  const whole = png();
  for (const broken of [whole.subarray(0, 20), whole.subarray(0, whole.length - 16), png({ height: 2 }),
    png({ rows: Buffer.alloc(100) }), png({ rows: Buffer.from([9, 0, 0, 0]) }),
    Buffer.concat([SIGNATURE, chunk('IDAT', Buffer.alloc(13))])]) {
    assert.throws(() => cropPng(broken, 0, 0), /damaged PNG/);
  }
});

test('a wrong checksum or a missing end is a damaged file', () => {
  const whole = png();
  const flipped = Buffer.from(whole);
  flipped[29]! ^= 1; // The checksum of the header.
  for (const broken of [flipped, whole.subarray(0, whole.length - 12)]) assert.throws(() => cropPng(broken, 0, 0), /damaged PNG/);
});

test('a crop that leaves no row is an error', () => {
  assert.throws(() => cropPng(png({ height: 2, rows: Buffer.alloc(8) }), 1, 1), /2 px.*only 2 px high/);
});

const gray = (header: Header): number[] => [...readGray(png(header)).data];

test('reads the luminance of RGB and RGBA, over white', () => {
  assert.deepEqual(gray({ width: 2, rows: Buffer.from([0, 255, 0, 0, 0, 0, 255]) }), [76, 29]);
  assert.deepEqual(gray({ width: 2, type: 6, rows: Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 255]) }), [255, 0]);
  const { pixels, rows } = filtered(4);
  assert.equal(readGray(png({ width: 2, height: 5, type: 6, rows })).data.length, pixels.length * 2);
});

test('reads palette with transparency and gray, at the depths that the engine writes', () => {
  const palette = chunk('PLTE', Buffer.from([0, 0, 0, 255, 0, 0]));
  assert.deepEqual(gray({ width: 2, type: 3, rows: Buffer.from([0, 0, 1]), extra: [palette, chunk('tRNS', Buffer.from([0]))] }), [255, 76]);
  assert.deepEqual(gray({ width: 3, depth: 1, type: 3, rows: Buffer.from([0, 0b01000000]), extra: [palette] }), [0, 76, 0]);
  assert.deepEqual(gray({ width: 2, depth: 4, type: 0, rows: Buffer.from([0, 0x0f]) }), [0, 255]);
  assert.deepEqual(gray({ width: 2, type: 0, rows: Buffer.from([0, 0, 9]), extra: [chunk('tRNS', Buffer.from([0, 0]))] }), [255, 9]);
  assert.deepEqual(gray({ type: 2, rows: Buffer.from([0, 1, 2, 3]), extra: [chunk('tRNS', Buffer.from([0, 1, 0, 2, 0, 3]))] }), [255]);
  assert.deepEqual(gray({ type: 4, rows: Buffer.from([0, 0, 127]) }), [128]);
});

test('a file that the luminance reader cannot trust is an error', () => {
  for (const header of [{ depth: 16 }, { interlace: 1 }, { type: 5 }, { depth: 4 }]) assert.throws(() => gray(header), /cannot read this PNG/);
  assert.throws(() => gray({ type: 3, rows: Buffer.from([0, 0]) }), /damaged PNG \(no palette\)/);
  assert.throws(() => gray({ type: 3, rows: Buffer.from([0, 4]), extra: [chunk('PLTE', Buffer.from([0, 0, 0]))] }), /out of the palette/);
  for (const type of [0, 2]) {
    assert.throws(() => gray({ type, rows: Buffer.alloc(type ? 4 : 2), extra: [chunk('tRNS', Buffer.from([0]))] }), /damaged PNG \(a transparency/);
  }
  assert.throws(() => gray({ width: 100_000 }), /cannot read: the capture has a size/);
  assert.throws(() => gray({ rows: Buffer.alloc(2) }), /damaged PNG/);
});
