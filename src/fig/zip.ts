/**
 * The ZIP of a .fig: stored and deflated entries, without ZIP64 and without encryption. A name of an entry is only
 * bytes to copy: it never becomes a path on the disk.
 */
import { fstatSync, readSync, writeSync } from 'node:fs';
import { bad } from './error.ts';

const LOCAL = 0x04034b50, CENTRAL = 0x02014b50, END = 0x06054b50;
const LOCAL_SIZE = 30, CENTRAL_SIZE = 46, END_SIZE = 22;
/** The comment after the end record takes at most this. */
const MAX_COMMENT = 0xffff;
/** The bytes that a copy holds in memory. */
export const COPY = 1024 * 1024;
export const STORED = 0, DEFLATED = 8;
/** Bit 0 and bit 6 say that the entry is encrypted. Bit 3 says that the sizes come after the data. */
const ENCRYPTED = 0x41, DESCRIPTOR = 0x08;

export interface Entry {
  name: Buffer;
  flags: number;
  method: number;
  /** Time and date, as the ZIP has them. */
  time: number;
  crc: number;
  compressed: number;
  size: number;
  /** Where the data is in the file. */
  at: number;
}

export function readAt(fd: number, position: number, length: number): Buffer {
  const buffer = Buffer.allocUnsafe(length);
  for (let done = 0; done < length;) {
    const read = readSync(fd, buffer, done, length - done, position + done);
    if (!read) bad('the ZIP ends too soon');
    done += read;
  }
  return buffer;
}

export function readZip(fd: number): Entry[] {
  const length = fstatSync(fd).size;
  if (length < END_SIZE) bad('it is not a ZIP');
  const tail = readAt(fd, Math.max(0, length - END_SIZE - MAX_COMMENT), Math.min(length, END_SIZE + MAX_COMMENT));
  let end = tail.length - END_SIZE;
  while (end >= 0 && tail.readUInt32LE(end) !== END) end--;
  if (end < 0) bad('it is not a ZIP');
  const count = tail.readUInt16LE(end + 10), size = tail.readUInt32LE(end + 12), start = tail.readUInt32LE(end + 16);
  // ZIP64 puts these marks in place of the numbers.
  if (count === 0xffff || size === 0xffffffff || start === 0xffffffff) bad('it is a ZIP64');
  if (tail.readUInt16LE(end + 4) || tail.readUInt16LE(end + 6)) bad('the ZIP has more than one disk');
  if (start + size > length) bad('the list of the ZIP is out of the file');
  const list = readAt(fd, start, size);
  const entries: Entry[] = [];
  let used = 0;
  for (let at = 0; entries.length < count;) {
    if (at + CENTRAL_SIZE > list.length || list.readUInt32LE(at) !== CENTRAL) bad('the list of the ZIP is broken');
    const flags = list.readUInt16LE(at + 8), method = list.readUInt16LE(at + 10);
    const compressed = list.readUInt32LE(at + 20), plain = list.readUInt32LE(at + 24);
    const name = list.readUInt16LE(at + 28), local = list.readUInt32LE(at + 42);
    const next = at + CENTRAL_SIZE + name + list.readUInt16LE(at + 30) + list.readUInt16LE(at + 32);
    if (next > list.length) bad('the list of the ZIP is broken');
    if (flags & ENCRYPTED) bad('the ZIP is encrypted');
    if (method !== STORED && method !== DEFLATED) bad('the ZIP has an unknown compression');
    if (compressed === 0xffffffff || plain === 0xffffffff || local === 0xffffffff) bad('it is a ZIP64');
    if (local + LOCAL_SIZE > length) bad('an entry of the ZIP is out of the file');
    const header = readAt(fd, local, LOCAL_SIZE);
    if (header.readUInt32LE(0) !== LOCAL) bad('an entry of the ZIP has no header');
    const data = local + LOCAL_SIZE + header.readUInt16LE(26) + header.readUInt16LE(28);
    if (data + compressed > length) bad('an entry of the ZIP is out of the file');
    // Entries that share their bytes would multiply them in a copy.
    used += compressed;
    if (used > length) bad('the entries of the ZIP share their data');
    entries.push({
      name: list.subarray(at + CENTRAL_SIZE, at + CENTRAL_SIZE + name), flags, method, time: list.readUInt32LE(at + 12),
      crc: list.readUInt32LE(at + 16), compressed, size: plain, at: data,
    });
    at = next;
  }
  return entries;
}

/** An entry to write: its data is in `data`, or else it is copied from the source file. */
export type Output = Entry & { data?: Buffer };

function writeAll(fd: number, buffer: Buffer): number {
  for (let done = 0; done < buffer.length;) done += writeSync(fd, buffer, done);
  return buffer.length;
}

/** Writes a ZIP with the entries, in their order. The data of an entry of `source` is copied as it is compressed. */
export function writeZip(fd: number, source: number, entries: Output[]): void {
  const list: Buffer[] = [];
  let at = 0;
  for (const { name, flags, method, time, crc, compressed, size, at: from, data } of entries) {
    // Version 2.0 of the format, and what the local header and the list have alike.
    const same = Buffer.alloc(26);
    same.writeUInt16LE(20, 0);
    same.writeUInt16LE(flags & ~DESCRIPTOR, 2);
    same.writeUInt16LE(method, 4);
    same.writeUInt32LE(time, 6);
    same.writeUInt32LE(crc, 10);
    same.writeUInt32LE(compressed, 14);
    same.writeUInt32LE(size, 18);
    same.writeUInt16LE(name.length, 22);
    const central = Buffer.alloc(CENTRAL_SIZE);
    central.writeUInt32LE(CENTRAL, 0);
    central.writeUInt16LE(20, 4);
    same.copy(central, 6);
    central.writeUInt32LE(at, 42);
    list.push(central, name);
    const signature = Buffer.alloc(4);
    signature.writeUInt32LE(LOCAL);
    at += writeAll(fd, Buffer.concat([signature, same, name]));
    if (data) at += writeAll(fd, data);
    else {
      for (let done = 0; done < compressed; done += COPY) {
        at += writeAll(fd, readAt(source, from + done, Math.min(COPY, compressed - done)));
      }
    }
    if (at >= 0xffffffff) bad('the ZIP would be a ZIP64');
  }
  const directory = Buffer.concat(list);
  const end = Buffer.alloc(END_SIZE);
  end.writeUInt32LE(END, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  writeAll(fd, directory);
  writeAll(fd, end);
}
