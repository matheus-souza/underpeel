import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { promisify } from 'node:util';

const SAMPLE = 'samples/simple-design-system.fig';
const run = promisify(execFile);
const find = async (...args: string[]) => (await run(process.execPath, ['src/cli.ts', 'find', ...args])).stdout.trimEnd().split('\n');

assert.ok(existsSync(SAMPLE), 'run `npm run samples` first');

test('finds nodes by name, 10 by default, and says how to see more', async () => {
  const lines = await find(SAMPLE, 'Footer');
  // The engine stops a search after 15 s. On a machine without free CPU, the output then says it is incomplete.
  assert.equal(lines.length, 11, lines.join('\n'));
  assert.equal(lines[0], '175:4454 INSTANCE Footer (Examples > "" > Examples / Home Page > Platform=Desktop)');
  assert.equal(lines.at(-1), 'more results: use --limit 40');
});

test('finds a text inside an instance', async () => {
  const lines = await find(SAMPLE, 'Use cases', '--limit', '1');
  assert.match(lines[0] ?? '', /^I175:4454;\S+ TEXT .*Footer > Text Link List > Title/);
});

test('--json returns the results and whether there are more', async () => {
  const reply = JSON.parse((await find(SAMPLE, 'Footer', '--limit', '1', '--json')).join('\n'));
  assert.deepEqual(reply, {
    results: [{ id: '175:4454', type: 'INSTANCE', name: 'Footer', path: ['Examples', '', 'Examples / Home Page', 'Platform=Desktop'] }],
    more: true,
    excluded: 1,
    complete: true,
  });
});

test('--type component shows the variant set before the instances', async () => {
  const lines = await find(SAMPLE, 'Button', '--type', 'component');
  assert.equal(lines[0], '4185:3778 COMPONENT_SET Button (Buttons > "")');
  const types = lines.slice(0, -1).map(line => line.split(' ')[1]);
  assert.ok(types.every(type => ['COMPONENT', 'COMPONENT_SET', 'INSTANCE'].includes(type!)), types.join());
  assert.equal(lines.at(-1), 'more results: use --limit 40');
});

test('no result says so and exits with code 0', async () => {
  assert.deepEqual(await find(SAMPLE, 'zzzzqqqq'), ['no results for "zzzzqqqq"']);
});

test('a match in hidden layers is not reported as missing', async () => {
  assert.match((await find(SAMPLE, 'Hint'))[0] ?? '', /^no results for "Hint" \(\d+ in hidden layers or internal pages\)$/);
});

test('a query that starts with a dash goes after --', async () => {
  assert.deepEqual(await find(SAMPLE, '--', '-zzzzqqqq'), ['no results for "-zzzzqqqq"']);
  assert.match((await find(SAMPLE, '--', '--image'))[0] ?? '', /image/i);
});

test('wrong find arguments exit with code 2', async () => {
  for (const args of [[SAMPLE], [SAMPLE, ''], [SAMPLE, ' '], [SAMPLE, 'a', 'b'], [SAMPLE, 'a', '--limit', '0'], [SAMPLE, 'a', '--limit', '201'], [SAMPLE, 'a', '--limit', 'x'], [SAMPLE, 'a', '--type', 'text']]) {
    await assert.rejects(find(...args), (e: { code?: number; stderr?: string }) =>
      e.code === 2 && /underpeel find <file\.fig>/.test(e.stderr ?? ''));
  }
});
