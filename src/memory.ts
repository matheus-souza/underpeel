import { readFileSync } from 'node:fs';
import { availableParallelism, totalmem } from 'node:os';
import { join, resolve } from 'node:path';

/** How much memory the engine can use. Every number here is in MB. */

const MB = 1024 * 1024;

export interface Memory {
  /** Of the computer, or of the cgroup when it has a lower limit. */
  total: number;
  /** What a program can still take, without swap. */
  free: number;
}

/** The smallest UNDERPEEL_MEMORY. Below it, not even the shell that starts the engine is sure to run. */
export const MINIMUM = 128;

/**
 * The smallest limit that underpeel sets itself. Measured with the public sample of 8 MB, a search needs 528 MB with one
 * core, 557 with four and 620 with twelve. Every other command needs less.
 */
export const floor = (cores: number): number => 640 + 8 * cores;

/** What stays for the system and the other programs. */
export const reserve = (total: number): number => Math.max(512, Math.ceil(total / 10));

/**
 * The limit counts address space, and the engine takes more of it than of memory: measured, 35 MB with one core and
 * 123 MB with twelve.
 */
export const overhead = (cores: number): number => 32 + 8 * cores;

export const limitFor = ({ total, free }: Memory, cores: number): number =>
  Math.max(Math.min(floor(cores), total), free - reserve(total) + overhead(cores));

/**
 * `meminfo` is /proc/meminfo. `group` is the memory limit of the cgroup, with 0 or a huge number without one, and
 * `left` is what that cgroup still gives. All three are in bytes, apart from the file.
 */
export function memoryFrom(meminfo: string, total: number, group: number, left: number): Memory | undefined {
  const kb = /^MemAvailable:\s+(\d+) kB$/m.exec(meminfo)?.[1];
  if (kb === undefined) return undefined;
  const limited = group > 0 && group < total;
  return {
    total: Math.floor((limited ? group : total) / MB),
    // Without a limit, `left` can be only the unused memory, which is far less than the available one.
    free: Math.floor(Math.min(Number(kb) * 1024, limited ? left : Infinity) / MB),
  };
}

const read = (path: string): string => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
};

/** A limit of a cgroup, in bytes. `max` and a file that is not there are no limit. */
const limitIn = (text: string): number => Number(text.trim() || Infinity) || Infinity;

/**
 * The lowest limit of the cgroup of the process and of its parents, and what is left under it, in bytes. `cgroups` is
 * /proc/self/cgroup and `root` is /sys/fs/cgroup. The inactive file cache counts as used there, but the kernel takes it
 * back when a program asks for memory. Undefined when the files of the cgroup are not there.
 */
export function groupOf(cgroups: string, root: string): { limit: number; left: number } | undefined {
  // A line of version 1 names its controllers, and the one of version 2 starts with `0::`.
  const old = /^\d+:(?:[^:\n]*,)?memory(?:,[^:\n]*)?:(.*)$/m.exec(cgroups)?.[1];
  const path = old ?? /^0::(.*)$/m.exec(cgroups)?.[1];
  if (path === undefined) return undefined;
  const base = old === undefined ? resolve(root) : resolve(root, 'memory');
  const [limits, usage, cache] = old === undefined
    ? [['memory.max', 'memory.high'], 'memory.current', 'inactive_file']
    : [['memory.limit_in_bytes'], 'memory.usage_in_bytes', 'total_inactive_file'];
  let found: { limit: number; left: number } | undefined;
  // In a container, the path can be the one of the host: then only the files of the root are there.
  for (let at = resolve(base, `.${path}`); at.startsWith(base); at = resolve(at, '..')) {
    const used = read(join(at, usage)).trim();
    if (!used) continue;
    const limit = Math.min(...limits.map(name => limitIn(read(join(at, name)))));
    const free = Number(new RegExp(`^${cache} (\\d+)$`, 'm').exec(read(join(at, 'memory.stat')))?.[1] ?? 0);
    found = {
      limit: Math.min(limit, found?.limit ?? Infinity),
      left: Math.min(Math.max(0, limit - Number(used) + free), found?.left ?? Infinity),
    };
  }
  return found;
}

/** True when an engine that stays open would take the memory that the next one needs. */
export function isTight(memory: Memory | undefined = readMemory()): boolean {
  return memory !== undefined && memory.free < floor(availableParallelism()) + reserve(memory.total);
}

export function readMemory(): Memory | undefined {
  const group = groupOf(read('/proc/self/cgroup'), '/sys/fs/cgroup')
    ?? { limit: process.constrainedMemory(), left: process.availableMemory() };
  return memoryFrom(read('/proc/meminfo'), totalmem(), group.limit, group.left);
}

/** The limit of address space that this process already has, from /proc/self/limits. */
export function inheritedLimit(limits: string): number {
  const bytes = /^Max address space\s+(\d+)\s/m.exec(limits)?.[1];
  return bytes === undefined ? Infinity : Math.floor(Number(bytes) / MB);
}

/** The value of UNDERPEEL_MEMORY. */
function given(): number | undefined {
  const text = process.env['UNDERPEEL_MEMORY'];
  if (!text) return undefined;
  const value = Number(text);
  // `ulimit` takes KB, and a larger number does not fit in it.
  if (!(/^\d+$/.test(text) && value >= MINIMUM && value <= 2 ** 40)) {
    throw new Error(`UNDERPEEL_MEMORY takes a whole number of MB of ${MINIMUM} or more, not "${text}"`);
  }
  return value;
}

let warned = false;

/**
 * The address space that the engine gets, or undefined where the system sets no limit: macOS does not apply one, and a
 * Linux without /proc/meminfo gives no number to start from.
 */
export function memoryLimit(platform: string = process.platform, memory: Memory | undefined = readMemory()): number | undefined {
  const asked = given();
  // In a container, its limit and not the memory of the host.
  const there = memory?.total ?? Math.floor(totalmem() / MB);
  if (asked !== undefined && asked > there && !warned) {
    warned = true;
    console.error(`underpeel: UNDERPEEL_MEMORY is ${asked} MB, and the computer or its container has ${there} MB`);
  }
  if (platform !== 'linux') return undefined;
  const own = asked ?? (memory && limitFor(memory, availableParallelism()));
  return own === undefined ? undefined : Math.min(own, inheritedLimit(read('/proc/self/limits')));
}

/**
 * The memory in use above which underpeel stops the engine, or undefined where the system applies `memoryLimit`. macOS
 * says no amount of free memory that holds: it compresses and swaps. So without UNDERPEEL_MEMORY it is half of all.
 */
export function watchedLimit(platform: string = process.platform, total = Math.floor(totalmem() / MB)): number | undefined {
  if (platform !== 'darwin') return undefined;
  return given() ?? Math.max(Math.min(floor(availableParallelism()), total), Math.floor(total / 2));
}
