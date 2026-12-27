import { readFileSync } from 'node:fs';
import { availableParallelism, totalmem } from 'node:os';

/** How much memory the engine can use. Every number here is in MB. */

const MB = 1024 * 1024;

export interface Memory {
  /** Of the computer, or of the cgroup when it has a lower limit. */
  total: number;
  /** What a program can still take, without swap. */
  free: number;
}

/** The smallest limit that underpeel sets itself. The engine needs 320 to 510 to read the public samples. */
export const FLOOR = 512;

/** What stays for the system and the other programs. */
export const reserve = (total: number): number => Math.max(512, Math.ceil(total / 10));

/**
 * The limit counts address space, and the engine takes more of it than of memory: measured, 35 MB with one core and
 * 123 MB with twelve.
 */
export const overhead = (cores: number): number => 32 + 8 * cores;

export const limitFor = ({ total, free }: Memory, cores: number): number =>
  Math.max(FLOOR, free - reserve(total) + overhead(cores));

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

export const readMemory = (): Memory | undefined =>
  memoryFrom(read('/proc/meminfo'), totalmem(), process.constrainedMemory(), process.availableMemory());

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
  if (!(/^\d+$/.test(text) && value > 0 && value <= 2 ** 40)) {
    throw new Error(`UNDERPEEL_MEMORY takes a whole number of MB above 0, not "${text}"`);
  }
  return value;
}

let warned = false;

/**
 * The address space that the engine gets, or undefined where underpeel sets no limit: macOS does not apply one, and a
 * Linux without /proc/meminfo gives no number to start from.
 */
export function memoryLimit(platform: string = process.platform): number | undefined {
  const asked = given();
  const computer = Math.floor(totalmem() / MB);
  if (asked !== undefined && asked > computer && !warned) {
    warned = true;
    console.error(`underpeel: UNDERPEEL_MEMORY is ${asked} MB, and this computer has ${computer} MB`);
  }
  if (platform !== 'linux') return undefined;
  const memory = asked === undefined ? readMemory() : undefined;
  const own = asked ?? (memory && limitFor(memory, availableParallelism()));
  return own === undefined ? undefined : Math.min(own, inheritedLimit(read('/proc/self/limits')));
}
