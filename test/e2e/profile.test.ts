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
const dir = mkdtempSync(join(tmpdir(), 'underpeel-profile-'));
after(() => rmSync(dir, { recursive: true, force: true }));
// Invented values. The names are components of the public file.
writeFileSync(join(dir, 'underpeel.json'), JSON.stringify({
  profiles: { android: { 'Text Link List Item': { top: 4, bottom: 4 } }, ios: { 'Text Strong': { bottom: 32 } } },
}));
const cli = (...args: string[]) => run(process.execPath, [CLI, ...args], { cwd: dir });
const failure = (code: number, message: RegExp) => (e: { code?: number; stderr?: string }) =>
  e.code === code && message.test(e.stderr ?? '');

assert.ok(existsSync(SAMPLE), 'run `npm run samples` first');

test('--platform shows what to apply in the footer and names the component without a profile', async () => {
  const { stdout } = await cli('measure', SAMPLE, FOOTER, '--platform', 'android');
  assert.match(stdout, /y Title → Text Link List Item: 28 = 16 padding in Title \+ 12 gap → apply 24$/m);
  assert.match(stdout, /y Text Link List Item → Text Link List Item: 12 = 12 gap → apply 4 ×6$/m);
  assert.match(stdout, /^no profile: "Text Link List", "Text Strong"$/m);
});

test('--platform warns about a name that two components have', async () => {
  // Invented value. In this field, Search is the name of the field and of its icon.
  writeFileSync(join(dir, 'menu.json'), JSON.stringify({ profiles: { android: { Search: { top: 4 } } } }));
  const { stdout } = await cli('measure', SAMPLE, 'I321:9978;348:13771', '--platform', 'android', '--config', 'menu.json');
  assert.equal(stdout.match(/^same name, different components: "Search"$/gm)?.length, 1);
  const json = await cli('measure', SAMPLE, 'I321:9978;348:13771', '--platform', 'android', '--config', 'menu.json', '--json');
  assert.deepEqual((JSON.parse(json.stdout) as { sameName: string[] }).sameName, ['Search']);
});

test('a discount larger than the space is a conflict', async () => {
  const { stdout } = await cli('measure', SAMPLE, FOOTER, '--platform', 'ios');
  assert.match(stdout, /y Title → Text Link List Item: 28 = 16 padding in Title \+ 12 gap → conflict -4$/m);
});

test('--platform --json has apply, the discounts and the components without a profile', async () => {
  const { stdout } = await cli('measure', SAMPLE, FOOTER, '--platform', 'android', '--json');
  const result = JSON.parse(stdout) as { spacings: { apply: number; discounts: unknown[] }[]; noProfile: string[] };
  assert.deepEqual(result.noProfile, ['Text Link List', 'Text Strong']);
  assert.ok(result.spacings.some(s => s.apply === 4 && s.discounts.length === 2));
  assert.ok(result.spacings.every(s => typeof s.apply === 'number'));
});

test('an unknown platform lists the ones in the file', async () => {
  await assert.rejects(cli('measure', SAMPLE, FOOTER, '--platform', 'web'), failure(1, /no profile for platform "web"\. Available: android, ios/));
});

test('a file without profiles says what to add', async () => {
  writeFileSync(join(dir, 'empty.json'), '{}');
  await assert.rejects(cli('measure', SAMPLE, FOOTER, '--platform', 'android', '--config', 'empty.json'), failure(1, /empty\.json: no "profiles"\. Add/));
});

test('--config without --platform exits with code 2', async () => {
  await assert.rejects(cli('measure', SAMPLE, FOOTER, '--config', 'empty.json'), failure(2, /--config needs --platform/));
});
