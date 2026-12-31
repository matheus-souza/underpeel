/** The image files that a .fig keeps. The name of an image is the SHA-1 of its content. */
import { createHash } from 'node:crypto';
import { closeSync, fstatSync, openSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { HEADER, inflate, isCanvas, readCanvas } from './canvas.ts';
import { bad } from './error.ts';
import { BYTE, fieldOf, parseSchema, Reader, Walker, type Field, type Sink } from './kiwi.ts';
import { readAt, readZip, STORED } from './zip.ts';

/** Larger than any image that Figma takes. A small entry can ask for much more memory. */
export const MAX_IMAGE = 256 * 1024 ** 2;

/** Runs `use` for the bytes of each list of bytes. */
const bytesTo = (reader: Reader, use: (data: Buffer, field: Field) => void, over?: Sink['field']): Sink => ({
  guid: () => {},
  key: () => {},
  blob: () => {},
  field: (field, of, depth) => {
    if (over?.(field, of, depth)) return true;
    if (field.type !== BYTE || !field.array) return false;
    const length = reader.count(), start = reader.at;
    reader.skip(length);
    use(reader.buffer.subarray(start, reader.at), field);
    return true;
  },
});

/**
 * The original images of an old .fig, by their hash. It has no ZIP: each image is a blob, with no name. A fill has its
 * original in `image`, and a reduced copy in `imageThumbnail`. The file can have only the copy, which is not given.
 */
function oldImages(canvas: Buffer): Map<string, Buffer> {
  const [first, second] = readCanvas(canvas)!.chunks as [Buffer, Buffer];
  const schema = parseSchema(inflate(first));
  const message = schema.find(d => d.name === 'Message') ?? bad('the schema has no message');
  const reader = new Reader(inflate(second));
  const walker = new Walker(schema);
  const originals = new Set<string>(), blobs = new Map<string, Buffer>();
  const inImage = bytesTo(reader, (data, { name }) => { if (name === 'hash') originals.add(data.toString('hex')); });
  const inNodes = bytesTo(reader, () => {}, (field, _, depth) => {
    if (field.name !== 'image') return false;
    walker.field(reader, field, inImage, depth);
    return true;
  });
  const inBlobs = bytesTo(reader, data => { blobs.set(createHash('sha1').update(data).digest('hex'), data); });
  for (let id = reader.uint(); id; id = reader.uint()) {
    const field = fieldOf(message, id);
    walker.field(reader, field, field.name === 'blobs' ? inBlobs : inNodes);
  }
  return new Map([...blobs].filter(([hash]) => originals.has(hash)));
}

function content(ref: string, data: Buffer): Buffer {
  try {
    return inflateRawSync(data, { maxOutputLength: MAX_IMAGE });
  } catch (cause) {
    throw new Error(`the image ${ref.slice(0, 12)} is damaged in the .fig.\nSave a new local copy (in Figma, File > Save local copy).`, { cause });
  }
}

/** Gives to `use` the content of each image of `refs` that the file has, one at a time. Without it, the image is too large. */
export function eachImage(file: string, refs: Set<string>, use: (ref: string, data?: Buffer) => void): void {
  const fd = openSync(file, 'r');
  try {
    const { size: whole } = fstatSync(fd);
    if (isCanvas(readAt(fd, 0, Math.min(HEADER, whole)))) {
      for (const [ref, data] of oldImages(readAt(fd, 0, whole))) {
        if (refs.has(ref)) use(ref, data.length > MAX_IMAGE ? undefined : data);
      }
      return;
    }
    for (const { name, method, at, compressed, size } of readZip(fd)) {
      const [, ref] = /^images\/([0-9a-f]{40})$/.exec(name.toString('latin1')) ?? [];
      if (ref === undefined || !refs.has(ref)) continue;
      if (Math.max(size, compressed) > MAX_IMAGE) {
        use(ref);
        continue;
      }
      const data = readAt(fd, at, compressed);
      use(ref, method === STORED ? data : content(ref, data));
    }
  } finally {
    closeSync(fd);
  }
}

export interface Kind { type: 'png' | 'jpg' | 'gif' | 'webp'; width: number; height: number }

/** A JPEG has its size in the frame header, after segments of any size. */
function jpeg(data: Buffer): Kind | undefined {
  for (let at = 2; at + 9 <= data.length && data[at] === 0xff;) {
    const marker = data[at + 1]!;
    // Fill bytes can come before a marker.
    if (marker === 0xff) at++;
    else if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { type: 'jpg', width: data.readUInt16BE(at + 7), height: data.readUInt16BE(at + 5) };
    } else at += 2 + data.readUInt16BE(at + 2);
  }
  return undefined;
}

function webp(data: Buffer): Kind | undefined {
  const chunk = data.toString('latin1', 12, 16);
  if (chunk === 'VP8X') return { type: 'webp', width: data.readUIntLE(24, 3) + 1, height: data.readUIntLE(27, 3) + 1 };
  if (chunk === 'VP8 ') return { type: 'webp', width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff };
  if (chunk !== 'VP8L') return undefined;
  const bits = data.readUInt32LE(21);
  return { type: 'webp', width: (bits & 0x3fff) + 1, height: (bits >>> 14 & 0x3fff) + 1 };
}

/** The format and the size, from the first bytes. Undefined for a format that Figma does not take. */
export function kindOf(data: Buffer): Kind | undefined {
  if (data.length < 30) return undefined;
  const start = data.toString('latin1', 0, 12);
  if (start.startsWith('\x89PNG\r\n\x1a\n')) return { type: 'png', width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  if (start.startsWith('GIF8')) return { type: 'gif', width: data.readUInt16LE(6), height: data.readUInt16LE(8) };
  if (start.startsWith('RIFF') && start.endsWith('WEBP')) return webp(data);
  return start.startsWith('\xff\xd8\xff') ? jpeg(data) : undefined;
}
