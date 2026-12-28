/**
 * What macOS says about a process. It has no /proc and does not apply `ulimit -v`, so underpeel asks `ps`, which takes
 * about 5 ms.
 */
import { execFile, execFileSync } from 'node:child_process';

const PS = '/bin/ps';
/** Milliseconds between two looks at the memory of a process. */
const EVERY = 100;
/** Milliseconds after which `ps` gives no answer. */
const SLOW = 2000;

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

/**
 * Calls `over` once, when the process uses more than `limit` MB. It looks from time to time, so a short peak can pass.
 * When `ps` itself fails, it calls `blind` once and ends: a sandbox can deny it. The result ends the watch.
 */
export function watchMemory(pid: number, limit: number, over: () => void, blind: (why: string) => void, ps = PS): () => void {
  let ended = false;
  const fail = (error: Error): void => {
    ended = true;
    blind((error as NodeJS.ErrnoException).code?.toString() ?? error.message);
  };
  const look = (): void => {
    try {
      execFile(ps, ['-o', 'rss=', '-p', String(pid)], { timeout: SLOW, killSignal: 'SIGKILL' }, (error, kb, said) => {
        if (ended) return;
        // An exit with no words is how `ps` says that the process ended.
        if (error && (typeof error.code !== 'number' || said.trim())) fail(error);
        else if (Number(kb) / 1024 > limit) over();
        else timer = setTimeout(look, EVERY);
      });
    } catch (error) {
      // Node throws here when the system denies the program.
      fail(error as Error);
    }
  };
  let timer = setTimeout(look, EVERY);
  return () => {
    ended = true;
    clearTimeout(timer);
  };
}
