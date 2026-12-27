/** What the end-to-end tests of the cut share: the engine on the whole file, and on the cut of it, byte by byte. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { promisify } from 'node:util';
import { cutFile } from '../../src/fig/cut-file.ts';

const run = promisify(execFile);
const launcher = join(dirname(createRequire(import.meta.url).resolve('@runkids/figlens/package.json')), 'bin', 'figlens.js');

/** The output of the engine, or its error message. */
export async function engine(...args: string[]): Promise<string> {
  const given = process.env['UNDERPEEL_ENGINE'];
  const [file, first] = given ? [given, []] : [process.execPath, [launcher]];
  try {
    return (await run(file, [...first, ...args], { maxBuffer: 512 * 1024 * 1024 })).stdout;
  } catch (error) {
    return `failed: ${(error as { stderr: string }).stderr}`;
  }
}

export async function cutDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'underpeel-cut-'));
  after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

let made = 0;
export function cut(dir: string, file: string, ...ids: string[]): string {
  const out = join(dir, `${made++}.fig`);
  const result = cutFile(file, ids, out);
  assert.ok(result.cut, result.cut ? '' : result.reason);
  return out;
}

/** The answer of `nodes --ids`: one line for each id, in the order of the ids. */
export const lines = async (file: string, ids: string[]): Promise<string[]> => (await engine('nodes', file, '--ids', ...ids)).trim().split('\n');

interface Sample {
  file: string;
  /** Nodes of the file, the first ones for the comparisons of images. */
  nodes: string[];
  /** How many layers inside an instance to take from the answers. */
  inner: number;
}

export function compareCut({ file, nodes, inner }: Sample): void {
  const images = nodes.slice(0, 6);

  test(`${file}: the nodes of the cut are those of the file, byte by byte`, async t => {
    const dir = await cutDir();
    const whole = await lines(file, nodes);
    const inside = whole.flatMap(line => line.match(/(?<="id":")I[\d:;]+/g)?.at(-1) ?? []).slice(0, inner);
    assert.equal(inside.length, inner);
    const all = [...nodes, ...inside];
    const expected = [...whole, ...await lines(file, inside)];
    for (const [i, id] of all.entries()) {
      const [line] = await lines(cut(dir, file, id), [id]);
      assert.ok(!expected[i]!.startsWith('{"error"'), expected[i]);
      assert.ok(line === expected[i], `node ${id} differs`);
    }
    t.diagnostic(`${all.length} nodes`);
    assert.deepEqual(await lines(cut(dir, file, ...all), all), expected, 'one cut of all the ids');
    const [first] = nodes as [string];
    assert.ok(await engine('nodes', cut(dir, file, first), first) === await engine('nodes', file, first), 'the single form');
  });

  test(`${file}: the images and their comparison are the same on the cut`, async () => {
    const dir = await cutDir();
    for (const id of images) {
      const [whole, part] = [join(dir, `${id.replace(':', '-')}.png`), join(dir, `${id.replace(':', '-')}-cut.png`)];
      assert.doesNotMatch(await engine('export', file, id, whole), /^failed/);
      assert.doesNotMatch(await engine('export', cut(dir, file, id), id, part), /^failed/);
      assert.ok((await readFile(whole)).equals(await readFile(part)), `the image of ${id} differs`);
    }
    // The image of the first node is the capture: of that node, and of a narrower one, which has regions to report over the full page.
    const [first, second] = images as [string, string];
    const capture = join(dir, `${first.replace(':', '-')}.png`);
    for (const id of [first, second]) {
      const compared = await engine('compare-image', file, id, capture, '--limit', '50', '--full-page');
      assert.doesNotMatch(compared, /^failed/);
      assert.equal(await engine('compare-image', cut(dir, file, id), id, capture, '--limit', '50', '--full-page'), compared);
    }
  });

  test(`${file}: the variables of a node, and the error of a node that is not there, are the same`, async () => {
    const dir = await cutDir();
    for (const id of images) {
      assert.equal(await engine('variables', cut(dir, file, id), id), await engine('variables', file, id), id);
    }
    for (const id of ['999999:1', `I${nodes[0]};999999:1`, 'I999999:1;999999:2']) {
      const missing = await engine('nodes', file, id);
      assert.match(missing, /^failed: figlens: node .* not found/);
      assert.equal(await engine('nodes', cut(dir, file, id), id), missing);
    }
  });

  test(`${file}: the commands of the whole file do not take a cut`, async () => {
    const dir = await cutDir();
    const part = cut(dir, file, nodes[0]!);
    for (const args of [['tree'], ['variables']]) {
      const [command] = args as [string];
      assert.notEqual(await engine(command, part), await engine(command, file), command);
    }
  });
}
