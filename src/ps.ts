/**
 * What macOS says about a process. It has no /proc and does not apply `ulimit -v`, so underpeel asks `ps`, which takes
 * about 5 ms.
 */
import { execFile, execFileSync } from 'node:child_process';

const PS = '/bin/ps';
/** Milliseconds between two looks at the memory of a process. */
const EVERY = 100;

/** When a process started, to the second, or undefined when it ended or there is no answer. */
export function startedAt(pid: number): string | undefined {
  try {
    // The language and the time zone change the text, and two runs of underpeel can have others.
    const env = { LC_ALL: 'C', TZ: 'UTC' };
    return execFileSync(PS, ['-o', 'lstart=', '-p', String(pid)], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Calls `over` once, when the process uses more than `limit` MB. It looks from time to time, so a short peak can pass.
 * The result ends the watch.
 */
export function watchMemory(pid: number, limit: number, over: () => void): () => void {
  let ended = false;
  const look = (): void => {
    execFile(PS, ['-o', 'rss=', '-p', String(pid)], (_, kb) => {
      if (ended) return;
      if (Number(kb) / 1024 > limit) over();
      else timer = setTimeout(look, EVERY);
    });
  };
  let timer = setTimeout(look, EVERY);
  return () => {
    ended = true;
    clearTimeout(timer);
  };
}
