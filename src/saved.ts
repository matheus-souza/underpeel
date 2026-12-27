/** When the local copy was saved. A .fig is a ZIP, and its meta.json can say it: the engine does not (ADR 0001). */
import { open, stat, type FileHandle } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';

export interface Saved { date: string; source: 'meta.json' | 'file date' }

/** Larger sizes are not those of a .fig: nothing more is read. */
const MAX_DIRECTORY = 16 * 1024 * 1024;
const MAX_META = 1024 * 1024;
/** The end record of a ZIP, with the longest comment. */
const TAIL = 22 + 0xffff;

async function read(file: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await file.read(buffer, 0, length, position);
  return buffer.subarray(0, bytesRead);
}

/** The text of one entry of a ZIP, or undefined. */
async function entry(file: FileHandle, name: string): Promise<string | undefined> {
  const { size } = await file.stat();
  const tail = await read(file, Math.max(0, size - TAIL), Math.min(size, TAIL));
  const end = tail.lastIndexOf('PK\u0005\u0006');
  if (end < 0) return undefined;
  const length = tail.readUInt32LE(end + 12);
  if (length > MAX_DIRECTORY) return undefined;
  const directory = await read(file, tail.readUInt32LE(end + 16), length);
  for (let at = 0; at + 46 <= directory.length;) {
    const named = directory.readUInt16LE(at + 28);
    if (directory.toString('utf8', at + 46, at + 46 + named) === name) {
      const method = directory.readUInt16LE(at + 10), packed = directory.readUInt32LE(at + 20);
      const local = directory.readUInt32LE(at + 42);
      if (packed > MAX_META || (method !== 0 && method !== 8)) return undefined;
      const header = await read(file, local, 30);
      const data = await read(file, local + 30 + header.readUInt16LE(26) + header.readUInt16LE(28), packed);
      return (method ? inflateRawSync(data, { maxOutputLength: MAX_META }) : data).toString();
    }
    at += 46 + named + directory.readUInt16LE(at + 30) + directory.readUInt16LE(at + 32);
  }
  return undefined;
}

/** The export date that the .fig has, or else the date of the file. Undefined when there is no file to look at. */
export async function savedOn(path: string): Promise<Saved | undefined> {
  try {
    const file = await open(path);
    try {
      const meta = JSON.parse(await entry(file, 'meta.json') ?? '{}') as { exported_at?: unknown };
      // The text comes from the file: only the date passes.
      const date = /^\d{4}-\d{2}-\d{2}(?=T|$)/.exec(String(meta.exported_at))?.[0];
      // `2026-02-30` parses too, as another day.
      if (date && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().startsWith(date)) return { date, source: 'meta.json' };
    } finally {
      await file.close();
    }
  } catch {
    // Not a ZIP, or a damaged one: the date of the file still stands.
  }
  const found = await stat(path).catch(() => undefined);
  return found && { date: found.mtime.toISOString().slice(0, 10), source: 'file date' };
}
