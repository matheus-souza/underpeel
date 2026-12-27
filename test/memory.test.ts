import assert from 'node:assert/strict';
import { totalmem } from 'node:os';
import { afterEach, test } from 'node:test';
import { FLOOR, inheritedLimit, limitFor, memoryFrom, memoryLimit, overhead, reserve } from '../src/memory.ts';

const GB = 1024 ** 3;
const inherited = process.env['UNDERPEEL_MEMORY'];
afterEach(() => {
  if (inherited === undefined) delete process.env['UNDERPEEL_MEMORY'];
  else process.env['UNDERPEEL_MEMORY'] = inherited;
});

const meminfo = (mb: number): string => `MemTotal: 1 kB\nMemFree: 1 kB\nMemAvailable:    ${mb * 1024} kB\n`;

test('the free memory is the available one, or what the cgroup still gives when that is less', () => {
  // Without a limit, constrainedMemory is 0 or a huge number, and availableMemory can be only the unused memory.
  for (const group of [0, 2 ** 64]) {
    assert.deepEqual(memoryFrom(meminfo(3000), 8 * GB, group, GB / 4), { total: 8192, free: 3000 });
  }
  assert.deepEqual(memoryFrom(meminfo(3000), 8 * GB, 2 * GB, GB), { total: 2048, free: 1024 });
  assert.deepEqual(memoryFrom(meminfo(500), 8 * GB, 2 * GB, GB), { total: 2048, free: 500 });
  assert.equal(memoryFrom('', 8 * GB, 0, 0), undefined);
});

test('the limit is the free memory less the reserve, plus what the engine takes only as address space', () => {
  assert.equal(reserve(4096), 512);
  assert.equal(reserve(16_384), 1639);
  assert.equal(overhead(12), 128);
  assert.equal(limitFor({ total: 8192, free: 3000 }, 12), 3000 - 820 + 128);
});

test('with little free memory, the limit does not go below the floor, which reads a small file', () => {
  for (const free of [0, 100, 800]) assert.equal(limitFor({ total: 8192, free }, 1), FLOOR);
});

test('the limit that the process already has is read in MB', () => {
  const limits = (soft: string) => `Limit                     Soft Limit           Hard Limit           Units\nMax address space         ${soft}            unlimited            bytes\n`;
  assert.equal(inheritedLimit(limits('1048576000')), 1000);
  assert.equal(inheritedLimit(limits('unlimited')), Infinity);
  assert.equal(inheritedLimit(''), Infinity);
});

test('UNDERPEEL_MEMORY sets the limit, and only a whole number of MB above 0', () => {
  process.env['UNDERPEEL_MEMORY'] = '700';
  assert.equal(memoryLimit('linux'), 700);
  for (const value of ['0', '-1', '1.5', '1e3', '0x10', 'abc', ' 5', '99999999999999999999']) {
    process.env['UNDERPEEL_MEMORY'] = value;
    for (const platform of ['linux', 'darwin']) {
      assert.throws(() => memoryLimit(platform), { message: `UNDERPEEL_MEMORY takes a whole number of MB above 0, not "${value}"` });
    }
  }
});

test('a UNDERPEEL_MEMORY above the memory of the computer is said once on stderr', t => {
  const error = t.mock.method(console, 'error', () => {});
  const computer = Math.floor(totalmem() / 1024 / 1024);
  process.env['UNDERPEEL_MEMORY'] = String(computer + 1);
  memoryLimit('linux');
  memoryLimit('linux');
  assert.deepEqual(error.mock.calls.map(call => call.arguments[0]),
    [`underpeel: UNDERPEEL_MEMORY is ${computer + 1} MB, and this computer has ${computer} MB`]);
});

test('macOS has no limit, and Linux has one from its free memory', () => {
  delete process.env['UNDERPEEL_MEMORY'];
  assert.equal(memoryLimit('darwin'), undefined);
  if (process.platform === 'linux') assert.ok(memoryLimit()! >= FLOOR);
});
