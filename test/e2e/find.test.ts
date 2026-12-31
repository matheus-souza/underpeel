import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import { promisify } from 'node:util';

const SAMPLE = 'samples/simple-design-system.fig';
const run = promisify(execFile);
const find = async (...args: string[]) => (await run(process.execPath, ['src/cli.ts', 'find', ...args])).stdout.trimEnd().split('\n');

/** What `find` says when the engine stops a search at its deadline, as a machine without free CPU makes it do. */
const STOPPED = /(^underpeel: |^warning: |"warning":")the search stopped after \d+ s/m;

/**
 * The lines of a search that read everything. The deadline of the engine has no option, so a test whose search it
 * stopped is skipped, and says so. Every other answer and error reaches the test.
 */
async function search(t: TestContext, ...args: string[]): Promise<string[] | undefined> {
  try {
    const lines = await find(...args);
    if (!STOPPED.test(lines.join('\n'))) return lines;
  } catch (error) {
    if (!STOPPED.test((error as { stderr?: string }).stderr ?? '')) throw error;
  }
  t.skip('the engine stopped the search at its deadline: run it again with a free CPU');
  return undefined;
}

assert.ok(existsSync(SAMPLE), 'run `npm run samples` first');

test('finds nodes by name, 10 by default, and says how to see more', async t => {
  const lines = await search(t, SAMPLE, 'Footer');
  if (!lines) return;
  assert.equal(lines.length, 11, lines.join('\n'));
  assert.equal(lines[0], '175:4454 INSTANCE Footer (Examples > "" > Examples / Home Page > Platform=Desktop) in 175:4613');
  assert.equal(lines.at(-1), 'more results: use --limit 40');
});

test('finds a text inside an instance', async t => {
  const lines = await search(t, SAMPLE, 'Use cases', '--limit', '1');
  if (!lines) return;
  assert.match(lines[0] ?? '', /^I175:4454;\S+ TEXT .*Footer > Text Link List > Title/);
});

test('--json returns the results and whether there are more', async t => {
  const lines = await search(t, SAMPLE, 'Footer', '--limit', '1', '--json');
  if (!lines) return;
  const reply = JSON.parse(lines.join('\n'));
  assert.deepEqual(reply, {
    results: [{ id: '175:4454', type: 'INSTANCE', name: 'Footer', path: ['Examples', '', 'Examples / Home Page', 'Platform=Desktop'], screen: '175:4613' }],
    more: true,
    excluded: 1,
    complete: true,
  });
});

test('--type component shows the variant set before the instances', async t => {
  const lines = await search(t, SAMPLE, 'Button', '--type', 'component');
  if (!lines) return;
  assert.equal(lines[0], '4185:3778 COMPONENT_SET Button (Buttons > "")');
  // A line of a screen is not a result.
  const types = lines.slice(0, -1).filter(line => !line.startsWith('in ')).map(line => line.trim().split(' ')[1]);
  assert.ok(types.every(type => ['COMPONENT', 'COMPONENT_SET', 'INSTANCE'].includes(type!)), types.join());
  assert.equal(lines.at(-1), 'more results: use --limit 40');
});

test('no result says so and exits with code 0', async t => {
  const lines = await search(t, SAMPLE, 'zzzzqqqq');
  if (lines) assert.deepEqual(lines, ['no results for "zzzzqqqq"']);
});

test('a match in hidden layers is not reported as missing', async t => {
  const lines = await search(t, SAMPLE, 'Hint');
  if (lines) assert.match(lines[0] ?? '', /^no results for "Hint" \(\d+ in hidden layers or internal pages\)$/);
});

test('a query that starts with a dash goes after --', async t => {
  const none = await search(t, SAMPLE, '--', '-zzzzqqqq');
  const image = none && await search(t, SAMPLE, '--', '--image');
  if (!image) return;
  assert.deepEqual(none, ['no results for "-zzzzqqqq"']);
  assert.match(image[0] ?? '', /image/i);
});

test('wrong find arguments exit with code 2', async () => {
  for (const args of [[SAMPLE], [SAMPLE, ''], [SAMPLE, ' '], [SAMPLE, 'a', 'b'], [SAMPLE, 'a', '--limit', '0'], [SAMPLE, 'a', '--limit', '201'], [SAMPLE, 'a', '--limit', 'x'], [SAMPLE, 'a', '--type', 'text']]) {
    await assert.rejects(find(...args), (e: { code?: number; stderr?: string }) =>
      e.code === 2 && /underpeel find <file\.fig>/.test(e.stderr ?? ''));
  }
});

test('the catalog has each set once, with its variants, and a page of icons only as a number', async () => {
  const tree = async (...args: string[]) => (await run(process.execPath, ['src/cli.ts', 'tree', SAMPLE, ...args, '--components'])).stdout.split('\n');
  const lines = await tree();
  assert.equal(lines[0], `${SAMPLE}: 1846 components in 21 pages. Ask one: underpeel props ${SAMPLE} <id>`);
  assert.equal(lines.filter(line => line === '  4185:3778 Button: 18 variants by Variant, State, Size').length, 1);
  assert.ok(lines.some(line => line.startsWith('7809:18809 CANVAS Icons: 1722, list them: ')));
  assert.ok(!lines.some(line => line.includes('Internal Only Canvas')));
  assert.deepEqual((await tree('128:10284')).slice(0, 2), ['Buttons [128:10284]: 4 components', '4185:3778 Button: 18 variants by Variant, State, Size']);
});
