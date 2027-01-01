import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { constants, deflateRawSync, zstdCompressSync } from 'node:zlib';
import { inflate, readCanvas, writeCanvas } from '../src/fig/canvas.ts';
import { cutFile, WORTH_CUTTING, worthCutting } from '../src/fig/cut-file.ts';
import { CUT_ENTRY } from '../src/fig/entry.ts';
import { FigFormatError } from '../src/fig/error.ts';
import { readAt, readZip, writeZip } from '../src/fig/zip.ts';
import { canvasBytes, encode, entry, node, writeFig } from './fig-fixture.ts';
import { cutInBoth, NATIVE, runNative } from './native.ts';

const dir = await mkdtemp(join(tmpdir(), 'underpeel-'));
after(() => rm(dir, { recursive: true, force: true }));

const nodes = [node('0:0', 'DOCUMENT'), node('0:1', 'CANVAS', '0:0'), node('1:1', 'FRAME', '0:1'), node('2:1', 'FRAME', '0:1')];
const message = encode({ nodeChanges: nodes });
const expected = encode({ nodeChanges: nodes.slice(0, 3) });
const image = Buffer.from('not really an image, in a name that would leave the folder');

let made = 0;
const path = () => join(dir, `${made++}.fig`);
const fig = (canvas: Buffer, deflate = false) =>
  writeFig(path(), [entry('canvas.fig', canvas, deflate), entry('../images/a', image), entry('meta.json', Buffer.from('{}'), true)]);

/** The entries of a ZIP, with their data as it is there. */
function contents(file: string) {
  const fd = openSync(file, 'r');
  try {
    return readZip(fd).map(e => ({ name: e.name.toString(), method: e.method, crc: e.crc, data: readAt(fd, e.at, e.compressed) }));
  } finally {
    closeSync(fd);
  }
}

test('the new file has the cut canvas.fig, and the other entries byte by byte', () => {
  for (const zstd of [true, false]) {
    for (const deflate of [true, false]) {
      const extra = [Buffer.from('a third chunk')];
      const file = fig(canvasBytes(message, { zstd, extra }), deflate);
      const out = path();
      assert.deepEqual(cutInBoth(file, ['1:1'], out), { cut: true, nodes: { kept: 3, total: 4 }, blobs: { kept: 0, total: 0 } });
      assert.equal(statSync(out).mode & 0o777, 0o600);
      const [canvas, ...others] = contents(out);
      assert.deepEqual(others, contents(file).slice(1));
      const { header, chunks } = readCanvas(canvas!.data)!;
      assert.equal(header.toString('latin1', 0, 8), 'fig-kiwi');
      assert.equal(chunks[1]!.readUInt32LE(0) === 0xfd2fb528, zstd);
      assert.deepEqual(inflate(chunks[1]!), expected);
      assert.deepEqual(chunks[2], extra[0]);
    }
  }
});

test('only a large canvas.fig is worth a cut', () => {
  for (const [size, worth] of [[WORTH_CUTTING - 1, false], [WORTH_CUTTING, true]] as const) {
    assert.equal(worthCutting(writeFig(path(), [entry('canvas.fig', Buffer.alloc(size))])), worth);
  }
  assert.equal(worthCutting(writeFig(path(), [entry('meta.json', Buffer.alloc(WORTH_CUTTING))])), false);
  assert.equal(worthCutting(join(dir, 'none.fig')), false);
});

/** A .fig of an old Figma: the canvas.fig itself, with no ZIP around it. */
const bare = (canvas: Buffer): string => {
  const file = path();
  writeFileSync(file, canvas);
  return file;
};

test('an old .fig, with no ZIP, gives the same cut, also with no ZIP', () => {
  const canvas = canvasBytes(message, { extra: [Buffer.from('a thumbnail')] });
  const out = path(), same = path();
  assert.deepEqual(cutInBoth(bare(canvas), ['1:1'], out), { cut: true, nodes: { kept: 3, total: 4 }, blobs: { kept: 0, total: 0 } });
  cutFile(writeFig(path(), [entry('canvas.fig', canvas)]), ['1:1'], same);
  assert.deepEqual(readFileSync(out), contents(same)[0]!.data);
  assert.equal(worthCutting(bare(canvas)), false);
  assert.equal(worthCutting(bare(canvasBytes(message, { extra: [Buffer.alloc(WORTH_CUTTING)] }))), true);
  assert.deepEqual(cutFile(bare(canvas), ['1:1'], path(), canvas.length - 1), { cut: false, reason: 'canvas.fig is too large to read', memory: true });
  // A canvas.fig that is cut short says what a ZIP with it says.
  assert.deepEqual(cutInBoth(bare(canvas.subarray(0, -1)), ['1:1'], path()), {
    cut: false, reason: 'not a .fig that underpeel can read: a chunk is longer than the file',
  });
});

test('a Figma link is not a node id', () => {
  const file = fig(canvasBytes(message));
  assert.deepEqual(cutInBoth(file, ['https://www.figma.com/design/abc/x?node-id=1-1'], path()), { cut: false, reason: 'not a node id' });
});

test('a file of another format gives the reason, and writes nothing', () => {
  const broken = (bytes: Buffer): string => {
    const file = path();
    writeFileSync(file, bytes);
    return file;
  };
  const whole = readFileSync(fig(canvasBytes(message)));
  /** The file with one number of its central directory or end record changed. */
  const patch = (signature: number, offset: number, value: number, size: 2 | 4 = 2): string => {
    const bytes = Buffer.from(whole);
    let at = 0;
    while (bytes.readUInt32LE(at) !== signature) at++;
    if (size === 2) bytes.writeUInt16LE(value, at + offset);
    else bytes.writeUInt32LE(value, at + offset);
    return broken(bytes);
  };
  const CENTRAL = 0x02014b50, END = 0x06054b50, LOCAL = 0x04034b50;
  const badCanvas = (bytes: Buffer): string => writeFig(path(), [entry('canvas.fig', bytes)]);
  const chunks = (...list: number[][]) => Buffer.concat([Buffer.from('fig-kiwi'), Buffer.alloc(4), ...list.map(b => Buffer.from(b))]);
  const cases: [string, RegExp][] = [
    [broken(Buffer.alloc(3)), /not a ZIP/],
    [broken(Buffer.alloc(100)), /not a ZIP/],
    [patch(END, 10, 0xffff), /ZIP64/],
    [patch(END, 4, 1), /more than one disk/],
    [patch(END, 16, 0xfffffff, 4), /out of the file/],
    [patch(END, 10, 9), /list of the ZIP is broken/],
    [patch(CENTRAL, 8, 1), /encrypted/],
    [patch(CENTRAL, 10, 12), /unknown compression/],
    [patch(CENTRAL, 20, 0xffffffff, 4), /ZIP64/],
    [patch(CENTRAL, 20, 0xfffff, 4), /out of the file/],
    [patch(CENTRAL, 28, 5000), /list of the ZIP is broken/],
    [patch(CENTRAL, 42, 0xfffffff, 4), /out of the file/],
    [patch(LOCAL, 0, 1), /no header/],
    [writeFig(path(), [entry('meta.json', image)]), /no single canvas\.fig/],
    [writeFig(path(), [entry('canvas.fig', image), entry('canvas.fig', image)]), /no single canvas\.fig/],
    [writeFig(path(), [{ ...entry('canvas.fig', image), method: 8 }]), /does not decompress/],
    [badCanvas(image), /another format/],
    [badCanvas(chunks([1, 0])), /no length/],
    [badCanvas(chunks([9, 0, 0, 0, 1])), /longer than the file/],
    [badCanvas(chunks([0, 0, 0, 0])), /no schema or no message/],
    [badCanvas(chunks([1, 0, 0, 0, 7], [1, 0, 0, 0, 7])), /does not decompress/],
    [fig(canvasBytes(Buffer.from([99]))), /no field 99/],
    [fig(canvasBytes(encode({ sessionID: 1 }))), /no nodeChanges/],
  ];
  for (const [file, reason] of cases) {
    const out = path();
    const result = cutInBoth(file, ['1:1'], out);
    assert.match(result.cut ? 'cut' : result.reason, reason);
    assert.equal(existsSync(out), false);
  }
});

test('a chunk that asks for more memory than the limit is refused', () => {
  assert.throws(() => inflate(deflateRawSync(Buffer.alloc(1000)), 10), FigFormatError);
});

test('an output that is there is not replaced, and a failed write leaves no file', () => {
  const file = fig(canvasBytes(message));
  assert.throws(() => cutFile(file, ['1:1'], file), /EEXIST/);
  // An entry that says more data than the source has.
  const out = path();
  const target = openSync(out, 'w');
  const empty = openSync(fig(Buffer.alloc(0)), 'r');
  assert.throws(() => writeZip(target, empty, [{ ...entry('a', image), data: undefined, at: 1e6 }]), /ends too soon/);
  closeSync(target);
  closeSync(empty);
});

const run = (args: string[], input: string) => spawnSync(process.execPath, [CUT_ENTRY, ...args], { input, encoding: 'utf8' });

test('the process takes the ids from its input and answers with the result', () => {
  const file = fig(canvasBytes(message));
  const out = path();
  const done = run([file, out], '1:1\n\n 2:1 \n');
  assert.equal(done.status, 0, done.stderr);
  assert.deepEqual(JSON.parse(done.stdout), { cut: true, nodes: { kept: 4, total: 4 }, blobs: { kept: 0, total: 0 } });
  assert.equal(statSync(out).mode & 0o777, 0o600);
  assert.equal(run([file, path()], '\n').status, 2);
  assert.equal(run([file], '1:1').status, 2);
  const missing = run([join(dir, 'none.fig'), path()], '1:1');
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /^underpeel: ENOENT/);
});

test('the Rust program has the same input, output and errors', { skip: NATIVE === undefined }, () => {
  const file = fig(canvasBytes(message)), out = path();
  const done = runNative([file, out, '64'], '1:1\n\n 2:1 \n');
  assert.deepEqual(JSON.parse(done.stdout), { cut: true, nodes: { kept: 4, total: 4 }, blobs: { kept: 0, total: 0 } });
  assert.equal(statSync(out).mode & 0o777, 0o600);
  assert.equal(runNative([file, path()], '\n').status, 2);
  assert.equal(runNative([file], '1:1').status, 2);
  // It does not replace an output that is there, and says what the system said.
  const before = readFileSync(file);
  assert.deepEqual([runNative([file, file], '1:1').status, readFileSync(file)], [1, before]);
  assert.match(runNative([join(dir, 'none.fig'), path()], '1:1').stderr, /^underpeel: No such file/);
  // No part of the file takes more than the limit, whatever the file says of its own size.
  const large = encode({ nodeChanges: nodes, pasteKey: 'x'.repeat(2 ** 20) });
  for (const zstd of [true, false]) {
    for (const deflate of [true, false]) {
      assert.deepEqual(JSON.parse(runNative([fig(canvasBytes(large, { zstd }), deflate), path(), '1'], '1:1').stdout),
        { cut: false, reason: 'a chunk is too large to decompress', memory: true });
    }
  }
  // A byte that changed, which only the checksum of zstd shows.
  const checked = zstdCompressSync(message, { params: { [constants.ZSTD_c_checksumFlag]: 1, [constants.ZSTD_c_compressionLevel]: 1 } });
  const canvas = readCanvas(canvasBytes(message))!;
  const withSum = (sum: Buffer): string => runNative([fig(writeCanvas({ ...canvas, chunks: [canvas.chunks[0]!, sum] })), path()], '1:1').stdout;
  assert.match(withSum(checked), /^\{"cut":true/);
  checked[checked.length - 1]! ^= 1;
  assert.match(withSum(checked), /a chunk does not decompress/);
  const stored = fig(canvasBytes(message, { extra: [Buffer.alloc(2 ** 20)] }));
  assert.match(runNative([stored, path(), '1'], '1:1').stdout, /canvas\.fig is too large to read","memory":true/);
  const packed = fig(canvasBytes(message, { extra: [Buffer.alloc(2 ** 20)] }), true);
  assert.match(runNative([packed, path(), '1'], '1:1').stdout, /canvas\.fig is too large to decompress","memory":true/);
});

test('entries that point to the same bytes are refused, because a copy of them multiplies the file', () => {
  const file = writeFig(path(), [entry('canvas.fig', canvasBytes(message)), entry('a', Buffer.alloc(100_000, 1)), entry('b', Buffer.alloc(1))]);
  const bytes = readFileSync(file);
  const record = (name: string) => bytes.lastIndexOf(Buffer.from(name)) - 46;
  const [a, b] = [record('a'), record('b')];
  bytes.copy(bytes, b + 16, a + 16, a + 28);
  bytes.copy(bytes, b + 42, a + 42, a + 46);
  writeFileSync(file, bytes);
  const out = path();
  assert.deepEqual(cutInBoth(file, ['1:1'], out), { cut: false, reason: 'not a .fig that underpeel can read: the entries of the ZIP share their data' });
  assert.equal(existsSync(out), false);
});
