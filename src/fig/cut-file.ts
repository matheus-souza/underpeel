/** Writes a .fig with only some nodes and what they use. The engine reads it in place of the whole file. */
import { closeSync, openSync, rmSync } from 'node:fs';
import { crc32, inflateRawSync } from 'node:zlib';
import { parseLink } from '../target.ts';
import { compress, inflate, isZstd, MAX_INFLATED, readCanvas, writeCanvas } from './canvas.ts';
import { cutMessage, NODE_ID, type Kept } from './cut-message.ts';
import { bad, FigFormatError } from './error.ts';
import { parseSchema } from './kiwi.ts';
import { readAt, readZip, STORED, writeZip, type Entry } from './zip.ts';

/** `cut: false` means: use the whole file. */
export type CutResult = { cut: true; nodes: Kept; blobs: Kept } | { cut: false; reason: string };

const CANVAS = Buffer.from('canvas.fig');

function content(fd: number, { at, compressed, method }: Entry): Buffer {
  const data = readAt(fd, at, compressed);
  if (method === STORED) return data;
  try {
    return inflateRawSync(data, { maxOutputLength: MAX_INFLATED });
  } catch {
    return bad('canvas.fig does not decompress, or it is too large');
  }
}

/** The new `canvas.fig`, or why there is none. Its own function, so that the old message can leave the memory. */
function cutCanvas(fd: number, entry: Entry, ids: string[]): { data: Buffer; nodes: Kept; blobs: Kept } | string {
  const canvas = readCanvas(content(fd, entry));
  if (!canvas) return 'canvas.fig is of another format';
  const [schema, message, ...more] = canvas.chunks as [Buffer, Buffer, ...Buffer[]];
  const result = cutMessage(inflate(message), parseSchema(inflate(schema)), ids);
  if (!result.cut) return result.reason;
  const { nodes, blobs } = result;
  const data = writeCanvas({ header: canvas.header, chunks: [schema, compress(result.message, isZstd(message)), ...more] });
  return { data, nodes, blobs };
}

/** The id of a node argument: an id, or the `node-id` of a Figma link. */
function idOf(argument: string): string {
  if (NODE_ID.test(argument)) return argument;
  try {
    return parseLink(argument).node ?? argument;
  } catch {
    return argument;
  }
}

/**
 * Writes to `out` the file with the nodes of `ids`, which are node ids or Figma links. `out` must not exist, and only
 * the person can read it: the caller creates its folder with `mkdtemp` and removes it.
 */
export function cutFile(file: string, ids: string[], out: string): CutResult {
  const fd = openSync(file, 'r');
  try {
    const entries = readZip(fd);
    const canvases = entries.filter(e => e.name.equals(CANVAS));
    if (canvases.length !== 1) return { cut: false, reason: 'the file has no single canvas.fig' };
    const [entry] = canvases as [Entry];
    const made = cutCanvas(fd, entry, ids.map(idOf));
    if (typeof made === 'string') return { cut: false, reason: made };
    const { data, nodes, blobs } = made;
    const target = openSync(out, 'wx', 0o600);
    let written = false;
    try {
      // `canvas.fig` is stored: its chunks are compressed already.
      writeZip(target, fd, entries.map(e => e !== entry ? e
        : { ...e, method: STORED, crc: crc32(data), compressed: data.length, size: data.length, data }));
      written = true;
    } finally {
      closeSync(target);
      if (!written) rmSync(out, { force: true });
    }
    return { cut: true, nodes, blobs };
  } catch (error) {
    if (error instanceof FigFormatError) return { cut: false, reason: error.message };
    throw error;
  } finally {
    closeSync(fd);
  }
}
