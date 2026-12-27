/** Enough of PNG to change a capture that `render` wrote: 8 bits, not interlaced. Reads to RGBA. */
import { crc32, deflateSync, inflateSync } from 'node:zlib';

export interface Image { width: number; height: number; data: Buffer }

const SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');
const CHANNELS: Record<number, number> = { 2: 3, 3: 1, 6: 4 };

export function decode(png: Buffer): Image {
  const chunks: Record<string, Buffer[]> = {};
  for (let at = SIGNATURE.length; at < png.length; at += 12 + png.readUInt32BE(at)) {
    (chunks[png.toString('latin1', at + 4, at + 8)] ??= []).push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  }
  const header = chunks['IHDR']![0]!;
  const [width, height, type] = [header.readUInt32BE(0), header.readUInt32BE(4), header[9]!];
  const channels = CHANNELS[type];
  if (header[8] !== 8 || header[12] !== 0 || !channels) throw new Error('this test reads only 8-bit PNG without interlace');
  const raw = inflateSync(Buffer.concat(chunks['IDAT']!));
  const stride = width * channels;
  const rows = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? rows[y * stride + x - channels]! : 0;
      const up = y ? rows[(y - 1) * stride + x]! : 0;
      const corner = y && x >= channels ? rows[(y - 1) * stride + x - channels]! : 0;
      const [a, b, c] = [Math.abs(up - corner), Math.abs(left - corner), Math.abs(left + up - 2 * corner)];
      const predicted = [0, left, up, (left + up) >> 1, a <= b && a <= c ? left : b <= c ? up : corner][filter]!;
      rows[y * stride + x] = (raw[y * (stride + 1) + 1 + x]! + predicted) & 255;
    }
  }
  const data = Buffer.alloc(width * height * 4, 255);
  const [palette, alpha] = [chunks['PLTE']?.[0], chunks['tRNS']?.[0]];
  for (let i = 0; i < width * height; i++) {
    if (type !== 3) rows.copy(data, i * 4, i * channels, (i + 1) * channels);
    else {
      const color = rows[i]!;
      palette!.copy(data, i * 4, color * 3, color * 3 + 3);
      data[i * 4 + 3] = alpha?.[color] ?? 255;
    }
  }
  return { width, height, data };
}

function chunk(name: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length);
  out.write(name, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

export function encode({ width, height, data }: Image): Buffer {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) data.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  const header = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 6, 0, 0, 0]);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  return Buffer.concat([SIGNATURE, chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** A copy of the image with one block drawn `down` px lower. */
export function moveDown(image: Image, x: number, y: number, width: number, height: number, down: number): Image {
  const data = Buffer.from(image.data);
  for (let row = y; row < y + height; row++) {
    image.data.copy(data, ((row + down) * image.width + x) * 4, (row * image.width + x) * 4, (row * image.width + x + width) * 4);
  }
  return { ...image, data };
}

/** Another height: rows of one color go above, then rows leave or come at the bottom. */
export function resize({ width, data }: Image, above: number, height: number): Image {
  const bars = (rows: number) => Buffer.alloc(width * Math.max(rows, 0) * 4, 40);
  const all = Buffer.concat([bars(above), data, bars(height - above - data.length / (width * 4))]);
  return { width, height, data: all.subarray(0, width * height * 4) };
}

/** A copy of the image with one block moved. The place it leaves takes the color of its first pixel. */
export function move(image: Image, x: number, y: number, width: number, height: number, dx: number, dy: number): Image {
  const data = Buffer.from(image.data);
  const at = (column: number, row: number): number => (row * image.width + column) * 4;
  const background = image.data.subarray(at(x, y), at(x, y) + 4);
  for (let row = y; row < y + height; row++) data.fill(background, at(x, row), at(x + width, row));
  for (let row = y; row < y + height; row++) image.data.copy(data, at(x + dx, row + dy), at(x, row), at(x + width, row));
  return { ...image, data };
}
