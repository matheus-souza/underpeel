/** Cuts rows from a PNG. Reads 8-bit RGB and RGBA without interlace, as screen captures are. */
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
  if (!width || !height || width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) {
    throw new Error(`cannot crop: the capture has a size of ${width}x${height}, which is not a screen size`);
  }
  if (top + bottom >= height) throw new Error(`cannot crop ${top + bottom} px: the capture is only ${height} px high`);

  const channels = type === 2 ? 3 : 4;
  const stride = width * channels;
  const length = (stride + 1) * height;
  let raw: Buffer;
  try {
    raw = inflateSync(data, { maxOutputLength: length });
  } catch {
    throw damaged('the pixels cannot be read');
  }
  if (raw.length !== length) throw damaged('pixels are missing');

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
