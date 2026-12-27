/**
 * Reads PNG without interlace. It cuts rows from 8-bit RGB and RGBA, as screen captures are, and reads the
 * luminance of every other format of up to 8 bits, as the engine writes its images.
 */
import { crc32, deflateSync, inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');
/** Limits that no screen capture reaches. A damaged header must not make a large allocation. */
const MAX_SIDE = 32_768;
const MAX_PIXELS = 64_000_000;

const damaged = (what: string): Error => new Error(`the capture is a damaged PNG (${what}): take it again`);

function unsupported(found: string): Error {
  return new Error(`cannot crop: the capture is ${found}; save it as an 8-bit RGB or RGBA PNG without interlace`);
}

interface Chunks { header: Buffer; /** Chunks before the pixels, which can change how they are read. */ extra: Buffer[]; data: Buffer }

function assertSize(width: number, height: number, failure: string): void {
  if (!width || !height || width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) {
    throw new Error(`${failure}: the capture has a size of ${width}x${height}, which is not a screen size`);
  }
}

/** The rows of the image, each one with its filter byte, checked against the size of the header. */
function inflate(data: Buffer, length: number): Buffer {
  let raw: Buffer;
  try {
    raw = inflateSync(data, { maxOutputLength: length });
  } catch {
    throw damaged('the pixels cannot be read');
  }
  if (raw.length !== length) throw damaged('pixels are missing');
  return raw;
}

function readChunks(png: Buffer): Chunks {
  if (!png.subarray(0, SIGNATURE.length).equals(SIGNATURE)) throw new Error('the capture is not a PNG');
  let header: Buffer | undefined;
  const extra: Buffer[] = [];
  const data: Buffer[] = [];
  let ended = false;
  for (let at = SIGNATURE.length; at + 12 <= png.length;) {
    const end = at + 12 + png.readUInt32BE(at);
    if (end > png.length) throw damaged('it ends too soon');
    if (png.readUInt32BE(end - 4) !== crc32(png.subarray(at + 4, end - 4))) throw damaged('wrong checksum');
    const name = png.toString('latin1', at + 4, at + 8);
    ended = name === 'IEND';
    if (ended) break;
    if (name === 'IHDR') header = png.subarray(at + 8, end - 4);
    else if (name === 'IDAT') data.push(png.subarray(at + 8, end - 4));
    else if (!data.length) extra.push(png.subarray(at, end));
    at = end;
  }
  if (!ended) throw damaged('it ends too soon');
  if (header?.length !== 13 || !data.length) throw damaged('no header or no pixels');
  return { header, extra, data: Buffer.concat(data) };
}

/** Undoes the filter of one row, in place. `up` is the row above, already without filter. */
function unfilter(filter: number, row: Buffer, up: Buffer, channels: number): void {
  if (filter > 4) throw damaged('unknown filter');
  if (filter === 0) return;
  for (let x = 0; x < row.length; x++) {
    const left = x >= channels ? row[x - channels]! : 0;
    const above = up[x]!;
    let predicted = filter === 1 ? left : filter === 2 ? above : (left + above) >> 1;
    if (filter === 4) {
      const corner = x >= channels ? up[x - channels]! : 0;
      const [a, b, c] = [Math.abs(above - corner), Math.abs(left - corner), Math.abs(left + above - 2 * corner)];
      predicted = a <= b && a <= c ? left : b <= c ? above : corner;
    }
    row[x] = (row[x]! + predicted) & 255;
  }
}

function chunk(name: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length);
  out.write(name, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/** Returns a new PNG without `top` rows at the top and `bottom` rows at the bottom. */
export function cropPng(png: Buffer, top: number, bottom: number): Buffer {
  const { header, extra, data } = readChunks(png);
  const [width, height] = [header.readUInt32BE(0), header.readUInt32BE(4)];
  const [depth, type, interlace] = [header[8], header[9], header[12]];
  if (depth !== 8) throw unsupported(`${depth}-bit`);
  if (type !== 2 && type !== 6) throw unsupported(type === 3 ? 'palette' : 'grayscale');
  if (interlace !== 0) throw unsupported('interlaced');
  assertSize(width, height, 'cannot crop');
  if (top + bottom >= height) throw new Error(`cannot crop ${top + bottom} px: the capture is only ${height} px high`);

  const channels = type === 2 ? 3 : 4;
  const stride = width * channels;
  const raw = inflate(data, (stride + 1) * height);

  const kept = height - top - bottom;
  const out = Buffer.alloc((stride + 1) * kept); // Each row starts with 0: no filter.
  let up: Buffer = Buffer.alloc(stride);
  // A filter uses the row above, so the rows that leave at the top are read too.
  for (let y = 0; y < top + kept; y++) {
    const start = y * (stride + 1);
    const row = raw.subarray(start + 1, start + 1 + stride);
    unfilter(raw[start]!, row, up, channels);
    if (y >= top) row.copy(out, (y - top) * (stride + 1) + 1);
    up = row;
  }

  const cropped = Buffer.from(header);
  cropped.writeUInt32BE(kept, 4);
  return Buffer.concat([SIGNATURE, chunk('IHDR', cropped), ...extra, chunk('IDAT', deflateSync(out, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
}

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/** Bits of each sample that PNG allows for a color type, up to 8. */
const DEPTHS: Record<number, number[]> = { 0: [1, 2, 4, 8], 2: [8], 3: [1, 2, 4, 8], 4: [8], 6: [8] };

/** The content of a chunk that comes before the pixels. */
function find(extra: Buffer[], name: string): Buffer | undefined {
  return extra.find(c => c.toString('latin1', 4, 8) === name)?.subarray(8, -4);
}

const luminance = (r: number, g: number, b: number): number => (r * 299 + g * 587 + b * 114) / 1000;

/** One luminance byte for each pixel. A transparent pixel shows the white below it. */
export function readGray(png: Buffer): { width: number; height: number; data: Uint8Array } {
  const { header, extra, data } = readChunks(png);
  const [width, height] = [header.readUInt32BE(0), header.readUInt32BE(4)];
  const [depth, type, interlace] = [header[8]!, header[9]!, header[12]];
  const channels = CHANNELS[type];
  if (!channels || !DEPTHS[type]!.includes(depth) || interlace !== 0) {
    throw new Error('cannot read this PNG: save it as an 8-bit RGB or RGBA PNG without interlace');
  }
  assertSize(width, height, 'cannot read');
  const stride = Math.ceil(width * channels * depth / 8);
  const raw = inflate(data, (stride + 1) * height);
  const palette = find(extra, 'PLTE'), clear = find(extra, 'tRNS');
  if (type === 3 && (!palette || palette.length % 3)) throw damaged('no palette');
  // The one gray or color that a PNG without alpha shows as transparent, as samples of 16 bits.
  if (clear && (type === 0 || type === 2) && clear.length < channels * 2) throw damaged('a transparency that is too short');
  const key = clear && (type === 0 || type === 2) ? Array.from({ length: channels }, (_, i) => clear.readUInt16BE(i * 2)) : undefined;
  const out = new Uint8Array(width * height);
  const full = (1 << depth) - 1;
  let up: Buffer = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const start = y * (stride + 1);
    const row = raw.subarray(start + 1, start + 1 + stride);
    unfilter(raw[start]!, row, up, Math.ceil(channels * depth / 8));
    up = row;
    for (let x = 0; x < width; x++) {
      const at = x * channels;
      const sample = depth === 8 ? row[at]! : (row[(x * depth) >> 3]! >> (8 - depth - (x * depth) % 8)) & full;
      let gray: number, alpha = 255;
      if (type === 3) {
        if (sample * 3 >= palette!.length) throw damaged('a color is out of the palette');
        gray = luminance(palette![sample * 3]!, palette![sample * 3 + 1]!, palette![sample * 3 + 2]!);
        alpha = clear?.[sample] ?? 255;
      } else if (type === 0 || type === 4) {
        gray = sample * 255 / full;
        if (type === 4) alpha = row[at + 1]!;
        else if (key && sample === key[0]) alpha = 0;
      } else {
        const green = row[at + 1]!, blue = row[at + 2]!;
        gray = luminance(sample, green, blue);
        if (type === 6) alpha = row[at + 3]!;
        else if (key && sample === key[0] && green === key[1] && blue === key[2]) alpha = 0;
      }
      out[y * width + x] = Math.round((gray * alpha + 255 * (255 - alpha)) / 255);
    }
  }
  return { width, height, data: out };
}
