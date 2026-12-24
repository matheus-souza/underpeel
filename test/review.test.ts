import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { UsageError } from '../src/command.ts';
import { reviewCommand } from '../src/commands/review.ts';

const dir = mkdtempSync(join(tmpdir(), 'underpeel-review-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const capture = join(dir, 'capture.png');
writeFileSync(capture, 'not read by the fake engine');
const args = join(dir, 'args');
const seen = join(dir, 'seen.png');

/** A fake engine that records its arguments and answers with a reply or an error. */
function fakeEngine(reply: object | string): void {
  const engine = join(dir, 'engine');
  const answer = typeof reply === 'string'
    ? `cat >&2 <<'END'\n${reply}\nEND\nexit 1`
    : `cat <<'END'\n${JSON.stringify({ scale: 1, screenshot: { width: 100, height: 200 }, frame: { width: 100, height: 200 }, mismatch: 0, regionCount: 0, regions: [], warnings: [], ...reply })}\nEND`;
  writeFileSync(engine, `#!/bin/sh\nprintf '%s\\n' "$@" > '${args}'\ncp "$4" '${seen}'\n${answer}\n`);
  chmodSync(engine, 0o755);
  process.env['UNDERPEEL_ENGINE'] = engine;
}

const region = (name: string, over = {}) => ({
  x: 10.4, y: 20, width: 30.6, height: 40, text: false, image: false, nodes: [{ id: '1:2', type: 'TEXT', name }], ...over,
});
const review = async (...more: string[]) => (await reviewCommand.run(['a.fig', '1:1', capture, ...more])).split('\n');
const sent = async () => (await import('node:fs/promises')).readFile(args, 'utf8').then(text => text.trimEnd().split('\n'));

test('a capture equal to the design gives one line', async () => {
  fakeEngine({});
  assert.deepEqual(await review(), ['no differences']);
  assert.deepEqual(await sent(), ['compare-image', 'a.fig', '1:1', capture, '--limit', '5']);
});

test('each region has one line with position, size and layers', async () => {
  fakeEngine({
    scale: 2.625, mismatch: 0.04403, regionCount: 3,
    regions: [region('Title\nfake line'), region('Label', { text: true }), region('Photo', { image: true, nodes: [] })],
    warnings: ['font\nmissing'],
  });
  assert.deepEqual(await review(), [
    '3 regions differ, 4.4% of pixels, scale 2.625',
    'x=10 y=20 31x40: Title fake line [1:2]',
    'x=10 y=20 31x40 (text): Label [1:2]',
    'x=10 y=20 31x40 (image): no layer',
    'warning: font missing',
  ]);
});

test('one region is singular', async () => {
  fakeEngine({ mismatch: 0.5, regionCount: 1, regions: [region('A')] });
  assert.equal((await review())[0], '1 region differs, 50.0% of pixels');
});

test('the last line says how to see more regions', async () => {
  fakeEngine({ mismatch: 0.0001, regionCount: 30, regions: [region('A')] });
  const lines = await review('--limit', '1');
  assert.equal(lines[0], '30 regions differ, <0.1% of pixels');
  assert.equal(lines.at(-1), '29 more regions: use --limit 4');
  fakeEngine({ mismatch: 0.5, regionCount: 60, regions: [region('A')] });
  assert.equal((await review('--limit', '50')).at(-1), '59 more regions: fix these and run again');
});

test('rows that were not compared are reported', async () => {
  fakeEngine({ uncompared: { below: 24 } });
  assert.deepEqual(await review(), ['no differences', 'warning: 24 px of the capture below the node were not compared']);
  fakeEngine({ uncompared: { missing: 200 }, mismatch: 0.2, regionCount: 1, regions: [region('A')] });
  assert.equal((await review('--full-page')).at(-1), 'warning: the capture ends 200 px before the node does');
});

test('many regions in a slightly taller capture suggest the crop', async () => {
  const taller = { screenshot: { width: 100, height: 800 }, mismatch: 0.2, regionCount: 3, regions: [region('A')] };
  fakeEngine({ ...taller, uncompared: { below: 48 } });
  assert.ok((await review()).includes('warning: 48 px of the capture below the node were not compared; '
    + 'if they are a status bar at the top, run again with --crop-top 48; with a navigation bar too, --crop-top and --crop-bottom add up to 48'));
  // Too many rows to be system bars, such as a wider window: no number.
  fakeEngine({ ...taller, uncompared: { below: 200 } });
  assert.ok((await review()).includes('warning: 200 px of the capture below the node were not compared; '
    + 'if it has system bars, cut them with --crop-top and --crop-bottom'));
});

test('the scale shows when it is not 1, with or without differences', async () => {
  fakeEngine({ scale: 3 });
  assert.deepEqual(await review(), ['no differences, scale 3']);
});

/** Signature and header of a 1x3 RGB PNG. The CRC is not read. */
const header = Buffer.from('89504e470d0a1a0a0000000d494844520000000100000003080200000000000000', 'hex');

/** A 1x3 RGB capture, one color in each row. */
async function threeRows(): Promise<string> {
  const { deflateSync } = await import('node:zlib');
  const data = deflateSync(Buffer.from([0, 1, 1, 1, 0, 2, 2, 2, 0, 3, 3, 3]));
  const idat = Buffer.alloc(12 + data.length);
  idat.writeUInt32BE(data.length);
  idat.write('IDAT', 4);
  data.copy(idat, 8);
  const path = join(dir, 'rows.png');
  writeFileSync(path, Buffer.concat([header, idat]));
  return path;
}

test('a crop compares a temporary copy, removes it, and keeps the capture', async () => {
  const path = await threeRows();
  const original = readFileSync(path);
  for (const reply of [{}, 'figlens: boom']) {
    fakeEngine(reply);
    const run = reviewCommand.run(['a.fig', '1:1', path, '--crop-top', '1', '--crop-bottom', '1']);
    if (typeof reply === 'string') await assert.rejects(run, { message: 'boom' });
    else await run;
    const used = (await sent())[3]!;
    assert.notEqual(used, path);
    assert.equal(existsSync(dirname(used)), false);
    assert.equal(readFileSync(seen).readUInt32BE(20), 1);
    assert.deepEqual(readFileSync(path), original);
  }
});

test('the options go to the engine and the output names the diff image', async () => {
  const diff = join(dir, 'diff.png');
  fakeEngine({ path: diff });
  const lines = await review('--diff', diff, '--ignore', '1:2,1:3', '--ignore', '1:4', '--full-page', '--scale', '2');
  assert.deepEqual(lines, ['no differences', `diff image: ${diff}`]);
  assert.deepEqual((await sent()).slice(4), ['--limit', '5', '--scale', '2', '--ignore', '1:2,1:3,1:4', '--full-page', '--out', diff]);
});

test('--json returns the whole result', async () => {
  fakeEngine({ mismatch: 0.1, regionCount: 1, regions: [region('A')], uncompared: { below: 2 } });
  assert.deepEqual(JSON.parse((await review('--json')).join('\n')), {
    capture: { width: 100, height: 200 }, node: { width: 100, height: 200 }, scale: 1, mismatch: 0.1, total: 1,
    regions: [{ x: 10.4, y: 20, width: 30.6, height: 40, text: false, image: false, layers: [{ id: '1:2', type: 'TEXT', name: 'A' }] }],
    uncompared: { below: 2 }, warnings: [],
  });
});

test('engine errors name the options of underpeel', async () => {
  for (const [engine, message] of [
    ['figlens: screenshot is 1x1 px; omit scale to derive it, pass scale, or pass --full-page (MCP fullPage) to compare', 'screenshot is 1x1 px; omit --scale to derive it, pass --scale, or pass --full-page to compare'],
    ['figlens: ignore 9:9 is not a layer inside node 1:1', '--ignore 9:9 is not a layer inside node 1:1'],
    ['figlens: node 9:9 not found; list ids with `figlens tree <file.fig> --depth 2`', 'node 9:9 not found; find ids with `underpeel find`'],
    ['figlens: output folder /x: does not exist', 'output folder /x: does not exist'],
  ] as const) {
    fakeEngine(engine);
    await assert.rejects(review(), { message });
  }
});

test('an engine reply without a comparison is an error', async () => {
  fakeEngine({ regions: null });
  await assert.rejects(review(), { message: 'the engine returned no comparison' });
});

test('a capture that does not exist is an error', async () => {
  await assert.rejects(reviewCommand.run(['a.fig', '1:1', join(dir, 'none.png')]), /capture not found: .*none\.png/);
});

test('wrong arguments are usage errors, and nothing is written over an input', async () => {
  fakeEngine({});
  for (const more of [['extra'], ['--limit', '0'], ['--limit', '51'], ['--scale', '0'], ['--scale', '9'], ['--ignore', ''], ['--crop-top', 'x'], ['--crop-bottom=-1'], ['--crop-top', '1.5'],
    ['--diff', join(dir, 'd.jpg')], ['--diff', capture]]) {
    await assert.rejects(review(...more), UsageError, more.join(' '));
  }
  await assert.rejects(reviewCommand.run(['a.fig', '1:1']), UsageError);
  assert.equal(existsSync(join(dir, 'd.jpg')), false);
});
