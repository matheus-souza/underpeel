import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { memoryOf, startedAt, watchMemory } from '../src/ps.ts';
import { writeScript } from './script.ts';

const unseen = (why: string): void => assert.fail(why);

/** No process has an id above the limit of Linux and macOS. */
const NOBODY = 999_999_999;

test('the start of a process is the same at each look, and a process that ended has none', async () => {
  const child = spawn('/bin/sleep', ['60']);
  try {
    const start = startedAt(child.pid!);
    assert.match(start!, /\d\d:\d\d:\d\d \d{4}$/);
    await sleep(1100);
    assert.equal(startedAt(child.pid!), start);
  } finally {
    child.kill('SIGKILL');
  }
  assert.equal(startedAt(NOBODY), undefined);
});

test('a process above the limit is said once, and one below it or after the end of the watch is not', async () => {
  const child = spawn(process.execPath, ['-e', 'globalThis.a = Buffer.alloc(300 * 1024 * 1024, 1); setInterval(() => {}, 1000)']);
  let below = 0, ended = 0;
  try {
    const stop = watchMemory(child.pid!, 100_000, () => { below++; }, unseen);
    const end = watchMemory(child.pid!, 1, () => { ended++; }, unseen);
    end();
    let above = 0;
    await new Promise<void>(resolve => watchMemory(child.pid!, 200, () => {
      above++;
      resolve();
    }, unseen));
    await sleep(300);
    stop();
    assert.deepEqual([above, below, ended], [1, 0, 0]);
  } finally {
    child.kill('SIGKILL');
  }
});

test('a `ps` that fails is said once, and one that finds no process is not', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'underpeel-ps-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const denied = join(dir, 'denied');
  writeFileSync(denied, '#!/bin/sh\n');
  chmodSync(denied, 0o644);
  const watch = async (ps: string): Promise<string[]> => {
    const said: string[] = [];
    const stop = watchMemory(process.pid, 1, () => said.push('over'), why => said.push(why), { footprint: join(dir, 'gone'), ps });
    await sleep(1500);
    stop();
    return said;
  };
  const refused = writeScript(join(dir, 'refused'), 'echo "ps: not permitted" >&2; exit 1');
  const [none, gone, no, ended] = await Promise.all([denied, join(dir, 'gone'), refused, writeScript(join(dir, 'ended'), 'exit 1')].map(watch));
  assert.deepEqual([none, gone, no, ended], [['EACCES'], ['ENOENT'], ['1'], []]);
  // Four failures in a row, then an answer: the watch goes on. The debug lines say once for each watch that `ps` gave it.
  const lines = t.mock.method(console, 'error', () => {});
  process.env['UNDERPEEL_DEBUG'] = '1';
  t.after(() => { delete process.env['UNDERPEEL_DEBUG']; });
  const count = join(dir, 'count');
  const busy = writeScript(join(dir, 'busy'), `echo x >> '${count}'\n[ "$(grep -c . '${count}')" -lt 5 ] && { echo busy >&2; exit 1; }\necho 999999`);
  assert.deepEqual(await watch(busy), ['over']);
  lines.mock.resetCalls();
  // Many looks below the limit.
  assert.deepEqual(await watch(writeScript(join(dir, 'small'), 'echo 1')), []);
  assert.equal(lines.mock.calls.filter(({ arguments: [text] }) => String(text).includes('the memory comes from ps')).length, 1);
  // As with the EPERM of a sandbox, Node throws before there is a process.
  assert.deepEqual(await watch('no\0name'), ['ERR_INVALID_ARG_VALUE']);
});

test('the memory has the part that macOS compressed, and `ps` answers when `footprint` does not', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'underpeel-ps-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const MB = 1024 * 1024;
  const line = (pid: number, mb: number): string => `echo 'engine 2 [${pid}]: 64-bit    Footprint: ${mb * MB} B (16384 bytes per page)'`;
  // With little free memory, 913 MB in use were 447 MB for `ps`.
  const ps = writeScript(join(dir, 'ps'), `echo ${447 * 1024}`);
  const read = (body: string): Promise<number | undefined> =>
    new Promise(resolve => memoryOf(7, resolve, { footprint: writeScript(join(dir, 'footprint'), body), ps }));
  assert.equal(await read(line(7, 913)), 913);
  assert.equal(await read('echo "footprint: Unable to analyze process with pid 7" >&2; exit 66'), 447);
  // For an id that ended, `footprint` answers about a program with the number in its name.
  assert.equal(await read(line(77, 5000)), 447);
  const ending = writeScript(join(dir, 'ending'), 'echo 0');
  assert.equal(await new Promise(resolve => memoryOf(7, resolve, { footprint: join(dir, 'gone'), ps: ending })), undefined);
  let over = 0;
  const stop = watchMemory(7, 700, () => { over++; }, unseen, { footprint: writeScript(join(dir, 'footprint'), line(7, 913)), ps });
  await sleep(600);
  stop();
  assert.equal(over, 1);
});

test('on macOS, the memory comes from the system, and a process that ended has none', { skip: process.platform !== 'darwin' }, async () => {
  const of = (pid: number): Promise<number | undefined> => new Promise(resolve => memoryOf(pid, resolve));
  const held = Buffer.alloc(200 * 1024 * 1024, 1);
  const mb = await of(process.pid);
  assert.ok(mb! > 200 && mb! < 2000, `${mb} MB`);
  assert.equal(held[0], 1);
  assert.equal(await of(NOBODY), undefined);
});
