import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, linkSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { crc32, deflateSync } from 'node:zlib';
import { UsageError } from '../src/command.ts';
import { reviewCommand } from '../src/commands/review.ts';
import { encode, type Image } from './e2e/png.ts';

const dir = mkdtempSync(join(tmpdir(), 'underpeel-review-'));
// The turn of the engine stays out of the cache of the person.
process.env['XDG_CACHE_HOME'] = dir;
after(() => rmSync(dir, { recursive: true, force: true }));
const capture = join(dir, 'capture.png');
writeFileSync(capture, 'not read by the fake engine');
const args = join(dir, 'args');
const seen = join(dir, 'seen.png');

const designPng = join(dir, 'design.png');
const exported = join(dir, 'exported');

/** A node without spacings, unless a test gives another one. */
const LEAF = { id: '1:1', name: 'Frame', type: 'FRAME', absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 200 } };

/**
 * A fake engine that answers a comparison with a reply or an error, and records the arguments of that call. It
 * also answers the node and writes the image of the design.
 */
function fakeEngine(reply: object | string, node: object = LEAF): void {
  const engine = join(dir, 'engine');
  const answer = typeof reply === 'string'
    ? `cat >&2 <<'END'\n${reply}\nEND\nexit 1`
    : `cat <<'END'\n${JSON.stringify({ scale: 1, screenshot: { width: 100, height: 200 }, frame: { width: 100, height: 200 }, mismatch: 0, regionCount: 0, regions: [], warnings: [], ...reply })}\nEND`;
  writeFileSync(engine, `#!/bin/sh
case "$1" in
nodes) cat <<'END'
${JSON.stringify({ document: node })}
END
;;
export) printf '%s\\n' "$@" > '${exported}'; cp '${designPng}' "$4"; printf '{"path":"%s","width":1,"height":1}' "$4" ;;
*) printf '%s\\n' "$@" > '${args}'; cp "$4" '${seen}'
${answer}
;;
esac
`);
  chmodSync(engine, 0o755);
  process.env['UNDERPEEL_ENGINE'] = engine;
}

const region = (name: string, over = {}) => ({
  x: 10.4, y: 20, width: 30.6, height: 40, text: false, image: false, nodes: [{ id: '1:2', type: 'TEXT', name }], ...over,
});
const BLIND = 'it can miss 1 px shifts, light borders and small color differences: check the values with underpeel measure';
const STRICT_BLIND = 'it can miss 1 px shifts, very light borders and backgrounds: check the values with underpeel measure';
const review = async (...more: string[]) => (await reviewCommand.run(['a.fig', '1:1', capture, ...more])).split('\n');
const sent = async () => (await import('node:fs/promises')).readFile(args, 'utf8').then(text => text.trimEnd().split('\n'));

test('no region says what the comparison cannot see', async () => {
  fakeEngine({});
  assert.deepEqual(await review(), ['no differences found', BLIND]);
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
  assert.deepEqual(await review(), ['no differences found', BLIND, 'warning: 24 px of the capture below the node were not compared']);
  fakeEngine({ uncompared: { missing: 200 }, mismatch: 0.2, regionCount: 1, regions: [region('A')] });
  assert.equal((await review('--full-page')).at(-1), 'warning: the capture ends 200 px before the node does');
});

test('many regions in a slightly taller capture suggest the crop', async () => {
  const taller = { screenshot: { width: 100, height: 800 }, mismatch: 0.2, regionCount: 3, regions: [region('A')] };
  fakeEngine({ ...taller, uncompared: { below: 48 } });
  assert.ok((await review()).includes('warning: 48 px of the capture below the node were not compared; '
    + 'system bars can take 48 px in total: look at the capture, then split them between --crop-top and --crop-bottom'));
  // The rows that a crop already took count in the total.
  assert.ok((await reviewCommand.run(['a.fig', '1:1', await threeRows(), '--crop-bottom', '1'])).includes('can take 49 px in total'));
  // Too many rows to be system bars, such as a wider window: no number.
  fakeEngine({ ...taller, uncompared: { below: 200 } });
  assert.ok((await review()).includes('warning: 200 px of the capture below the node were not compared; '
    + 'if it has system bars, cut them with --crop-top and --crop-bottom'));
});

test('the scale shows when it is not 1, with or without differences', async () => {
  fakeEngine({ scale: 3 });
  assert.deepEqual(await review(), ['no differences found, scale 3', BLIND]);
});

/** A 1x3 RGB capture, one color in each row. */
async function threeRows(): Promise<string> {
  const chunk = (name: string, data: Buffer): Buffer => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length);
    out.write(name, 4);
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 3, 8, 2, 0, 0, 0]);
  const data = deflateSync(Buffer.from([0, 1, 1, 1, 0, 2, 2, 2, 0, 3, 3, 3]));
  const path = join(dir, 'rows.png');
  writeFileSync(path, Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), chunk('IDAT', data), chunk('IEND', Buffer.alloc(0))]));
  return path;
}

test('a crop compares a temporary copy, removes it, and keeps the capture', async () => {
  const path = await threeRows();
  const original = readFileSync(path);
  for (const reply of [{}, 'figlens: boom']) {
    fakeEngine(reply);
    const run = reviewCommand.run(['a.fig', '1:1', path, '--crop-top', '1', '--crop-bottom', '1']);
    if (typeof reply === 'string') await assert.rejects(run, { message: 'figlens: boom' });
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
  assert.deepEqual(lines, ['no differences found', BLIND, `diff image: ${diff}`]);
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
    ['figlens: output folder /x: does not exist', 'figlens: output folder /x: does not exist'],
  ] as const) {
    fakeEngine(engine);
    await assert.rejects(review(), { message });
  }
});

test('an engine reply without a comparison is an error', async () => {
  fakeEngine({ regions: null });
  await assert.rejects(review(), /^Error: the engine returned no comparison\.\nRun it again with UNDERPEEL_DEBUG=1/);
});

test('a capture that does not exist is an error', async () => {
  await assert.rejects(reviewCommand.run(['a.fig', '1:1', join(dir, 'none.png')]), /capture not found: .*none\.png/);
});

test('wrong arguments are usage errors, and nothing is written over an input', async () => {
  fakeEngine({});
  for (const more of [['extra'], ['--limit', '0'], ['--limit', '51'], ['--scale', '0'], ['--scale', '9'], ['--ignore', ''], ['--ignore=--out'], ['--crop-top', 'x'], ['--crop-bottom=-1'], ['--crop-top', '1.5'],
    ['--diff', join(dir, 'd.jpg')], ['--diff', capture]]) {
    await assert.rejects(review(...more), UsageError, more.join(' '));
  }
  await assert.rejects(reviewCommand.run(['a.fig', '1:1']), UsageError);
  assert.equal(existsSync(join(dir, 'd.jpg')), false);
});

test('--strict lowers the threshold of the engine, and says what it still misses', async () => {
  fakeEngine({});
  assert.deepEqual(await review('--strict'), ['no differences found', STRICT_BLIND]);
  assert.deepEqual((await sent()).slice(-2), ['--threshold', '16']);
  fakeEngine({ mismatch: 0.5, regionCount: 1, regions: [region('A')] });
  assert.equal((await review('--strict')).length, 2);
});

test('--diff never writes over the capture or the .fig, through any link', async () => {
  fakeEngine({});
  const path = await threeRows();
  const fig = join(dir, 'design.fig');
  writeFileSync(fig, 'fig');
  const linked = join(dir, 'linked');
  symlinkSync(dir, linked);
  const diffs = [path, join(linked, 'rows.png')];
  for (const [name, target] of [['soft-capture', path], ['soft-fig', fig]] as const) {
    symlinkSync(target, join(dir, `${name}.png`));
    diffs.push(join(dir, `${name}.png`));
  }
  linkSync(path, join(dir, 'hard.png'));
  diffs.push(join(dir, 'hard.png'));
  rmSync(args, { force: true });
  for (const diff of diffs) {
    for (const crop of [[], ['--crop-top', '1']]) {
      await assert.rejects(reviewCommand.run([fig, '1:1', path, '--diff', diff, ...crop]),
        { name: 'Error', message: '--diff cannot overwrite the capture or the .fig file' }, `${diff} ${crop.join(' ')}`);
    }
  }
  assert.equal(existsSync(args), false);
  await reviewCommand.run([fig, '1:1', path, '--diff', join(linked, 'new.png')]);
});

test('a remote address is refused', async () => {
  fakeEngine({});
  for (const more of [['--diff', 'gs://bucket/d.png'], ['--diff', 'https://example.com/d.png']]) {
    await assert.rejects(review(...more), /only local files/);
  }
  await assert.rejects(reviewCommand.run(['a.fig', '1:1', 'gs://bucket/c.png']), /only local files/);
});

test('a node without a size is an error that says what to do', async () => {
  fakeEngine({ frame: { width: 0, height: 0 }, scale: null });
  await assert.rejects(review(), { message: 'node 1:1 has no size: use the id of a frame or a section, from `underpeel find`' });
});

test('a signal removes the temporary copy and ends the process', { timeout: 30_000 }, async () => {
  const path = await threeRows();
  const temporary = mkdtempSync(join(dir, 'tmp-'));
  const slow = join(dir, 'slow');
  writeFileSync(slow, `#!/bin/sh\nexec sleep 3\n`);
  chmodSync(slow, 0o755);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    const child = spawn(process.execPath, ['src/cli.ts', 'review', 'a.fig', '1:1', path, '--crop-top', '1'],
      { env: { ...process.env, UNDERPEEL_ENGINE: slow, TMPDIR: temporary }, stdio: 'ignore' });
    const ended = new Promise(resolve => child.once('exit', (_, by) => resolve(by)));
    while (!readdirSync(temporary).length) await setTimeout(20);
    child.kill(signal);
    assert.equal(await ended, signal);
    assert.deepEqual(readdirSync(temporary), []);
  }
});

/** A column of texts, 20 px apart, inside a frame of 200x400. */
const HEIGHT = 16, ROWS = [20, 56, 92, 128];
const column = {
  id: '1:1', name: 'List', type: 'FRAME', layoutMode: 'VERTICAL', itemSpacing: 20, paddingTop: 20, paddingLeft: 20,
  absoluteBoundingBox: { x: 500, y: 300, width: 200, height: 400 },
  children: ROWS.map((y, i) => ({ id: `2:${i}`, name: `Row ${i}`, type: 'VECTOR', absoluteBoundingBox: { x: 520, y: 300 + y, width: 80, height: HEIGHT } })),
};

/** Draws each row as its own pattern, `down[i]` px below its place. */
function screen(down: number[] = [], scale = 1, size = 400, across = 200): Image {
  const [width, height] = [across * scale, Math.round(size * scale)];
  const data = Buffer.alloc(width * height * 4, 255);
  ROWS.forEach((y, row) => {
    const top = Math.round((y + (down[row] ?? 0)) * scale);
    for (let j = 0; j < Math.round(HEIGHT * scale); j++) {
      for (let i = 0; i < Math.round(80 * scale); i++) {
        const [u, v] = [Math.floor(i / scale), Math.floor(j / scale)];
        const level = (u * u * (row + 3) + v * 31 + u * v * (row + 1)) % 180;
        data.fill(level, ((top + j) * width + Math.round(20 * scale) + i) * 4, ((top + j) * width + Math.round(20 * scale) + i) * 4 + 3);
      }
    }
  });
  return { width, height, data };
}

async function spacings(down: number[], more: string[] = [], reply: object = {}, scale = 1): Promise<string[]> {
  writeFileSync(designPng, encode(screen([], scale)));
  const path = join(dir, 'screen.png');
  writeFileSync(path, encode(screen(down, scale)));
  fakeEngine({ scale, ...reply }, column);
  return (await reviewCommand.run(['a.fig', '1:1', path, '--spacing', ...more])).split('\n');
}

const CHECKED = '7 of 7 spacings checked, all within 1 px';
const SAME = [CHECKED, 'no differences found', 'it can miss shifts of 1 px, light borders and small color differences: check the values with underpeel measure'];

test('a capture equal to the design says how many spacings it checked', async () => {
  assert.deepEqual(await spacings([]), SAME);
});

test('without --spacing the review only compares the pixels, and --json has no spacings', async () => {
  const path = join(dir, 'screen.png');
  writeFileSync(path, encode(screen([0, 0, 8, 8])));
  fakeEngine({}, column);
  rmSync(exported, { force: true });
  assert.deepEqual((await reviewCommand.run(['a.fig', '1:1', path])).split('\n'), ['no differences found', BLIND]);
  assert.equal(JSON.parse(await reviewCommand.run(['a.fig', '1:1', path, '--json'])).spacings, undefined);
  assert.equal(existsSync(exported), false);
});

test('a large capture is checked at a lower density, in the same node px', async () => {
  // 1000x1000 at 3x is 9 Mpx.
  writeFileSync(designPng, encode(screen([], 1, 1000, 1000)));
  const path = join(dir, 'large.png');
  writeFileSync(path, encode(screen([0, 0, 2, 2], 3, 1000, 1000)));
  fakeEngine({ scale: 3 }, { ...column, absoluteBoundingBox: { x: 500, y: 300, width: 1000, height: 1000 } });
  const lines = (await reviewCommand.run(['a.fig', '1:1', path, '--spacing'])).split('\n');
  assert.equal(lines[1], '  y Row 1 → Row 2: 20 in the design, 22 on the screen (+2)');
  const argv = (await import('node:fs/promises')).readFile(exported, 'utf8');
  assert.match(await argv, /--scale\n1\n/);
});

test('a gap of 1 px more is tolerated, and 2 px more is one line', async () => {
  assert.deepEqual(await spacings([0, 0, 1, 1]), SAME);
  assert.deepEqual(await spacings([0, 0, 2, 2]), [
    'List [1:1]', '  y Row 1 → Row 2: 20 in the design, 22 on the screen (+2)',
    '1 flexible spacing also differs, not listed while a fixed one differs', '7 of 7 spacings checked', 'no region differs',
  ]);
});

test('a change that pushes the rest of the screen is one line, also past the search window', async () => {
  const line = (from: number, move: number) => `  y Row ${from} → Row ${from + 1}: 20 in the design, ${20 + move} on the screen (${move > 0 ? '+' : ''}${move})`;
  for (const move of [-4, 4, 8]) {
    const lines = await spacings([0, move, move * 2, move * 2]);
    assert.deepEqual(lines.filter(l => l.startsWith('  ')), [line(0, move), line(1, move)], `move ${move}: ${lines.join('; ')}`);
  }
  // A large move counts when the layers below agree. Past the search window, it is not a measure.
  for (const [move, expected] of [[40, [line(0, 40)]], [100, []]] as const) {
    const lines = await spacings([0, move, move, move]);
    assert.deepEqual(lines.filter(l => l.startsWith('  ')), expected, `move ${move}: ${lines.join('; ')}`);
  }
});

test('a tolerance of 1 px holds at any density', async () => {
  for (const scale of [2, 2.625, 3]) {
    assert.ok((await spacings([0, 1, 1, 1], [], {}, scale)).includes(CHECKED), `scale ${scale}`);
    assert.ok((await spacings([0, 2, 2, 2], [], {}, scale)).includes('  y Row 0 → Row 1: 20 in the design, 22 on the screen (+2)'), `scale ${scale}`);
  }
});

test('--ignore takes out the spacings of a layer, and layers not found are counted', async () => {
  const lines = await spacings([0, 0, 8, 8], ['--ignore', '2:2']);
  assert.ok(!lines.some(l => l.includes('Row 2')), lines.join('; '));
  // The last row is out of this capture: a crop takes it.
  const cropped = await spacings([], ['--crop-bottom', '270']);
  assert.ok(cropped.includes('1 layer not found in the capture'), cropped.join('; '));
  // The sides of the frame that the missing row also limits are unknown: it can be the one that moved.
  assert.ok(cropped.includes('3 of 7 spacings checked, no difference above 1 px in them; 4 unknown'), cropped.join('; '));
  assert.ok(cropped.includes('4 spacings were not checked, and it can miss light borders and small color differences: check those with underpeel measure'));
});

test('the limit cuts the lines of spacings, and --json has them all', async () => {
  const lines = await spacings([0, 4, 16, 16], ['--limit', '1']);
  assert.deepEqual(lines.slice(1, 3), ['  y Row 1 → Row 2: 20 in the design, 32 on the screen (+12)', '1 more spacing differs: use --limit 4']);
  assert.ok((await spacings([0, 2, 6, 12], ['--limit', '1'])).includes('2 more spacings differ: use --limit 4'));
  const reply = JSON.parse((await spacings([0, 4, 4, 4], ['--json'])).join(''));
  // The free space at the bottom of the frame took what the gap gained.
  assert.equal(reply.spacings.hidden, 1);
  assert.ok((await spacings([0, 4, 4, 4])).includes('1 flexible spacing also differs, not listed while a fixed one differs'));
  assert.deepEqual([reply.spacings.checked, reply.spacings.total, reply.spacings.differences[0].change, reply.note], [7, 7, 4, undefined]);
  assert.match(JSON.parse((await spacings([], ['--json'])).join('')).note, /^it can miss shifts of 1 px/);
});

test('a capture that cannot be read for the spacings keeps the regions, with a warning', async () => {
  writeFileSync(designPng, encode(screen()));
  fakeEngine({}, column);
  const lines = await review('--spacing');
  assert.equal(lines[0], 'no differences found');
  assert.match(lines.at(-1)!, /^warning: spacings not checked: the capture is not a PNG$/);
});

test('an estimate has a wider tolerance, and the output says which lines and how many rest on it', async () => {
  writeFileSync(designPng, encode(screen()));
  // Boxes of different heights: lines of one height in a stack have no estimate.
  const texts = {
    ...column,
    children: column.children.map((c, i) => ({ ...c, type: 'TEXT', absoluteBoundingBox: { ...c.absoluteBoundingBox, height: HEIGHT + 2 * i } })),
  };
  const run = async (down: number) => {
    const image = screen([0, down, down, down]);
    // Other letters in the second row: the same height of ink, another drawing.
    for (let y = ROWS[1]! + down; y < ROWS[1]! + down + HEIGHT; y++) {
      for (let x = 20; x < 100; x++) image.data.fill((x * 7 + y * y * 13) % 190, (y * 200 + x) * 4, (y * 200 + x) * 4 + 3);
    }
    const path = join(dir, 'other.png');
    writeFileSync(path, encode(image));
    fakeEngine({}, texts);
    return (await reviewCommand.run(['a.fig', '1:1', path, '--spacing'])).split('\n');
  };
  const same = await run(0);
  // Not checked: the right edge of a text aligned to the left, and the left edge, which the row with other letters also limits.
  assert.match(same[0]!, /^5 of 7 spacings checked, no difference above 1 px \(2 px for the \d by estimate\) in them; 2 unknown$/);
  assert.match(same.at(-1)!, /^2 spacings were not checked/);
  assert.ok((await run(3)).includes('  y Row 0 → Row 1: 20 in the design, 23 on the screen (+3) estimate'));
});

test('a capture that starts above the node says so before the spacings', async () => {
  const lines = await spacings([24, 24, 24, 24], [], { uncompared: { below: 48 } });
  assert.equal(lines[0], 'warning: everything is 24 px lower in the capture, which is taller than the node: if it has a status bar, cut it with --crop-top; if not, check the space at the top');
  assert.ok(lines.some(l => l.includes('top → Row 0')), lines.join('; '));
  // A change of one space moves only what comes after it, and a capture of the size of the node has no bars.
  assert.ok(!(await spacings([0, 24, 24, 24], [], { uncompared: { below: 48 } }))[0]!.startsWith('warning'));
  assert.ok(!(await spacings([8, 8, 8, 8]))[0]!.startsWith('warning'));
});

test('the warnings about the layers come together, and a region marks a layer that the engine draws in another way', async () => {
  const at = (id: string) => `Render approximate at node ${id} (effects[0]): Blur sees only the export`;
  fakeEngine({
    regionCount: 2,
    regions: [region('Card', { nodes: [{ id: '1:3', type: 'FRAME', name: 'Card' }, { id: '1:9', type: 'TEXT', name: 'Title' }] }), region('Label')],
    warnings: [
      'font missing', at('1:3'), at('1:4'), at('1:3'), at('1:5'), at('I1:6;2:1'), 'Render skipped at node 1:7 (effects[1].type): Not rendered',
      'Image aa at node 1:8 is not in the .fig; it is drawn empty', 'Image bb at node 1:9 is not in the .fig; it is drawn empty',
    ],
  });
  const lines = await review();
  assert.deepEqual(lines.slice(1), [
    'x=10 y=20 31x40: Card [1:3] (approximate in render), Title [1:9]',
    'x=10 y=20 31x40: Label [1:2]',
    'warning: font missing',
    'warning: Render approximate: Blur sees only the export [1:3, 1:4, 1:5] +1',
    'warning: Render skipped: Not rendered [1:7]',
    'warning: Image not in the .fig; it is drawn empty [1:8, 1:9]',
  ]);
  const { regions } = JSON.parse(await reviewCommand.run(['a.fig', '1:1', capture, '--json'])) as { regions: { layers: { drawn?: string }[] }[] };
  assert.deepEqual(regions.map(r => r.layers.map(l => l.drawn)), [['approximate', undefined], [undefined]]);
});

test('a .json is the tree of a page: only the spacings are checked', async () => {
  const paint = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 } }];
  const line = (id: string, y: number) => ({ id, name: `Text\n${id}`, type: 'TEXT', characters: id, fills: paint, absoluteBoundingBox: { x: 0, y, width: 100, height: 20 } });
  const root = { ...LEAF, layoutMode: 'VERTICAL', itemSpacing: 10, children: [line('a', 0), line('b', 30), line('c', 60)] };
  fakeEngine({}, root);
  const page = join(dir, 'page.json');
  const show = (gap: number, last = 'c', width = 100) => writeFileSync(page, JSON.stringify({ underpeel: 'page', root: [0, 0, width, 200],
    items: ['a', 'b', last].map((text, i) => ({ kind: 'text', text, box: [0, i * (20 + (i ? gap : 0)), 100, i === 2 && last !== 'c' ? 90 : 20] })) }));
  show(14);
  const found = await reviewCommand.run(['design.fig', '1:1', page]);
  assert.match(found, /^Frame \[1:1\]\n {2}y Text a → Text b: 10 in the design, 14 on the screen \(\+4\)/);
  show(10, 'c', 120);
  const equal = await reviewCommand.run(['design.fig', '1:1', page]);
  assert.match(equal, /^warning: the page is 120 px wide and the node is 100: /);
  assert.match(equal, / {2}right → Text a: 0 in the design, 20 on the screen \(\+20\)/);
  show(10);
  assert.match(await reviewCommand.run(['design.fig', '1:1', page]), /^6 of 6 spacings checked, all within 1 px\nthis checks only positions: /);
  const { total, checked } = JSON.parse(await reviewCommand.run(['design.fig', '1:1', page, '--json'])) as { total: number; checked: number };
  assert.ok(checked > 0 && checked <= total);
  writeFileSync(page, JSON.stringify({ underpeel: 'page', root: [0, 0, 100, 200], items: [] }));
  assert.equal(await reviewCommand.run(['design.fig', '1:1', page]), 'not compared: only 0 of the 3 layers of the node were found on the page. '
    + 'Check the node, the page and the selector of the script\nnot found on the page: Text a [a], Text b [b], Text c [c]');
  await assert.rejects(reviewCommand.run(['design.fig', '1:1', page, '--strict']), new UsageError('--strict is for a PNG capture'));
  await assert.rejects(reviewCommand.run(['design.fig', '1:1', page, '--ignore=-x']), UsageError);
  await assert.rejects(reviewCommand.run(['design.fig', '1:1', join(dir, 'none.json')]), /capture not found/);
  fakeEngine({}, { ...LEAF, absoluteBoundingBox: null });
  await assert.rejects(reviewCommand.run(['design.fig', '1:1', page]), /has no size/);
});

test('a .xml is the tree of an Android screen, and needs its density', async () => {
  const paint = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 } }];
  const line = (id: string, y: number) => ({ id, name: id, type: 'TEXT', characters: id, fills: paint, absoluteBoundingBox: { x: 0, y, width: 100, height: 20 } });
  fakeEngine({}, { ...LEAF, layoutMode: 'VERTICAL', itemSpacing: 10, children: [line('a', 0), line('b', 30), line('c', 60)] });
  const tree = join(dir, 'screen.xml');
  const show = (gap: number, last = 'c') => writeFileSync(tree, `<hierarchy><node bounds="[0,0][200,400]" resource-id="list">${['a', 'b', last].map((text, i) =>
    `<node class="android.widget.TextView" text="${text}" bounds="[0,${i * (40 + gap)}][200,${i * (40 + gap) + 40}]"/>`).join('')}</node></hierarchy>`);
  const run = (...more: string[]) => reviewCommand.run(['design.fig', '1:1', tree, ...more]);
  show(28);
  assert.match(await run('--density', '320'), /y a → b: 10 in the design, 14 on the screen \(\+4\)\n/);
  show(12);
  assert.match(await run('--density', '320', '--root', 'list'), /y a → b: 10 in the design, 6 on the screen \(-4\), or a padding in the view\n/);
  show(20, 'other words that are long');
  assert.match(await run('--density', '160'), /^warning: the screen is 200 wide and the node is 100: /);
  writeFileSync(tree, '<hierarchy><node bounds="[0,0][200,400]"/></hierarchy>');
  assert.match(await run('--density', '320'), /^not compared: only 0 of the 3 layers of the node were found on the screen\. Check the node, the screen and --root\nnot found on the screen: /);
  const printed = join(dir, 'tree.txt');
  writeFileSync(printed, `Node #1 at (l=0.0, t=0.0, r=200.0, b=400.0)px\n${['a', 'b', 'c'].map((text, i) => ` |-Node #2 at (l=0.0, t=${i * 68}.0, r=200.0, b=${i * 68 + 40}.0)px\n | Text = '[${text}]'\n`).join('')}`);
  assert.match(await reviewCommand.run(['design.fig', '1:1', printed, '--density', '320']), /y a → b: 10 in the design, 14 on the screen \(\+4\)\n/);
  await assert.rejects(run(), /give --density N, the number of `adb shell wm density`/);
  await assert.rejects(run('--density', '2.6'), UsageError);
  await assert.rejects(run('--density', '320', '--strict'), new UsageError('--strict is for a PNG capture'));
  await assert.rejects(reviewCommand.run(['design.fig', '1:1', join(dir, 'a.png'), '--density', '320']), new UsageError('--density is for the .xml or .txt of the screen of an app'));
});

test('a .txt of XCUITest is the tree of an iOS screen, in points', async () => {
  const paint = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 } }];
  const line = (id: string, y: number) => ({ id, name: id, type: 'TEXT', characters: id, fills: paint, absoluteBoundingBox: { x: 0, y, width: 100, height: 20 } });
  fakeEngine({}, { ...LEAF, layoutMode: 'VERTICAL', itemSpacing: 10, children: [line('a', 0), line('b', 30), line('c', 60)] });
  const printed = join(dir, 'ios.txt');
  writeFileSync(printed, `Element subtree:\n →Application, pid: 1\n    Window (Main), 0x1, {{0.0, 0.0}, {100.0, 200.0}}\n${['a', 'b', 'c'].map((text, i) => `      StaticText, 0x2, {{0.0, ${i * 34}.0}, {100.0, 20.0}}, label: '${text}'\n`).join('')}`);
  assert.match(await reviewCommand.run(['design.fig', '1:1', printed]), /y a → b: 10 in the design, 14 on the screen \(\+4\)\n/);
  await assert.rejects(reviewCommand.run(['design.fig', '1:1', printed, '--density', '320']), new UsageError('the tree of an iOS screen is in points: leave --density out'));
});

test('--page-script gives the script, with no file and no engine', async () => {
  assert.match(await reviewCommand.run(['--page-script', '#root > *']), /\("#root > \*"\)$/);
  await assert.rejects(reviewCommand.run(['--page-script', 'a', 'b']), UsageError);
});
