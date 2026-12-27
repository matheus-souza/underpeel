import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { promisify } from 'node:util';

const SAMPLE = 'samples/simple-design-system.fig';
const run = promisify(execFile);

assert.ok(existsSync(SAMPLE), 'run `npm run samples` first');

/** macOS applies no memory limit. */
const linux = { skip: process.platform !== 'linux' };
const measure = (env: Record<string, string>) =>
  run(process.execPath, ['src/cli.ts', 'measure', SAMPLE, '175:4454'], { env: { ...process.env, ...env } });

test('with a limit of 250 MB, only the engine ends on the whole file, and the error says what to do', linux, async () => {
  await assert.rejects(measure({ UNDERPEEL_MEMORY: '250', UNDERPEEL_CUT: 'off' }), (e: { code: number; stderr: string }) => {
    assert.equal(e.code, 1);
    // Another test can have the turn of the engine.
    assert.equal(e.stderr.replace(/^underpeel: waiting for another .*\n/, ''), 'underpeel: the engine ran out of memory (it could use 250 MB).\n'
      + 'Close other programs, or use a copy of the .fig with only this page (in Figma, File > Save local copy), or set UNDERPEEL_MEMORY (MB)\n');
    return true;
  });
});

test('with the same limit, the cut lets the engine measure the node', linux, async () => {
  assert.match((await measure({ UNDERPEEL_MEMORY: '250' })).stdout, /28 = 16 padding in Title \+ 12 gap/);
});

test('a search of the whole file that runs out of memory says to search one screen', linux, async () => {
  const search = run(process.execPath, ['src/cli.ts', 'find', SAMPLE, 'Title'], { env: { ...process.env, UNDERPEEL_MEMORY: '250' } });
  await assert.rejects(search, /ran out of memory[^]*A search inside one screen needs much less memory/);
});

test('the limit that underpeel sets reads the sample', async () => {
  assert.match((await measure({ UNDERPEEL_MEMORY: '' })).stdout, /28 = 16 padding in Title \+ 12 gap/);
});
