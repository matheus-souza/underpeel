import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { promisify } from 'node:util';
import { decode, encode, moveDown, resize, type Image } from './png.ts';

const SAMPLE = 'samples/simple-design-system.fig';
const FOOTER = '175:4454';
/** The column of links that the moved block is part of. */
const COLUMN = 'I175:4454;2162:8659';
const run = promisify(execFile);
const cli = async (...args: string[]) => (await run(process.execPath, ['src/cli.ts', ...args])).stdout.trimEnd().split('\n');
const review = (capture: string, ...args: string[]) => cli('review', SAMPLE, FOOTER, capture, ...args);

assert.ok(existsSync(SAMPLE), 'run `npm run samples` first');
const dir = await mkdtemp(join(tmpdir(), 'underpeel-'));
after(() => rm(dir, { recursive: true, force: true }));

const same = join(dir, 'same.png');
await cli('render', SAMPLE, FOOTER, same);
const screen = decode(await readFile(same));
async function save(name: string, image: Image): Promise<string> {
  const path = join(dir, name);
  await writeFile(path, encode(image));
  return path;
}
const moved = await save('moved.png', moveDown(screen, 300, 80, 160, 120, 16));

test('a capture equal to the design is one line, at any density', async () => {
  assert.deepEqual(await review(same), ['no differences']);
  assert.deepEqual(await review(await save('rgba.png', screen)), ['no differences']);
  for (const scale of ['2', '3']) {
    const dense = join(dir, `dense${scale}.png`);
    await cli('render', SAMPLE, FOOTER, dense, '--scale', scale);
    assert.deepEqual(await review(dense), [`no differences, scale ${scale}`]);
  }
});

test('--crop-top and --crop-bottom take the system bars out of a 2x capture', async () => {
  const dense = join(dir, 'crop2.png');
  await cli('render', SAMPLE, FOOTER, dense, '--scale', '2');
  const image = decode(await readFile(dense));
  const framed = await save('framed.png', resize(image, 48, image.height + 48 + 96));
  const original = await readFile(framed);
  const before = await review(framed);
  assert.match(before[0]!, /^\d+ regions differ, [\d.]+% of pixels, scale 2$/);
  assert.match(before.join('\n'), /run again with --crop-top 144; /);
  assert.deepEqual(await review(framed, '--crop-top', '48', '--crop-bottom', '96'), ['no differences, scale 2']);
  assert.deepEqual(await readFile(framed), original);
});

test('a moved block shows its region and layers', async () => {
  const [summary, ...regions] = await review(moved);
  assert.equal(summary, '1 region differs, 0.6% of pixels');
  assert.match(regions[0]!, new RegExp(`^x=3\\d\\d y=\\d+ \\d+x\\d+.*: .*\\[${COLUMN}`));
});

test('--diff writes the image only when asked, and says where', async () => {
  const diff = join(dir, 'diff.png');
  await review(moved);
  assert.equal(existsSync(diff), false);
  assert.equal((await review(moved, '--diff', diff)).at(-1), `diff image: ${diff}`);
  assert.equal(decode(await readFile(diff)).width > 0, true);
});

test('--ignore leaves a layer out', async () => {
  assert.deepEqual(await review(moved, '--ignore', COLUMN), ['no differences']);
});

test('--json returns the regions and the sizes', async () => {
  const reply = JSON.parse((await review(moved, '--json', '--limit', '1')).join('\n'));
  assert.deepEqual([reply.capture, reply.node, reply.scale], [{ width: 1200, height: 468 }, { width: 1200, height: 468 }, 1]);
  assert.equal(reply.regions.length, 1);
  assert.ok(reply.total >= 1);
  assert.ok(reply.regions[0].layers.some((l: { id: string }) => l.id.startsWith(COLUMN)));
});

test('a status bar on top shows differences and a warning about the rows below', async () => {
  const lines = await review(await save('bar.png', resize(screen, 24, screen.height + 24)));
  assert.match(lines[0]!, /^\d+ regions differ/);
  assert.match(lines.join('\n'), /^warning: 24 px of the capture below the node were not compared; if they are a status bar at the top/m);
  assert.match(lines.at(-1)!, /^\d+ more regions: use --limit 20$/);
  // A region where every layer is a text has a mark: the capture can use another font.
  assert.ok((await review(join(dir, 'bar.png'), '--limit', '50')).some(line => / \(text\): /.test(line)));
});

test('a shorter or narrower capture is an error that says what to do', async () => {
  const short = await save('short.png', resize(screen, 0, screen.height - 100));
  const half = join(dir, 'half.png');
  await cli('render', SAMPLE, FOOTER, half, '--scale', '0.5');
  for (const [capture, advice] of [[short, /capture the whole frame .* pass --full-page/], [half, /capture it at a viewport of the node's width, or pass --scale/]] as const) {
    await assert.rejects(review(capture), (e: { code?: number; stderr?: string }) =>
      e.code === 1 && advice.test(e.stderr ?? '') && !/figlens|MCP/.test(e.stderr ?? ''));
  }
  assert.equal((await review(short, '--full-page')).at(-1), 'warning: the capture ends 100 px before the node does');
  assert.deepEqual(await review(half, '--scale', '0.5'), ['no differences, scale 0.5']);
});

test('measure and render do not name engine commands for an unknown node', async () => {
  for (const args of [['measure', SAMPLE, '999999:1'], ['render', SAMPLE, '999999:1', join(dir, 'none.png')]]) {
    await assert.rejects(cli(...args), (e: { code?: number; stderr?: string }) =>
      e.code === 1 && /find ids with `underpeel find`/.test(e.stderr ?? '') && !/figlens/.test(e.stderr ?? ''));
  }
});

test('an unknown node or ignored layer is an error without engine commands', async () => {
  for (const args of [['999999:1', same], [FOOTER, same, '--ignore', '999999:1']]) {
    await assert.rejects(cli('review', SAMPLE, ...args), (e: { code?: number; stderr?: string }) =>
      e.code === 1 && /^underpeel: /.test(e.stderr ?? '') && !/figlens/.test(e.stderr ?? ''));
  }
});
