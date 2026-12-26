import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { promisify } from 'node:util';

const SAMPLE = 'samples/simple-design-system.fig';
const FOOTER = '175:4454';
const PLAYGROUND = 'samples/auto-layout-playground.fig';
const run = promisify(execFile);
const cli = (...args: string[]) => run(process.execPath, ['src/cli.ts', ...args]);

assert.ok(existsSync(SAMPLE), 'run `npm run samples` first');

test('measures the footer of the Simple Design System', async () => {
  const { stdout } = await cli('measure', SAMPLE, FOOTER);
  assert.match(stdout, /y Title → Text Link List Item: 28 = 16 padding in Title \+ 12 gap/);
  assert.match(stdout, /x Title → Text Link List: 134 = 118 free in Title \+ 16 gap → apply 16$/m);
  assert.match(stdout, /y Title → Text Link List Item: 28 = 16 padding in Title \+ 12 gap$/m);
});

test('--json has apply only where it differs from the visual spacing', async () => {
  const { stdout } = await cli('measure', SAMPLE, FOOTER, '--json');
  const spacings = JSON.parse(stdout) as { visual: number; apply?: number; discounts?: unknown }[];
  assert.ok(spacings.some(s => s.visual === 134 && s.apply === 16));
  assert.ok(spacings.some(s => s.visual === 28 && s.apply === undefined));
  assert.ok(spacings.every(s => s.apply !== s.visual && s.discounts === undefined));
});

test('the edges of the footer separate declared padding from free space', async () => {
  const { stdout } = await cli('measure', SAMPLE, FOOTER, '--all');
  assert.match(stdout, /bottom → Text Link List: 160 = 160 padding\n/);
  assert.match(stdout, /right → Text Link List: 211 = 32 padding \+ 40 free \+ 139 free in Text Link List/);
});

test('alignment is free space and space between is an auto gap', async () => {
  const cell = await cli('measure', SAMPLE, '197:28233', '--all');
  assert.match(cell.stdout, /top → Colour: 40 = 40 free/);
  const title = await cli('measure', SAMPLE, '321:11074');
  assert.match(title.stdout, /x Figma → Button List: 143\.7 = 143\.7 auto gap/);
});

test('a wrapped grid measures the distance between its lines', async () => {
  const { stdout } = await cli('measure', SAMPLE, 'I175:4453;78:24784', '--all');
  assert.match(stdout, /y lines .+ → .+: 48 = 48 gap/);
});

test('a group without auto layout gives derived gaps', async () => {
  const { stdout } = await cli('measure', PLAYGROUND, '2411:10951');
  assert.match(stdout, /y example → example: 151\.4 = 151\.4 derived gap/);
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

test('--json without --all and without a platform prints a list when no spacing is shown', async () => {
  const { stdout } = await cli('measure', SAMPLE, '197:28233', '--json');
  assert.deepEqual(JSON.parse(stdout), []);
});

test('a button placed by position does not hide the padding of the content', async () => {
  const { stdout } = await cli('measure', SAMPLE, '192:31517', '--all');
  assert.match(stdout, /top → .+: 32 = 32 padding$/m);
  assert.match(stdout, /top → Icon Button: 21 = 8 position \+ 8 padding in component Icon Button \+ 5 free in Icon Button → apply 16, 8 between boxes$/m);
});
