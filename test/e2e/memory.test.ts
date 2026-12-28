import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { promisify } from 'node:util';

const SAMPLE = 'samples/simple-design-system.fig';
const run = promisify(execFile);

assert.ok(existsSync(SAMPLE), 'run `npm run samples` first');

/** The peak of these is too short for macOS, where underpeel looks at the memory from time to time. */
const linux = { skip: process.platform !== 'linux' };
const measure = (env: Record<string, string>) =>
  run(process.execPath, ['src/cli.ts', 'measure', SAMPLE, '175:4454'], { env: { ...process.env, ...env } });

test('with a limit of 250 MB, only the engine ends on the whole file, and the error says what to do', linux, async () => {
  await assert.rejects(measure({ UNDERPEEL_MEMORY: '250', UNDERPEEL_CUT: 'off' }), (e: { code: number; stderr: string }) => {
    assert.equal(e.code, 1);
    // Another test can have the turn of the engine.
    assert.equal(e.stderr.replace(/^underpeel: waiting for another .*\n/, ''), 'underpeel: the engine ran out of memory (it could use 250 MB).\n'
      + 'Unset UNDERPEEL_CUT: with a cut, the engine reads much less.\n');
    return true;
  });
});

test('with the same limit, the cut lets the engine measure the node', linux, async () => {
  assert.match((await measure({ UNDERPEEL_MEMORY: '250' })).stdout, /28 = 16 padding in Title \+ 12 gap/);
});

test('a search that does not fit in memory goes by groups of pages, and gives the matches of the whole file', async () => {
  const find = async (query: string, env: Record<string, string>) => {
    const { stdout, stderr } = await run(process.execPath, ['src/cli.ts', 'find', SAMPLE, query, '--limit', '200', '--json'],
      { env: { ...process.env, UNDERPEEL_DEBUG: '1', ...env } });
    const { results, more } = JSON.parse(stdout) as { results: { id: string }[]; more: boolean };
    return { results: results.sort((a, b) => a.id < b.id ? -1 : 1), more, grouped: stderr.includes('searching by groups of pages') };
  };
  for (const query of ['cookie', 'text content']) {
    const whole = await find(query, {});
    assert.ok(whole.results.length > 10 && !whole.grouped);
    assert.deepEqual(await find(query, { UNDERPEEL_MEMORY: '250' }), { ...whole, grouped: true });
  }
});

test('the limit that underpeel sets reads the sample', async () => {
  assert.match((await measure({ UNDERPEEL_MEMORY: '' })).stdout, /28 = 16 padding in Title \+ 12 gap/);
});
