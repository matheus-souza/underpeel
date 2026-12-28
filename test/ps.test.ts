import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { startedAt, watchMemory } from '../src/ps.ts';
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
    const stop = watchMemory(process.pid, 1, () => said.push('over'), why => said.push(why), ps);
    await sleep(1500);
    stop();
    return said;
  };
  const refused = writeScript(join(dir, 'refused'), 'echo "ps: not permitted" >&2; exit 1');
  const [none, gone, no, ended] = await Promise.all([denied, join(dir, 'gone'), refused, writeScript(join(dir, 'ended'), 'exit 1')].map(watch));
  assert.deepEqual([none, gone, no, ended], [['EACCES'], ['ENOENT'], ['1'], []]);
  // Four failures in a row, then an answer: the watch goes on.
  const count = join(dir, 'count');
  const busy = writeScript(join(dir, 'busy'), `echo x >> '${count}'\n[ "$(grep -c . '${count}')" -lt 5 ] && { echo busy >&2; exit 1; }\necho 999999`);
  assert.deepEqual(await watch(busy), ['over']);
  // As with the EPERM of a sandbox, Node throws before there is a process.
  assert.deepEqual(await watch('no\0name'), ['ERR_INVALID_ARG_VALUE']);
});
