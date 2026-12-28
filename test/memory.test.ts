import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, afterEach, test } from 'node:test';
import { floor, groupOf, inheritedLimit, limitFor, memoryFrom, memoryLimit, MINIMUM, overhead, reserve, watchedLimit } from '../src/memory.ts';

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

test('with little free memory, the limit does not go below the floor, which grows with the cores', () => {
  assert.equal(floor(12) > floor(1), true);
  // Measured on the sample of 8 MB: a search with 12 cores needs more than 650 MB.
  assert.ok(floor(12) >= 700);
  for (const cores of [1, 12]) assert.equal(limitFor({ total: 8192, free: 100 }, cores), floor(cores));
  // A container that has less than that.
  assert.equal(limitFor({ total: 512, free: 400 }, 12), 512);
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
  process.env['UNDERPEEL_MEMORY'] = String(MINIMUM);
  assert.equal(memoryLimit('linux'), MINIMUM);
  for (const value of ['1', '5', String(MINIMUM - 1)]) {
    process.env['UNDERPEEL_MEMORY'] = value;
    assert.throws(() => memoryLimit('linux'), { message: `UNDERPEEL_MEMORY takes a whole number of MB of ${MINIMUM} or more, not "${value}"` });
  }
  for (const value of ['-1', '1.5', '1e3', '0x10', 'abc', ' 5', '99999999999999999999']) {
    process.env['UNDERPEEL_MEMORY'] = value;
    for (const platform of ['linux', 'darwin']) {
      assert.throws(() => memoryLimit(platform), { message: `UNDERPEEL_MEMORY takes a whole number of MB of ${MINIMUM} or more, not "${value}"` });
    }
  }
});

test('a UNDERPEEL_MEMORY above the memory of the computer, or of its container, is said once on stderr', t => {
  const error = t.mock.method(console, 'error', () => {});
  process.env['UNDERPEEL_MEMORY'] = '3000';
  memoryLimit('linux', { total: 4096, free: 4096 });
  memoryLimit('linux', { total: 2048, free: 1000 });
  memoryLimit('linux', { total: 2048, free: 1000 });
  assert.deepEqual(error.mock.calls.map(call => call.arguments[0]),
    ['underpeel: UNDERPEEL_MEMORY is 3000 MB, and the computer or its container has 2048 MB']);
});

test('on macOS, underpeel watches a limit: UNDERPEEL_MEMORY, or half of the memory', () => {
  delete process.env['UNDERPEEL_MEMORY'];
  assert.equal(watchedLimit('linux', 16_384), undefined);
  assert.equal(watchedLimit('darwin', 16_384), 8192);
  assert.equal(watchedLimit('darwin', 512), 512);
  process.env['UNDERPEEL_MEMORY'] = '700';
  assert.equal(watchedLimit('darwin', 16_384), 700);
  process.env['UNDERPEEL_MEMORY'] = '2GB';
  assert.throws(() => watchedLimit('darwin'), /UNDERPEEL_MEMORY takes a whole number/);
});

test('macOS applies no limit, and Linux has one from its free memory', () => {
  delete process.env['UNDERPEEL_MEMORY'];
  assert.equal(memoryLimit('darwin'), undefined);
  if (process.platform === 'linux') assert.ok(memoryLimit()! >= floor(1));
});

const root = mkdtempSync(join(tmpdir(), 'underpeel-cgroup-'));
after(() => rmSync(root, { recursive: true, force: true }));
/** A fake /sys/fs/cgroup, with its files by path. */
function cgroups(files: Record<string, string | number>): string {
  const folder = mkdtempSync(join(root, 'fs-'));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), `${content}\n`);
  }
  return folder;
}
const MB = 1024 * 1024;
const stat = (name: string, mb: number): string => `anon 1\nactive_file 5\n${name} ${mb * MB}`;

test('in a cgroup v2 with a limit, the file cache that can leave counts as free', () => {
  const folder = cgroups({ 'a/b/memory.max': 1200 * MB, 'a/b/memory.high': 'max', 'a/b/memory.current': 900 * MB,
    'a/b/memory.stat': stat('inactive_file', 850), 'a/memory.max': 'max', 'a/memory.current': 1, 'a/memory.stat': '' });
  assert.deepEqual(groupOf('0::/a/b\n', folder), { limit: 1200 * MB, left: 1150 * MB });
});

test('the limit of a parent cgroup counts, and memory.high is a limit', () => {
  const folder = cgroups({ 'a/b/memory.max': 'max', 'a/b/memory.current': MB, 'a/b/memory.stat': '',
    'a/memory.max': 'max', 'a/memory.high': 500 * MB, 'a/memory.current': 200 * MB, 'a/memory.stat': stat('inactive_file', 100) });
  assert.deepEqual(groupOf('0::/a/b\n', folder), { limit: 500 * MB, left: 400 * MB });
});

test('a cgroup v1 gives its limit, with its total_inactive_file', () => {
  const folder = cgroups({ 'memory/a/memory.limit_in_bytes': 1000 * MB, 'memory/a/memory.usage_in_bytes': 900 * MB,
    'memory/a/memory.stat': `inactive_file 0\ntotal_inactive_file ${300 * MB}`,
    'memory/memory.limit_in_bytes': '9223372036854771712', 'memory/memory.usage_in_bytes': MB, 'memory/memory.stat': '' });
  assert.deepEqual(groupOf('5:cpu:/a\n4:memory:/a\n0::/a\n', folder), { limit: 1000 * MB, left: 400 * MB });
  // In a container, the path of the host is not there, and the root of the mount is the group.
  assert.equal(groupOf('4:memory:/docker/abc\n', folder)!.limit, Number('9223372036854771712'));
});

test('without the files of the cgroup, there is no answer from them', () => {
  assert.equal(groupOf('0::/a\n', cgroups({ 'x': 1 })), undefined);
  assert.equal(groupOf('', cgroups({ 'x': 1 })), undefined);
  assert.deepEqual(groupOf('0::/a\n', cgroups({ 'a/memory.max': 'max', 'a/memory.current': 1, 'a/memory.stat': '' })),
    { limit: Infinity, left: Infinity });
});
