/**
 * The answers of the engine on the disk, so that the next command on the same layers does not read the .fig again. They
 * are in a folder that only the person can read. Every failure here means: ask the engine.
 */
import { createHash } from 'node:crypto';
import {
  chmodSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { debug } from './debug.ts';

const MB = 1024 * 1024;
/** The most that the folder has, and the most that one answer has before it is compressed. */
export const MAX_FOLDER = 200 * MB, MAX_ANSWER = 32 * MB;
/** An answer that nobody used for this long goes away. */
export const MAX_DAYS = 7;
/** An answer also depends on our cut: a version that corrects it asks again. */
const { version: VERSION } = createRequire(import.meta.url)('../package.json') as { version: string };
/** The files of this module, and of no other program. The second form is one that was not finished. */
const NAME = /^[0-9a-f]{64}\.gz(?:\.\d+)?$/;

/** The commands of the engine that only answer. The others write a file, or read one more. */
const ONLY_ANSWER = new Set(['nodes', 'tree', 'search', 'variables']);

export const cacheFolder = (): string => process.env['XDG_CACHE_HOME'] || join(homedir(), '.cache');
export const answersFolder = (): string => join(cacheFolder(), 'underpeel', 'answers');

/** False with `UNDERPEEL_CACHE=off`. */
export function answersEnabled(): boolean {
  const value = process.env['UNDERPEEL_CACHE'];
  if (value && value !== 'off') throw new Error(`UNDERPEEL_CACHE takes only "off", not "${value}"`);
  return !value;
}

/** What changes when a file changes. The change time also tells a new content with an old date. */
export function identity(path: string): string {
  const { dev, ino, size, mtimeNs, ctimeNs } = statSync(path, { bigint: true });
  return [dev, ino, size, mtimeNs, ctimeNs].join(' ');
}

/** The name of an answer. `ids` are the nodes of the cut: the same words on another cut have another answer. */
export function answerKey(engine: string, args: string[], ids: string[] | undefined, version = VERSION): string | undefined {
  if (!ONLY_ANSWER.has(args[0]!)) return undefined;
  try {
    return createHash('sha256').update(JSON.stringify([version, identity(engine), identity(args[1]!), args, ids ?? null])).digest('hex');
  } catch {
    return undefined;
  }
}

/** The folder, when it is a real one of this person that nobody else can read. */
function ownFolder(): string | undefined {
  const folder = answersFolder();
  const found = lstatSync(folder, { throwIfNoEntry: false });
  if (!found?.isDirectory() || found.uid !== (process.getuid?.() ?? found.uid)) return undefined;
  if (found.mode & 0o077) chmodSync(folder, 0o700);
  return folder;
}

function discard(path: string): void {
  try {
    rmSync(path, { force: true });
  } catch {
    // The next answer goes over it, or the next sweep tries again.
  }
}

export function savedAnswer(key: string): string | undefined {
  let path: string | undefined;
  try {
    const folder = ownFolder();
    if (folder === undefined) return undefined;
    path = join(folder, `${key}.gz`);
    const data = readFileSync(path);
    // gzip has a checksum: a damaged file is an error.
    const answer = gunzipSync(data, { maxOutputLength: MAX_ANSWER }).toString();
    const now = new Date();
    utimesSync(path, now, now);
    return answer;
  } catch (error) {
    if (path !== undefined && (error as NodeJS.ErrnoException).code !== 'ENOENT') {
      debug('a saved answer cannot be read');
      discard(path);
    }
    return undefined;
  }
}

const NOT_THERE = /^(?:figlens: )?node \S+ not found/;

/** False for an answer that is not complete, has an error, or that the engine stopped for lack of time: the next one can be better. */
function worthSaving(args: string[], answer: string): boolean {
  if (!answer.trim() || Buffer.byteLength(answer) > MAX_ANSWER) return false;
  try {
    for (const line of args.includes('--ids') ? answer.trim().split('\n') : [answer]) {
      const reply = JSON.parse(line) as { error?: unknown } | null;
      // A node that is not there is a fact of the file, as a style of a library.
      if (!reply || (reply.error && !NOT_THERE.test(String(reply.error)))) return false;
    }
  } catch {
    return false;
  }
  return args[0] !== 'search' || !/"code":\s*"deadline"/.test(answer);
}

export function saveAnswer(key: string, args: string[], answer: string): void {
  if (!worthSaving(args, answer)) return;
  let part: string | undefined;
  try {
    mkdirSync(answersFolder(), { recursive: true, mode: 0o700 });
    const folder = ownFolder();
    if (folder === undefined) return;
    const path = join(folder, `${key}.gz`);
    part = `${path}.${process.pid}`;
    writeFileSync(part, gzipSync(answer, { level: 1 }), { mode: 0o600 });
    // Another process sees all of it, or nothing.
    renameSync(part, path);
  } catch (error) {
    debug(`the answer was not saved: ${(error as NodeJS.ErrnoException).code ?? 'error'}`);
    if (part !== undefined) discard(part);
  }
}

interface Saved { path: string; size: number; used: number }

function saved(): Saved[] {
  const folder = ownFolder();
  return folder === undefined ? [] : readdirSync(folder).filter(name => NAME.test(name)).flatMap(name => {
    const path = join(folder, name);
    const found = lstatSync(path, { throwIfNoEntry: false });
    return found?.isFile() ? [{ path, size: found.size, used: found.mtimeMs }] : [];
  });
}

/** Removes the answers that are old, and then the ones used longest ago, until the others fit. */
export function sweepAnswers(most = MAX_FOLDER, now = Date.now()): void {
  try {
    let total = 0;
    for (const { path, size, used } of saved().sort((a, b) => b.used - a.used)) {
      total += size;
      if (total > most || now - used > MAX_DAYS * 86_400_000) rmSync(path, { force: true });
    }
  } catch {
    // The next run tries again.
  }
}

/** For `underpeel cache`. */
export function answersSize(): { count: number; bytes: number } {
  const all = saved();
  return { count: all.length, bytes: all.reduce((sum, { size }) => sum + size, 0) };
}

/** Removes every answer, and nothing else in the folder. */
export function clearAnswers(): { count: number; bytes: number } {
  const size = answersSize();
  for (const { path } of saved()) rmSync(path, { force: true });
  return size;
}
