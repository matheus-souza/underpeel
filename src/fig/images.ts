/** The image files that a .fig keeps: each one under the hash of its content. */
import { closeSync, fstatSync, openSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { HEADER, isCanvas } from './canvas.ts';
import { readAt, readZip, STORED, type Entry } from './zip.ts';

/** Larger than any image that Figma takes. A small entry can ask for much more memory. */
export const MAX_IMAGE = 256 * 1024 ** 2;

/** An old .fig has no ZIP, and keeps no image file. Another file that is not a ZIP is an error: its images are not known. */
const entriesOf = (fd: number): Entry[] => isCanvas(readAt(fd, 0, Math.min(HEADER, fstatSync(fd).size))) ? [] : readZip(fd);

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
    for (const { name, method, at, compressed, size } of entriesOf(fd)) {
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
