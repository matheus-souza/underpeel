import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { promisify } from 'node:util';

const SAMPLE = 'samples/simple-design-system.fig';
const FOOTER = '175:4454';
const run = promisify(execFile);
const cli = (...args: string[]) => run(process.execPath, ['src/cli.ts', ...args]);

assert.ok(existsSync(SAMPLE), 'run `npm run samples` first');

test('measures the footer of the Simple Design System', async () => {
  const { stdout } = await cli('measure', SAMPLE, FOOTER);
  assert.match(stdout, /y Title → Text Link List Item: 28 = 16 padding in Title \+ 12 gap/);
  assert.match(stdout, /x Title → Text Link List: 134 = 118 free in Title \+ 16 gap/);
});

test('an unknown node fails with a message and exit code 1', async () => {
  await assert.rejects(cli('measure', SAMPLE, '999999:1'), (e: { code?: number; stderr?: string }) =>
    e.code === 1 && /^underpeel: /.test(e.stderr ?? ''));
});

test('wrong arguments print the usage and exit with code 2', async () => {
  for (const args of [[], ['nope'], ['measure', SAMPLE], ['measure', SAMPLE, FOOTER, '--bad']]) {
    await assert.rejects(cli(...args), (e: { code?: number; stderr?: string }) =>
      e.code === 2 && /underpeel measure <file\.fig>/.test(e.stderr ?? ''));
  }
});
