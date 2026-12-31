/** `canvas.fig`: a header and chunks, each with its length. The first chunk is the schema, the second the message. */
import { deflateRawSync, inflateRawSync, zstdCompressSync, zstdDecompressSync } from 'node:zlib';
import { bad, TooLarge } from './error.ts';

const MAGIC = 'fig-kiwi';
/** The magic and the version. */
export const HEADER = 12;
/** Larger than any real message. A small chunk can ask for much more memory. */
export const MAX_INFLATED = 1024 ** 3;

export interface Canvas { header: Buffer; chunks: Buffer[] }

/** True when the data starts as the `canvas.fig` of a design file. */
export const isCanvas = (data: Buffer): boolean => data.toString('latin1', 0, MAGIC.length) === MAGIC;

export function readCanvas(data: Buffer): Canvas | undefined {
  if (!isCanvas(data)) return undefined;
  const chunks: Buffer[] = [];
  for (let at = HEADER; at < data.length;) {
    if (at + 4 > data.length) bad('a chunk has no length');
    const length = data.readUInt32LE(at);
    at += 4;
    if (length > data.length - at) bad('a chunk is longer than the file');
    chunks.push(data.subarray(at, at + length));
    at += length;
  }
  if (chunks.length < 2) bad('it has no schema or no message');
  return { header: data.subarray(0, HEADER), chunks };
}

export function writeCanvas({ header, chunks }: Canvas): Buffer {
  return Buffer.concat([header, ...chunks.flatMap(chunk => {
    const length = Buffer.alloc(4);
    length.writeUInt32LE(chunk.length);
    return [length, chunk];
  })]);
}

export const isZstd = (chunk: Buffer): boolean => chunk.length >= 4 && chunk.readUInt32LE(0) === 0xfd2fb528;

/** A chunk is compressed with zstd, or with deflate without a header. */
export function inflate(chunk: Buffer, maxOutputLength = MAX_INFLATED): Buffer {
  try {
    return (isZstd(chunk) ? zstdDecompressSync : inflateRawSync)(chunk, { maxOutputLength });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') throw new TooLarge('a chunk is too large to decompress');
    return bad('a chunk does not decompress');
  }
}

export const compress = (data: Buffer, zstd: boolean): Buffer => zstd ? zstdCompressSync(data) : deflateRawSync(data);
