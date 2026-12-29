/**
 * What macOS says about a process. It has no /proc and does not apply `ulimit -v`, so underpeel asks the programs
 * of the system.
 */
import { execFile, execFileSync, type ExecFileException } from 'node:child_process';
import { debug } from './debug.ts';

const PS = '/bin/ps';
/** Milliseconds between two looks at the memory of a process. */
const EVERY = 100;
/** Milliseconds after which a program gives no answer. */
const SLOW = 2000;
/** Looks that fail one after the other before underpeel gives up. */
const FAILURES = 5;

/** When a process started, to the second, or undefined when it ended or there is no answer. */
export function startedAt(pid: number): string | undefined {
  try {
    // The language and the time zone change the text, and two runs of underpeel can have others.
    const env = { LC_ALL: 'C', TZ: 'UTC' };
    return execFileSync(PS, ['-o', 'lstart=', '-p', String(pid)], { env, encoding: 'utf8', timeout: SLOW, killSignal: 'SIGKILL', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || undefined;
  } catch {
    return undefined;
  }
}

/** The programs that say the memory of a process. */
const READERS = { footprint: '/usr/bin/footprint', ps: PS };

/**
 * Gives the memory that a process uses, in MB, or undefined when it ended. With an error, there is no answer.
 * `footprint` counts what macOS compressed, and takes about 25 ms. `ps` does not: with little free memory, a process of
 * 913 MB had 447 MB. So `ps` answers only when `footprint` does not, and then `partial` is true. A sandbox always denies
 * `ps`, which runs as root.
 */
export function memoryOf(pid: number, answer: (mb: number | undefined, error?: Error, partial?: boolean) => void, { footprint, ps } = READERS): void {
  ask(footprint, ['-p', String(pid), '-f', 'bytes'], (_, said) => {
    // For an id that ended, it looks for a program with the number in its name: the answer has to name the id.
    const bytes = new RegExp(`\\[${pid}\\]:.*Footprint: (\\d+) B`).exec(said)?.[1];
    if (bytes !== undefined) return answer(Number(bytes) / 1024 / 1024);
    ask(ps, ['-o', 'rss=', '-p', String(pid)], (error, kb, problem) => {
      // An exit with no words is how `ps` says that the process ended.
      if (error && (typeof error.code !== 'number' || problem.trim())) answer(undefined, error);
      // A process that is ending has 0.
      else answer(Number(kb) / 1024 || undefined, undefined, true);
    });
  });
}

function ask(program: string, args: string[], answer: (error: ExecFileException | null, said: string, problem: string) => void): void {
  try {
    execFile(program, args, { timeout: SLOW, killSignal: 'SIGKILL' }, answer);
  } catch (error) {
    // Node throws here when the system denies the program.
    answer(error as ExecFileException, '', '');
  }
}

/**
 * Calls `over` once, when the process uses more than `limit` MB. It looks from time to time, so a short peak can pass.
 * When no program answers many times in a row, it calls `blind` once and ends: a sandbox can deny them. The result ends
 * the watch.
 */
export function watchMemory(pid: number, limit: number, over: () => void, blind: (why: string) => void, readers = READERS): () => void {
  let ended = false;
  let failures = 0;
  let told = false;
  const look = (): void => memoryOf(pid, (mb, error, partial) => {
    if (ended) return;
    if (partial && mb !== undefined && !told) {
      told = true;
      debug('footprint gives no answer: the memory comes from ps, without the part that macOS compressed');
    }
    // One slow answer is what a computer with little memory gives, when the limit matters most.
    failures = error ? failures + 1 : 0;
    if (error && failures === FAILURES) blind((error as NodeJS.ErrnoException).code?.toString() ?? error.message);
    else if (mb !== undefined && mb > limit) over();
    else timer = setTimeout(look, EVERY);
  }, readers);
  let timer = setTimeout(look, EVERY);
  return () => {
    ended = true;
    clearTimeout(timer);
  };
}
