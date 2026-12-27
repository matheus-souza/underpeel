import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { text } from 'node:stream/consumers';
import { acquire, releaseAll } from '../src/lock.ts';

const root = mkdtempSync(join(tmpdir(), 'underpeel-lock-'));
after(() => rmSync(root, { recursive: true, force: true }));
const folder = (): string => mkdtempSync(join(root, 'case-'));
const never = (): boolean => false;
const taken = async (path: string, seconds = 5): Promise<() => void> => {
  const release = await acquire(path, seconds, never);
  assert.ok(typeof release === 'function', String(release));
  return release;
};

test('one turn at a time: the next one waits for the release', async () => {
  const path = folder();
  const release = await taken(path);
  assert.equal(await acquire(path, 0.1, never), 'late');
  const next = taken(path);
  release();
  (await next)();
  assert.equal(readdirSync(path).length, 1);
});

test('a cancel ends the wait at once', async () => {
  const path = folder();
  const release = await taken(path);
  let cancelled = false;
  const since = Date.now();
  setTimeout(() => { cancelled = true; }, 50);
  assert.equal(await acquire(path, 60, () => cancelled), 'cancelled');
  assert.ok(Date.now() - since < 1000);
  release();
});

test('after 2 s of wait, a line on stderr says so, once', async t => {
  const error = t.mock.method(console, 'error', () => {});
  const path = folder();
  const release = await taken(path);
  assert.equal(await acquire(path, 2.2, never), 'late');
  assert.deepEqual(error.mock.calls.map(call => call.arguments[0]),
    ['underpeel: waiting for another underpeel process to finish with the engine']);
  release();
});

test('releaseAll gives back every turn of the process', async () => {
  const path = folder();
  await taken(path);
  releaseAll();
  (await taken(path, 0.1))();
});

test('the turn of a process that ended, or of another process with its id, does not hold', async () => {
  // No process has an id above the limit of Linux and macOS.
  const owners = ['999999999 1', '', 'not an owner', ...(process.platform === 'linux' ? [`${process.pid} 1`] : [])];
  for (const owner of owners) {
    const path = folder();
    writeFileSync(join(path, 'turn.7'), owner);
    (await taken(path, 0.5))();
    assert.deepEqual(readdirSync(path), ['turn.8']);
  }
});

test('without a folder that can be written, the turn is free', async () => {
  const file = join(folder(), 'file');
  writeFileSync(file, '');
  const first = await taken(join(file, 'under-a-file'), 0);
  (await taken(join(file, 'under-a-file'), 0))();
  first();
});

/** A process that takes the turn, writes, and gives it back after `ms`, unless a kill comes first. */
function holder(path: string, log: string, ms: number) {
  const code = `
    import { appendFileSync, mkdirSync, rmdirSync } from 'node:fs';
    import { acquire } from ${JSON.stringify(new URL('../src/lock.ts', import.meta.url).href)};
    const release = await acquire(${JSON.stringify(path)}, 20, () => false);
    console.log('in');
    try { mkdirSync(${JSON.stringify(log)}); } catch { console.log('overlap'); }
    setTimeout(() => { rmdirSync(${JSON.stringify(log)}); release(); }, ${ms});`;
  return spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
}

test('processes that find the same dead owner do not enter together', { timeout: 60_000 }, async () => {
  const path = folder();
  const dead = holder(path, join(path, 'first'), 60_000);
  await new Promise(resolve => dead.stdout.once('data', resolve));
  const closed = new Promise(resolve => dead.once('close', resolve));
  dead.kill('SIGKILL');
  await closed;
  assert.match(readFileSync(join(path, 'turn.1'), 'utf8'), new RegExp(`^${dead.pid} `));
  const inside = join(path, 'inside');
  const said = await Promise.all([1, 2, 3, 4, 5, 6].map(() => text(holder(path, inside, 50).stdout)));
  assert.deepEqual(said, Array(6).fill('in\n'));
});
