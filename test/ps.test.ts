import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { startedAt, watchMemory } from '../src/ps.ts';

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
    const stop = watchMemory(child.pid!, 100_000, () => { below++; });
    const end = watchMemory(child.pid!, 1, () => { ended++; });
    end();
    let above = 0;
    await new Promise<void>(resolve => watchMemory(child.pid!, 200, () => {
      above++;
      resolve();
    }));
    await sleep(300);
    stop();
    assert.deepEqual([above, below, ended], [1, 0, 0]);
  } finally {
    child.kill('SIGKILL');
  }
});
