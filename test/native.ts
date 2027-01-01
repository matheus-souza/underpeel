/** Runs the Rust program of the cut on the cases of the one in TypeScript: both must say the same and write the same. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync, rmSync } from 'node:fs';
import { inflate, readCanvas } from '../src/fig/canvas.ts';
import { cutFile, type CutResult } from '../src/fig/cut-file.ts';
import { nativeCut } from '../src/fig/entry.ts';
import { readAt, readZip } from '../src/fig/zip.ts';

export const NATIVE = nativeCut();
// CI builds it with scripts/native.sh. On another computer without Rust, only the TypeScript one is tested.
if (NATIVE === undefined && process.env['CI']) throw new Error('there is no Rust program of the cut: run sh scripts/native.sh');

/** The parts of a .fig, with the message decompressed: the two programs compress it in different ways. */
function parts(file: string): unknown[] {
  const canvas = (data: Buffer): unknown => {
    const { header, chunks } = readCanvas(data)!;
    return [header, ...chunks.map((chunk, i) => i === 1 ? inflate(chunk) : chunk)];
  };
  const whole = readFileSync(file);
  if (whole.toString('latin1', 0, 8) === 'fig-kiwi') return [canvas(whole)];
  const fd = openSync(file, 'r');
  try {
    return readZip(fd).map(e => {
      const data = readAt(fd, e.at, e.compressed), name = e.name.toString();
      return [name, e.method, e.time, e.flags, name === 'canvas.fig' ? canvas(data) : [e.crc, e.size, data]];
    });
  } finally {
    closeSync(fd);
  }
}

export const runNative = (args: string[], input: string) => spawnSync(NATIVE!, args, { input, encoding: 'utf8' });

/** The cut of the TypeScript program, after a check that the Rust one gives the same. */
export function cutInBoth(file: string, ids: string[], out: string): CutResult {
  const result = cutFile(file, ids, out);
  if (NATIVE === undefined) return result;
  const other = `${out}.native`;
  const done = runNative([file, other], ids.join('\n'));
  assert.equal(done.status, 0, done.stderr);
  assert.deepEqual(JSON.parse(done.stdout), result);
  assert.equal(existsSync(other), result.cut);
  if (result.cut) {
    assert.deepEqual(parts(other), parts(out));
    rmSync(other);
  }
  return result;
}
