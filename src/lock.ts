import { linkSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { startedAt } from './ps.ts';

/**
 * One turn at a time among all the processes that use one folder. The turn is the file with the highest number. It
 * names its owner and then the engine of the owner, and says `free` when the owner gave it back. The turn holds while
 * one of the two lives. A process takes the turn when it creates the next number, which only one can do. So two
 * processes that find the same dead owner do not both enter, and no process removes the file of another one that lives.
 */

const NAME = /^turn\.(\d+)$/;
const POLL = 20;
/** Milliseconds of wait before underpeel says that it waits. */
const QUIET = 2000;
/** Milliseconds after the time limit of the engine in which a process with no start time still holds its turn. */
const SLACK = 30_000;
/** Milliseconds for which an empty file belongs to who creates it. */
const CREATING = 10_000;

/** A process, as the file of the turn names it. */
interface Owner {
  pid: number;
  /** When the process started, from /proc or, for an engine on macOS, from `ps`: the same id with another start is another process. */
  start?: string | undefined;
  /** When the turn ends for a process whose start cannot be checked, in milliseconds since 1970. */
  until: number;
  /** The PID namespace, from /proc: the id of a process of another one says nothing here. */
  ns?: string | undefined;
}

export interface System {
  proc?: string;
  link?: (from: string, to: string) => void;
  /** The start time of a process where there is no /proc. */
  ps?: (pid: number) => string | undefined;
}

/** Gives the turn back. `engine` adds the process of the engine to the turn. */
export type Turn = (() => void) & { engine(pid: number): void };

const held = new Set<() => void>();
let drafts = 0;

/** The start time of a process, `Z` for one that ended and was not collected, or undefined without /proc. */
function startOf(pid: number, proc: string): string | undefined {
  try {
    const stat = readFileSync(`${proc}/${pid}/stat`, 'utf8');
    // The name of the program comes before, in parentheses, and can have spaces.
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return fields[0] === 'Z' ? 'Z' : fields[19];
  } catch {
    return undefined;
  }
}

/** It costs a process, so only the engine has it: not each look at the turn. */
const startInPs = (pid: number): string | undefined => process.platform === 'darwin' ? startedAt(pid) : undefined;

/** As `startOf`, and on macOS from `ps`. */
const engineStart = (pid: number, proc: string): string | undefined => startOf(pid, proc) ?? startInPs(pid);

function namespaceOf(proc: string): string | undefined {
  try {
    return readlinkSync(`${proc}/self/ns/pid`);
  } catch {
    return undefined;
  }
}

const describe = (pid: number, seconds: number, proc: string): Owner =>
  ({ pid, start: startOf(pid, proc), until: Date.now() + seconds * 1000 + SLACK, ns: namespaceOf(proc) });

function alive({ pid, start, until, ns }: Owner, proc: string): boolean {
  if (!(pid > 0)) return false;
  const here = namespaceOf(proc);
  if (ns && here && ns !== here) return Date.now() < until;
  try {
    process.kill(pid, 0);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EPERM') return false;
  }
  const now = startOf(pid, proc);
  if (now === 'Z') return false;
  if (now !== undefined && start) return now === start;
  // Without a start time, another program can have the id: the turn ends with its time.
  return !(Date.now() >= until);
}

/** The processes that the turn names, or none when it is free or says something else. */
function ownersIn(content: string): Owner[] {
  try {
    const owners: unknown = JSON.parse(content);
    return Array.isArray(owners) ? owners as Owner[] : [];
  } catch {
    return [];
  }
}

/** No process has this id, or another process has it now. Without a start time, only the first is sure. */
function gone({ pid, start }: Owner, proc: string): boolean {
  try {
    process.kill(pid, 0);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EPERM') return true;
  }
  const now = startOf(pid, proc);
  return now === 'Z' || (now !== undefined && start !== undefined && now !== start);
}

/**
 * An engine past its time limit, of an underpeel that was killed. Its start time and namespace say that the id is still
 * the one of that engine.
 */
function stuckOf([owner, engine]: Owner[], proc: string): Owner | undefined {
  return owner && engine?.start && Date.now() >= engine.until && engine.ns === namespaceOf(proc) && gone(owner, proc)
    && engineStart(engine.pid, proc) === engine.start ? engine : undefined;
}

/** The engine of an underpeel that was killed. Nothing else stops it. */
function orphanOf([owner, engine]: Owner[], proc: string): Owner | undefined {
  return owner && engine && !alive(owner, proc) && alive(engine, proc) ? engine : undefined;
}

function busy(file: string, proc: string): boolean {
  const content = readFileSync(file, 'utf8');
  if (!content) return Date.now() - statSync(file).mtimeMs < CREATING;
  const owners = ownersIn(content);
  const stuck = stuckOf(owners, proc);
  if (stuck) {
    try {
      process.kill(stuck.pid, 'SIGKILL');
    } catch {
      // It ended by itself.
    }
    return false;
  }
  return owners.some(owner => alive(owner, proc));
}

/**
 * The process id of the engine that holds the turn after its underpeel was killed. On macOS, `alive` has no start time:
 * without this look, an error could name another program that has the id now.
 */
export function orphanIn(folder: string, proc = '/proc'): number | undefined {
  try {
    const orphan = orphanOf(ownersIn(readFileSync(join(folder, `turn.${Math.max(...numbers(folder))}`), 'utf8')), proc);
    const now = orphan?.start && process.platform === 'darwin' ? startedAt(orphan.pid) : undefined;
    return now !== undefined && now !== orphan?.start ? undefined : orphan?.pid;
  } catch {
    return undefined;
  }
}

const numbers = (folder: string): number[] => readdirSync(folder).flatMap(name => {
  const number = NAME.exec(name)?.[1];
  return number === undefined ? [] : [Number(number)];
});

const draftIn = (folder: string): string => join(folder, `draft.${process.pid}.${++drafts}`);

/** Changes the content of the turn in one step: an empty file would hold the turn. On a failure it changes nothing and returns false. */
function replace(folder: string, file: string, content: string): boolean {
  const draft = draftIn(folder);
  try {
    writeFileSync(draft, content);
    renameSync(draft, file);
    return true;
  } catch {
    try {
      rmSync(draft, { force: true });
    } catch {
      // A draft that stays holds nothing.
    }
    return false;
  }
}

/** Creates the file with its content, and returns false when it is there already. */
function create(folder: string, file: string, content: string, link: (from: string, to: string) => void): boolean {
  const draft = draftIn(folder);
  writeFileSync(draft, content);
  try {
    // A link puts the file there with its content, or fails when the number is taken.
    link(draft, file);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') return false;
    // A file system without hard links. The file is empty for a moment, and an empty new file is a turn that holds.
    try {
      writeFileSync(file, content, { flag: 'wx' });
    } catch (again) {
      if ((again as NodeJS.ErrnoException).code === 'EEXIST') return false;
      throw again;
    }
  } finally {
    rmSync(draft, { force: true });
  }
  return true;
}

/** The file of the turn, or undefined when another process has it. It throws when the folder cannot be written. */
function take(folder: string, owner: Owner, proc: string, link: (from: string, to: string) => void): string | undefined {
  const before = numbers(folder);
  const last = Math.max(0, ...before);
  const file = (n: number): string => join(folder, `turn.${n}`);
  if (last) {
    try {
      if (busy(file(last), proc)) return undefined;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw e;
    }
  }
  const mine = file(last + 1);
  if (!create(folder, mine, JSON.stringify([owner]), link)) return undefined;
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

/** The turn that holds nothing, for a folder that cannot be written. */
const free = (): Turn => Object.assign(() => {}, { engine: () => {} });

/**
 * Waits for the turn, for at most `seconds`, which is also the time limit of the engine. The result gives it back.
 * `cancelled` ends the wait. Without a folder that can be written, the turn is free: a lock must not stop the tool.
 */
export async function acquire(
  folder: string, seconds: number, cancelled: () => boolean, { proc = '/proc', link = linkSync, ps = startInPs }: System = {},
): Promise<Turn | 'cancelled' | 'late'> {
  const since = Date.now();
  let said = false;
  for (;;) {
    if (cancelled()) return 'cancelled';
    const owner = describe(process.pid, seconds, proc);
    let mine: string | undefined;
    try {
      mkdirSync(folder, { recursive: true });
      mine = take(folder, owner, proc, link);
    } catch {
      return free();
    }
    if (mine !== undefined) {
      const file = mine;
      const release = Object.assign((): void => {
        held.delete(release);
        if (replace(folder, file, 'free')) return;
        try {
          // The disk is full. To empty the file needs no space, and an empty turn ends soon.
          truncateSync(file);
        } catch {
          // The folder is gone, and the turn with it.
        }
      }, {
        engine(pid: number): void {
          // When it fails, the turn keeps only its owner.
          const engine = describe(pid, seconds, proc);
          const name = (start = engine.start): boolean => replace(folder, file, JSON.stringify([owner, { ...engine, start }]));
          // On macOS the engine runs already, and `ps` takes some milliseconds: a kill in them must not free the turn.
          name();
          const start = engine.start ?? ps(pid);
          if (start !== engine.start) name(start);
        },
      });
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
