import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { promisify } from 'node:util';

const SAMPLE = resolve('samples/simple-design-system.fig');
const CLI = resolve('src/cli.ts');
const FOOTER = '175:4454';
const run = promisify(execFile);
const dir = mkdtempSync(join(tmpdir(), 'underpeel-audit-'));
after(() => rmSync(dir, { recursive: true, force: true }));
writeFileSync(join(dir, 'underpeel.json'), JSON.stringify({ scale: [0, 4, 8, 12, 16, 24, 32] }));
const cli = (cwd: string, ...args: string[]) => run(process.execPath, [CLI, ...args], { cwd });

assert.ok(existsSync(SAMPLE), 'run `npm run samples` first');

test('audits the footer of the Simple Design System with underpeel.json from the current folder', async () => {
  const { stdout } = await cli(dir, 'audit', SAMPLE, FOOTER);
  assert.equal(stdout, [
    'Footer [175:4454]: 4 of 28 spacings off scale, 4 skipped (size, alignment or position sets them)',
    'Footer [175:4454] bottom → Text Link List: 160, scale 32',
    'Text Link List [I175:4454;2162:8659] y Title → Text Link List Item: 28, scale 24 or 32 ×3',
    '',
  ].join('\n'));
});

test('--json with --config lists each deviation and exits with code 0', async () => {
  const { stdout } = await cli('.', 'audit', SAMPLE, FOOTER, '--config', join(dir, 'underpeel.json'), '--json');
  const result = JSON.parse(stdout) as { deviations: { nearest: number[] }[]; checked: number; skipped: number };
  assert.deepEqual(result.deviations.map(d => d.nearest), [[32], [24, 32], [24, 32], [24, 32]]);
  assert.deepEqual([result.checked, result.skipped], [28, 4]);
});

test('without a scale, lists the values that the footer uses and the gap variables, and exits with code 0', async () => {
  writeFileSync(join(dir, 'empty.json'), '{}');
  const { stdout } = await cli(dir, 'audit', SAMPLE, FOOTER, '--config', 'empty.json');
  assert.equal(stdout, [
    'Footer [175:4454]: no scale, 6 values in 28 declared spacings, 4 skipped (size, alignment or position sets them)',
    'gap variables in this file: 0, 2, 4, 6, 8, 12, 16, 24, 32, 48, 60, 64, 96, 160',
    '12 ×18: Text Link List [I175:4454;2162:8659] y Text Link List Item → Text Link List Item',
    '16 ×3: Button List [I175:4454;78:26377] x X Logo → Logo Instagram',
    '28 = 16 + 12 ×3: Text Link List [I175:4454;2162:8659] y Title → Text Link List Item',
    '32 ×2: Footer [175:4454] top → Title',
    '24 ×1: Title [I175:4454;9640:4285] y Figma → Button List',
    '160 ×1: Footer [175:4454] bottom → Text Link List',
    '',
  ].join('\n'));
});

test('audit without a node exits with code 2', async () => {
  await assert.rejects(cli(dir, 'audit', SAMPLE), (e: { code?: number }) => e.code === 2);
});

test('centered content and space between are not deviations', async () => {
  for (const node of ['197:28233', '321:11074']) {
    const { stdout } = await cli(dir, 'audit', SAMPLE, node, '--json');
    const { deviations } = JSON.parse(stdout) as { deviations: { spacing: { outer?: number; outerPadding?: number; gapSource?: string } }[] };
    for (const { spacing: s } of deviations) assert.ok(s.gapSource === 'declared' || s.outer === s.outerPadding, JSON.stringify(s));
  }
});
