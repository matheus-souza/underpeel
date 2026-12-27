import { linkSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

/**
 * One turn at a time among all the processes that use one folder. The turn is the file with the highest number. It
 * holds the process id of its owner and the start time of that process, and it is empty when the owner gave it back.
 * A process takes the turn when it creates the next number, which only one can do. So two processes that find the same
 * dead owner do not both enter, and no process removes the file of another one that lives.
 */

const PREFIX = 'turn.';
const POLL = 20;
/** Milliseconds of wait before underpeel says that it waits. */
const QUIET = 2000;

const held = new Set<() => void>();
let drafts = 0;

/** The start time of a process, `Z` for one that ended and was not collected, or undefined without /proc. */
function startOf(pid: number): string | undefined {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    // The name of the program comes before, in parentheses, and can have spaces.
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return fields[0] === 'Z' ? 'Z' : fields[19];
  } catch {
    return undefined;
  }
}

function alive(owner: string): boolean {
  const [id, start] = owner.split(' ');
  const pid = Number(id);
  if (!(pid > 0)) return false;
  try {
    process.kill(pid, 0);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EPERM') return false;
  }
  const now = startOf(pid);
  // A different start time is another process with the same id.
  return now === undefined || !start || now === start;
}

const numbers = (folder: string): number[] => readdirSync(folder)
  .flatMap(name => name.startsWith(PREFIX) ? [Number(name.slice(PREFIX.length))] : []);

/** The file of the turn, or undefined when another process has it. It throws when the folder cannot be written. */
function take(folder: string): string | undefined {
  const before = numbers(folder);
  const last = Math.max(0, ...before);
  const file = (n: number): string => join(folder, `${PREFIX}${n}`);
  if (last) {
    let owner: string;
    try {
      owner = readFileSync(file(last), 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw e;
    }
    if (alive(owner)) return undefined;
  }
  const mine = file(last + 1);
  // A link puts the file there with its content, or fails when the number is taken.
  const draft = join(folder, `draft.${process.pid}.${++drafts}`);
  writeFileSync(draft, `${process.pid} ${startOf(process.pid) ?? ''}`);
  try {
    linkSync(draft, mine);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') return undefined;
    throw e;
  } finally {
    rmSync(draft, { force: true });
  }
  // The list was old, and the turn went on to a higher number: this one is not the turn.
  if (Math.max(...numbers(folder)) > last + 1) {
    rmSync(mine, { force: true });
    return undefined;
  }
  for (const n of before) rmSync(file(n), { force: true });
  return mine;
}

/** Gives back every turn of this process, for a process that ends by a signal. */
export function releaseAll(): void {
  for (const release of held) release();
}

/**
 * Waits for the turn, for at most `seconds`. The result gives it back. `cancelled` ends the wait. Without a folder
 * that can be written, the turn is free: a lock must not stop the tool.
 */
export async function acquire(folder: string, seconds: number, cancelled: () => boolean): Promise<(() => void) | 'cancelled' | 'late'> {
  const since = Date.now();
  let said = false;
  for (;;) {
    if (cancelled()) return 'cancelled';
    let mine: string | undefined;
    try {
      mkdirSync(folder, { recursive: true });
      mine = take(folder);
    } catch {
      return () => {};
    }
    if (mine !== undefined) {
      const release = (): void => {
        held.delete(release);
        try {
          writeFileSync(mine, '');
        } catch {
          // The folder is gone, and the turn with it.
        }
      };
      held.add(release);
      return release;
    }
    const waited = Date.now() - since;
    if (waited >= seconds * 1000) return 'late';
    if (!said && waited >= QUIET) {
      said = true;
      console.error('underpeel: waiting for another underpeel process to finish with the engine');
    }
    await sleep(POLL);
  }
}
