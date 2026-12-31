/** Writes a .fig with only some nodes and what they use. The engine reads it in place of the whole file. */
import { closeSync, fstatSync, openSync, rmSync, writeFileSync } from 'node:fs';
import { crc32, inflateRawSync } from 'node:zlib';
import { compress, HEADER, inflate, isCanvas, isZstd, MAX_INFLATED, readCanvas, writeCanvas } from './canvas.ts';
import { cutMessage, type Kept } from './cut-message.ts';
import { bad, FigFormatError, TooLarge } from './error.ts';
import { parseSchema } from './kiwi.ts';
import { readAt, readZip, STORED, writeZip, type Entry } from './zip.ts';

/** `cut: false` means: use the whole file. */
export type CutResult = { cut: true; nodes: Kept; blobs: Kept } | { cut: false; reason: string; memory?: true };

const CANVAS = Buffer.from('canvas.fig');

/**
 * The size of `canvas.fig` from which a cut pays. Measured: at 110 kB the engine reads the whole file in 0.05 s and
 * 12 MB, less than the 0.15 s and 90 MB of the process of the cut. At 1 MB the cut takes half of the time and memory.
 */
export const WORTH_CUTTING = 750_000;

/** An old Figma saved the `canvas.fig` itself as the .fig, with no ZIP around it. */
function bareEntry(fd: number): Entry | undefined {
  const { size } = fstatSync(fd);
  if (size < HEADER || !isCanvas(readAt(fd, 0, HEADER))) return undefined;
  return { name: CANVAS, flags: 0, method: STORED, time: 0, crc: 0, compressed: size, size, at: 0 };
}

/** The bytes of `canvas.fig`, without a read of its content. Undefined when the file has none. */
export function canvasSize(file: string): number | undefined {
  let fd: number | undefined;
  try {
    fd = openSync(file, 'r');
    return (bareEntry(fd) ?? readZip(fd).find(e => e.name.equals(CANVAS)))?.size;
  } catch {
    // The engine says what is wrong with the file.
    return undefined;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** True when the engine would use more on the whole file than the cut and the engine on it. */
export const worthCutting = (file: string): boolean => (canvasSize(file) ?? 0) >= WORTH_CUTTING;

function content(fd: number, { at, compressed, method }: Entry, maxOutputLength: number): Buffer {
  if (compressed > maxOutputLength) throw new TooLarge('canvas.fig is too large to read');
  const data = readAt(fd, at, compressed);
  if (method === STORED) return data;
  try {
    return inflateRawSync(data, { maxOutputLength });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') throw new TooLarge('canvas.fig is too large to decompress');
    return bad('canvas.fig does not decompress');
  }
}

/** The new `canvas.fig`, or why there is none. Its own function, so that the old message can leave the memory. */
function cutCanvas(fd: number, entry: Entry, ids: string[], most: number): { data: Buffer; nodes: Kept; blobs: Kept } | string {
  const canvas = readCanvas(content(fd, entry, most));
  if (!canvas) return 'canvas.fig is of another format';
  const [schema, message, ...more] = canvas.chunks as [Buffer, Buffer, ...Buffer[]];
  const result = cutMessage(inflate(message, most), parseSchema(inflate(schema, most)), ids);
  if (!result.cut) return result.reason;
  const { nodes, blobs } = result;
  const data = writeCanvas({ header: canvas.header, chunks: [schema, compress(result.message, isZstd(message)), ...more] });
  return { data, nodes, blobs };
}

/**
 * Writes to `out` the file with the nodes of `ids`, which are node ids, `PAGES` or `VARIABLES`. `out` must not exist, and only
 * the person can read it: the caller creates its folder with `mkdtemp` and removes it. No part of the file takes more
 * than `most` bytes of memory when it is read.
 */
export function cutFile(file: string, ids: string[], out: string, most = MAX_INFLATED): CutResult {
  const fd = openSync(file, 'r');
  try {
    const bare = bareEntry(fd);
    const entries = bare ? [bare] : readZip(fd);
    const canvases = entries.filter(e => e.name.equals(CANVAS));
    if (canvases.length !== 1) return { cut: false, reason: 'the file has no single canvas.fig' };
    const [entry] = canvases as [Entry];
    const made = cutCanvas(fd, entry, ids, most);
    if (typeof made === 'string') return { cut: false, reason: made };
    const { data, nodes, blobs } = made;
    const target = openSync(out, 'wx', 0o600);
    let written = false;
    try {
      // In the format of the file: the engine finds the images of an old one only in that format.
      if (bare) writeFileSync(target, data);
      // `canvas.fig` is stored: its chunks are compressed already.
      else {
        writeZip(target, fd, entries.map(e => e !== entry ? e
          : { ...e, method: STORED, crc: crc32(data), compressed: data.length, size: data.length, data }));
      }
      written = true;
    } finally {
      closeSync(target);
      if (!written) rmSync(out, { force: true });
    }
    return { cut: true, nodes, blobs };
  } catch (error) {
    if (error instanceof FigFormatError) return { cut: false, reason: error.message, ...(error instanceof TooLarge && { memory: true }) };
    throw error;
  } finally {
    closeSync(fd);
  }
}
