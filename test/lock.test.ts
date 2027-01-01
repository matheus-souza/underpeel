import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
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

test('the turn names the engine before ps answers, and then also its start time', async () => {
  const path = folder();
  const engines = (): unknown[] => readdirSync(path).flatMap(name => (JSON.parse(readFileSync(join(path, name), 'utf8')) as object[]).slice(1));
  const during: unknown[] = [];
  const system = { proc: join(path, 'no-proc'), ps: (pid: number) => { during.push(pid, ...engines()); return 'today'; } };
  const release = await acquire(path, 5, never, system);
  assert.ok(typeof release === 'function');
  release.engine(process.pid);
  const [asked, { until, ...named }] = during as [number, { until: number }];
  assert.ok(until > Date.now());
  assert.deepEqual([asked, named], [process.pid, { pid: process.pid }]);
  assert.deepEqual(engines(), [{ pid: process.pid, start: 'today', until }]);
  release();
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

const entry = (pid: number, more: object = {}): object => ({ pid, ...more });
const content = (...entries: object[]): string => JSON.stringify(entries);
const minutes = (n: number): number => Date.now() + n * 60_000;
/** No process has an id above the limit of Linux and macOS. */
const NOBODY = 999_999_999;

test('the turn of a process that ended, or of another process with its id, does not hold', async () => {
  const owners = [content(entry(NOBODY, { start: '1' })), 'free', 'not an owner',
    ...(process.platform === 'linux' ? [content(entry(process.pid, { start: '1' }))] : [])];
  for (const owner of owners) {
    const path = folder();
    writeFileSync(join(path, 'turn.7'), owner);
    (await taken(path, 0.5))();
    assert.deepEqual(readdirSync(path), ['turn.8']);
  }
});

test('without /proc, a live owner holds the turn until its time ends, and not after', async () => {
  const system = { proc: join(root, 'no-proc') };
  const held = folder();
  writeFileSync(join(held, 'turn.1'), content(entry(process.pid, { until: minutes(1) })));
  assert.equal(await acquire(held, 0.1, never, system), 'late');
  const past = folder();
  // Another program has the id now.
  writeFileSync(join(past, 'turn.1'), content(entry(process.pid, { until: minutes(-1) })));
  assert.ok(typeof await acquire(past, 0.1, never, system) === 'function');
});

test('without /proc, the turn says until when it is valid: the time limit of the engine and some more', async () => {
  const path = folder();
  const release = await acquire(path, 100, never, { proc: join(root, 'no-proc') }) as () => void;
  const [owner] = JSON.parse(readFileSync(join(path, 'turn.1'), 'utf8')) as [{ pid: number; until: number }];
  assert.equal(owner.pid, process.pid);
  assert.ok(owner.until > Date.now() + 100_000 && owner.until < Date.now() + 200_000);
  release();
});

test('the turn of an owner in another PID namespace holds until its time ends', async () => {
  for (const [until, result] of [[minutes(1), 'late'], [minutes(-1), 'function']] as const) {
    const path = folder();
    writeFileSync(join(path, 'turn.1'), content(entry(NOBODY, { start: '1', until, ns: 'pid:[1]' })));
    const turn = await acquire(path, 0.1, never);
    assert.equal(typeof turn === 'function' ? 'function' : turn, process.platform === 'linux' ? result : 'function');
  }
});

test('the turn is free only when the owner and its engine ended', async () => {
  const path = folder();
  writeFileSync(join(path, 'turn.1'), content(entry(NOBODY), entry(process.pid)));
  assert.equal(await acquire(path, 0.1, never), 'late');
  writeFileSync(join(path, 'turn.1'), content(entry(NOBODY), entry(NOBODY)));
  (await taken(path, 0.1))();
});

test('only the files with a number are turns', async () => {
  const path = folder();
  for (const name of ['turn.x', 'turn.9.old', 'turn.']) writeFileSync(join(path, name), 'junk');
  (await taken(path, 0.1))();
  assert.ok(readdirSync(path).includes('turn.1'));
});

test('without hard links, the turn still holds one process at a time', async () => {
  const system = { link: (): never => { throw Object.assign(new Error('no links'), { code: 'EPERM' }); } };
  const path = folder();
  const release = await acquire(path, 1, never, system) as () => void;
  assert.equal(await acquire(path, 0.1, never, system), 'late');
  release();
  (await acquire(path, 0.1, never, system) as () => void)();
});

test('a file of a turn that is still empty belongs to who creates it, for some seconds', async () => {
  const path = folder();
  writeFileSync(join(path, 'turn.1'), '');
  assert.equal(await acquire(path, 0.1, never), 'late');
  const old = new Date(Date.now() - 60_000);
  utimesSync(join(path, 'turn.1'), old, old);
  (await taken(path, 0.1))();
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
  assert.match(readFileSync(join(path, 'turn.1'), 'utf8'), new RegExp(`^\\[\\{"pid":${dead.pid},`));
  const inside = join(path, 'inside');
  const said = await Promise.all([1, 2, 3, 4, 5, 6].map(() => text(holder(path, inside, 50).stdout)));
  assert.deepEqual(said, Array(6).fill('in\n'));
});

test('a turn that cannot be written when it ends does not stay with its owner', async () => {
  const path = folder();
  const release = await taken(path);
  const [name] = readdirSync(path);
  // The draft of the release cannot be written, as on a full disk.
  for (let n = 1; n < 1000; n++) mkdirSync(join(path, `draft.${process.pid}.${n}`));
  release();
  assert.equal(readFileSync(join(path, name!), 'utf8'), '');
  for (let n = 1; n < 1000; n++) rmSync(join(path, `draft.${process.pid}.${n}`), { recursive: true });
  const old = new Date(Date.now() - 11_000);
  utimesSync(join(path, name!), old, old);
  (await taken(path))();
});
