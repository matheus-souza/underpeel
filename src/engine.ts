import { execFile, spawn, type ChildProcess, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { closeSync, constants, existsSync, mkdtempSync, openSync, readFileSync, readSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir, totalmem } from 'node:os';
import { basename, dirname, join, resolve as absolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { answerKey, answersEnabled, cacheFolder, identity, savedAnswer, saveAnswer, sweepAnswers } from './answers.ts';
import { cutEnabled, cutInNode, type Cut, keepCut, knownCut, newCutDir, removeCutDir, removeCuts, sweepCuts } from './cuts.ts';
import { canvasSize, WORTH_CUTTING, worthCutting, type CutResult } from './fig/cut-file.ts';
import { LISTED, NODE_ID, PAGES, VARIABLES } from './fig/cut-message.ts';
import { CUT_ENTRY, nativeCut } from './fig/entry.ts';
import { debug } from './debug.ts';
import {
  badAnswer, both, cutKind, describe, EngineError, MAX_ANSWER_MB, notMade, ofGroup, systemError, withoutCut, type CutFailure, type Kind,
  type Happened,
} from './failure.ts';
import { acquire, orphanIn, releaseAll, type Turn } from './lock.ts';
import { isTight, memoryLimit, readMemory, watchedLimit } from './memory.ts';
import type { DesignNode } from './node.ts';
import { openProcess, type Ended, type OpenProcess } from './open-process.ts';
import { watchMemory } from './ps.ts';
import type { RawValue, TokenFile } from './tokens.ts';

const MAX_OUTPUT = MAX_ANSWER_MB * 1024 * 1024;

/** The engine error messages name its own program and commands. */
const ownWords = (message: string): string => message
  .replace(/^figlens: /, '')
  // The shell that sets the memory limit says this when it cannot run the engine.
  .replace(/^underpeel: (?:line )?\d+: (?:exec: )?/, 'the engine cannot start: ')
  .replace(/list ids with `figlens [^`]*`/, 'find ids with `underpeel find`');

/** The engine reads and writes cloud addresses too, with the account of the user. underpeel is local only. */
export function assertLocal(path = ''): void {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path)) throw new Error(`underpeel reads and writes only local files: ${path}`);
}

/** In seconds. A large file takes about 30 s on a good machine, and much more on a busy one. */
const TIME_LIMIT = 120;

function timeLimit(): number {
  const text = process.env['UNDERPEEL_ENGINE_TIMEOUT'];
  if (!text) return TIME_LIMIT;
  const seconds = Number(text);
  // A timer of Node takes at most 2^31 - 1 milliseconds.
  if (!(seconds > 0 && seconds <= 2_147_483)) throw new Error(`UNDERPEEL_ENGINE_TIMEOUT takes a number of seconds, not "${text}"`);
  return seconds;
}

const running = new Set<ChildProcess>();
const cancelled = new WeakSet<ChildProcess>();

/** The engine was stopped by `stopEngines`: nobody waits for the answer. */
export class Cancelled extends Error {}

/** Calls of `stopEngines`. A call that waits for its turn ends when the number changes. */
let stops = 0;

/** Kills every engine that runs now. An engine that is stuck can ignore a softer signal. */
export function stopEngines(): void {
  stops++;
  for (const child of running) {
    cancelled.add(child);
    child.kill('SIGKILL');
  }
  // The next question must not go to an engine that is ending.
  void closeEngine();
}

process.on('exit', stopEngines);
// After the processes that read and write them.
process.on('exit', removeCuts);
// A signal for underpeel alone does not reach the engine. After the engines, underpeel ends by the same signal.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.once(signal, () => {
    stopEngines();
    releaseAll();
    removeCuts();
    process.kill(process.pid, signal);
  });
}

let told = false;

/** A limit that the person asked for never goes away in silence. */
function noLimit(why: string): void {
  const said = `underpeel cannot read the memory of the engine (${why}), so no limit applies`;
  if (process.env['UNDERPEEL_MEMORY'] && !told) console.error(`warning: ${said}`);
  else debug(said);
  told = true;
}

type Failure = { code?: unknown; signal?: unknown };

interface Ran extends Failure { late?: number | undefined; stderr: string }

/** Runs one program within the time limit, and below `most` MB. `explain` turns what happened to it into the error. */
function execute(
  file: string, args: string[], explain: (ran: Ran) => Error, started?: (pid: number) => void, input?: string, most?: number,
): Promise<string> {
  const seconds = timeLimit();
  const since = Date.now();
  return new Promise((resolve, reject) => {
    const options = { maxBuffer: MAX_OUTPUT, timeout: Math.ceil(seconds * 1000), killSignal: 'SIGKILL' } as const;
    let over = false;
    let unwatch = (): void => {};
    const child = execFile(file, args, options, (error, stdout, stderr) => {
      running.delete(child);
      unwatch();
      const ended = error ? error.signal ? `signal ${error.signal}` : `code ${String(error.code)}` : 'code 0';
      debug(`process ended with ${ended} after ${Date.now() - since} ms`);
      if (!error) resolve(stdout);
      else if (cancelled.has(child)) reject(new Cancelled('the call was cancelled'));
      // The same words as an allocation that fails under a limit of the system.
      else if (over) reject(explain({ stderr: 'out of memory' }));
      // `killed` is also true for too much output, which has a code.
      else reject(explain({ code: error.code, signal: error.signal, late: error.killed && error.code === null ? seconds : undefined, stderr }));
    });
    running.add(child);
    if (child.pid !== undefined) {
      started?.(child.pid);
      if (most !== undefined) {
        unwatch = watchMemory(child.pid, most, () => {
          over = true;
          child.kill('SIGKILL');
        }, noLimit);
      }
    }
    if (input !== undefined) {
      // A child that ended before it read says why by its exit.
      child.stdin?.on('error', () => {});
      child.stdin?.end(input);
    }
  });
}

/** The facts of a process that failed, as `describe` takes them. */
const happened = ({ code, signal, late, stderr }: Ran, more: Omit<Happened, 'said'>): Happened => ({
  ...more, said: ownWords(stderr.trim()), ...(late !== undefined && { late }),
  ...(typeof signal === 'string' && { signal }), code: code as number | string | undefined,
});

/** An installed package carries the engine of its platform next to `dist`, with the companion beside it. */
const PACKAGED = fileURLToPath(new URL('../engine/figlens', import.meta.url));

/** The engine that needs no search: the one that UNDERPEEL_ENGINE names, or else the one of the package. */
const given = (): string | undefined => process.env['UNDERPEEL_ENGINE'] || (existsSync(PACKAGED) ? PACKAGED : undefined);

/** Where the engine is, without a download. `ready` is false when a file of it is not there yet. */
function installed(): { path: string; launcher: string; ready: boolean } {
  const load = createRequire(import.meta.url);
  const manifest = load.resolve('@runkids/figlens/package.json');
  const root = dirname(manifest);
  const { version } = load(manifest) as { version: string };
  const { asset, cachedBinary } = load(join(root, 'target.js')) as {
    asset(platform: string, arch: string, version: string): { companion: string };
    cachedBinary(cache: string, platform: string, arch: string, version: string): string;
  };
  // The same cache folder as the launcher.
  const path = cachedBinary(join(cacheFolder(), 'figlens'), process.platform, process.arch, version);
  const { companion } = asset(process.platform, process.arch, version);
  const ready = existsSync(path) && existsSync(join(dirname(path), companion));
  return { path, launcher: join(root, 'bin', 'figlens.js'), ready };
}

/**
 * For `doctor`. `download` means that the first command gets the engine. `missing` means that UNDERPEEL_ENGINE names no
 * file, and `unsupported` that there is no engine for this computer.
 */
export function engineState(): 'ready' | 'download' | 'missing' | 'unsupported' {
  const engine = given();
  if (engine) return existsSync(engine) ? 'ready' : 'missing';
  try {
    return installed().ready ? 'ready' : 'download';
  } catch {
    return 'unsupported';
  }
}

/**
 * The launcher of the engine runs the binary as a child of its own, which a kill of the launcher does not reach. So
 * underpeel runs the binary, and calls the launcher only to download it.
 */
async function binary(): Promise<string> {
  const engine = given();
  if (engine) return engine;
  const { path, launcher, ready } = installed();
  if (!ready) {
    await execute(process.execPath, [launcher, '--help'],
      ran => describe(happened(ran, { phase: 'download', file: '', command: '', narrow: false })));
  }
  return path;
}

/**
 * Sets the limit of address space, and becomes the engine: the process id stays, so the time limit, the cancel and the
 * signals reach the engine. The values are arguments, never text of the script. A lower limit that is already there
 * stays. Only the soft limit changes.
 *
 * It starts the engine only after a line of input, which underpeel sends when the turn names this process. When
 * underpeel is killed before that, the input ends and the engine never starts: no engine runs without a turn.
 */
export const LIMITED = 'read -r go || exit 1; now=$(ulimit -S -v); [ "$now" != unlimited ] && [ "$now" -le "$1" ] || ulimit -S -v "$1"; shift; exec "$@"';

/**
 * Writes a cut of `file` in a process of its own, which gives its memory back and can be killed. When there is no cut,
 * for any reason, the answer says why: then the engine reads the whole file. Only a cancel is an error.
 */
async function writeCut(file: string, ids: string[], limit: number | undefined, turn: Turn): Promise<string | CutFailure> {
  const no = (error: EngineError): CutFailure => {
    debug(`no cut: ${error.kind}`);
    return { phase: 'making', error };
  };
  let dir: string | undefined;
  let failure: CutFailure;
  debug('making a cut of the file');
  try {
    dir = newCutDir();
    // The name of the file, in case an answer says it. The real path, so that the engine can say no other one.
    const out = join(realpathSync(dir), basename(file));
    // Node does not start under `ulimit -v`, which counts all of the address space. So the cut limits its own heap,
    // and the size of each part that it decompresses, from the limit of the engine.
    const heap = limit === undefined ? [] : [`--max-old-space-size=${Math.floor(limit / 2)}`];
    const most = limit === undefined ? [] : [String(Math.floor(limit / 4))];
    const cutWith = (program: string, args: string[]): Promise<string> => execute(program, [...args, file, out, ...most], ({ late, signal, stderr }) =>
      notMade(late !== undefined ? 'time' : cutKind(stderr, typeof signal === 'string' ? signal : undefined), limit, late),
    turn.engine, ids.join('\n'));
    const inNode = (): Promise<string> => cutWith(process.execPath, [...heap, CUT_ENTRY]);
    const native = cutInNode() ? undefined : nativeCut();
    const answer = native === undefined ? await inNode() : await cutWith(native, []).catch((error: unknown) => {
      // It does not start on this computer, or it stopped with no reason that we know. Node throws an error of its own for
      // a program that the system refuses at once. macOS kills one whose signature it does not accept.
      const again: Kind[] = process.platform === 'darwin' ? ['other', 'killed'] : ['other'];
      if (error instanceof Cancelled || (error instanceof EngineError && !again.includes(error.kind))) throw error;
      debug('the Rust program of the cut failed: trying the one in Node');
      rmSync(out, { force: true });
      return inNode();
    });
    const result = JSON.parse(answer) as CutResult;
    if (result.cut) return out;
    failure = no(notMade(result.memory && limit !== undefined ? 'memory' : 'format', limit));
  } catch (error) {
    if (error instanceof Cancelled) {
      if (dir !== undefined) removeCutDir(dir);
      throw error;
    }
    failure = no(error instanceof EngineError ? error
      : notMade(cutKind((error as Error).message, undefined), limit));
  }
  if (dir !== undefined) removeCutDir(dir);
  return failure;
}

/** The ids as the cut has them, each one once. */
const distinct = (ids: string[]): string[] => [...new Set(ids.map(id => NODE_ID.test(id) ? id.replaceAll('-', ':') : id))];

/**
 * A cut of the file with these nodes, when the file is worth one. A cut of the same command that has them serves again.
 * The list of the variables always has a cut: it leaves out the deleted ones, which the engine does not tell from the others.
 */
async function cutOf(
  file: string, ids: string[], limit: number | undefined, turn: Turn, room?: () => Promise<number | undefined>,
): Promise<Cut | undefined> {
  const found = await stat(file).catch(() => undefined);
  const size = canvasSize(file);
  if (!found || size === undefined || (size < WORTH_CUTTING && !ids.includes(LISTED))) return undefined;
  const wanted = distinct(ids);
  const key = JSON.stringify([absolute(file), found.size, found.mtimeMs]);
  const known = knownCut(key, wanted);
  if (known) return known;
  let part = await writeCut(file, wanted, limit, turn);
  if (typeof part !== 'string' && room && ofMemory(part.error)) part = await writeCut(file, wanted, await room(), turn);
  return keepCut(key, { ids: new Set(wanted), part });
}

/** Less memory than it needs, which the open engine can have. */
const ofMemory = (error: unknown): boolean => error instanceof EngineError && ['memory', 'killed'].includes(error.kind);

/** True when both paths reach one file, through any link. */
async function sameFile(a: string, b: string): Promise<boolean> {
  const [first, second] = await Promise.all([a, b].map(path => stat(path).catch(() => undefined)));
  return first !== undefined && first.dev === second?.dev && first.ino === second.ino;
}

/** The size of the .fig and whether it starts as a ZIP, for the error of a file that the engine cannot open. */
function headOf(file: string): { size: number; zip: boolean } | undefined {
  let fd: number | undefined;
  try {
    const { size } = statSync(file);
    fd = openSync(file, 'r');
    const start = Buffer.alloc(2);
    readSync(fd, start, 0, 2, 0);
    return { size, zip: start.toString('latin1') === 'PK' };
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** The engine that stays open between the calls of the MCP server, with the file that it has in memory. */
interface Opened extends OpenProcess { child: ChildProcessWithoutNullStreams; file: string; most: number | undefined; told?: boolean; idle?: NodeJS.Timeout }

/** Milliseconds without a question after which the open engine ends, and gives its memory back. */
const IDLE = 120_000;
/** Milliseconds between two looks at the free memory while the engine is idle. */
const LOOK = 5000;
let keeping: { idle: number; tight: () => boolean } | undefined;
let opened: Opened | undefined;
/** The tools that the open engine refused for its last file, as for an answer that is too long. The usual read answers, or says why. */
let refused = { file: '', tools: new Set<string>() };

/**
 * For a process that answers many questions, the MCP server. A search reads the whole file, and the next one in the same
 * file then takes some milliseconds.
 */
export function keepEngineOpen(idle = IDLE, tight: () => boolean = isTight): void {
  keeping = { idle, tight };
}

/** The end of the last open engine. Also a close that nobody waited for, as the one of a cancel, holds memory until then. */
let closing: Promise<unknown> = Promise.resolve();

/** Ends the open engine. Its memory is free when the result is ready, not at the signal. */
export async function closeEngine(): Promise<void> {
  const one = opened;
  if (!one) {
    await closing;
    return;
  }
  opened = undefined;
  clearInterval(one.idle);
  one.close();
  const { child } = one;
  // Without a process id, it never started.
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  child.ref();
  closing = new Promise(resolve => child.once('exit', resolve));
  await closing;
}

/** The open engine ends after a time without a question, or as soon as another program needs the memory. */
function watchIdle(own: Opened, { idle, tight }: { idle: number; tight: () => boolean }): void {
  const since = Date.now();
  own.idle = setInterval(() => {
    if (Date.now() - since >= idle || tight()) void closeEngine();
  }, Math.min(LOOK, idle)).unref();
}

/** The same question for the open engine, or undefined for a command that does not go there. */
function toolCall([command, file, ...rest]: string[]): { tool: string; input: Record<string, unknown> } | undefined {
  if (command !== 'search' && command !== 'tree') return undefined;
  const input: Record<string, unknown> = { file: absolute(file!) };
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i]!;
    if (word === '--json') input['json'] = true;
    else if (word === '--depth' || word === '--limit') input[word.slice(2)] = Number(rest[++i]);
    else if (word === '--node' || word === '--type') input[word.slice(2)] = rest[++i];
    else input[command === 'search' ? 'query' : 'node'] = word;
  }
  return { tool: command, input };
}

let swept = false;

function versionOf(file: string): string | undefined {
  try {
    return identity(file);
  } catch {
    return undefined;
  }
}

interface Asking {
  limit: number | undefined; watched: number | undefined; seconds: number; turn: Turn;
  /** The error of an engine that ended, with the memory limit that it had. */
  explain: (ran: Ran, most: number | undefined) => Error;
  /** The usual read has a cut, which can answer when the open engine fails. */
  narrow: boolean;
}

/** The answer of the open engine, which starts now when it does not have this file. Undefined when the usual read has to answer. */
async function askOpened(
  engine: string, file: string, { tool, input }: { tool: string; input: Record<string, unknown> }, { limit, watched, seconds, turn, explain, narrow }: Asking,
): Promise<string | undefined> {
  if (!opened) {
    debug('opening an engine that stays open');
    const child = limit === undefined ? spawn(engine, ['mcp'])
      : spawn('/bin/sh', ['-c', LIMITED, 'underpeel', String(limit * 1024), engine, 'mcp']);
    running.add(child);
    child.once('close', () => running.delete(child));
    opened = Object.assign(openProcess(child), { child, file, most: limit ?? watched });
  }
  const own = opened, { child } = own;
  clearInterval(own.idle);
  if (child.pid !== undefined) turn.engine(child.pid);
  // The shell of a new engine waits for this line, as in `LIMITED`.
  if (!own.told) {
    own.told = true;
    if (limit !== undefined) child.stdin.write('go\n');
  }
  let over = false;
  const unwatch = watched === undefined || child.pid === undefined ? undefined : watchMemory(child.pid, watched, () => {
    over = true;
    child.kill('SIGKILL');
  }, noLimit);
  const since = Date.now();
  try {
    const { text, failed } = await own.call({ tool, input, seconds, most: MAX_OUTPUT });
    debug(`${tool}: the open engine answered after ${Date.now() - since} ms`);
    if (!failed) return text;
    // The same words as in the usual read. The other errors do not say the cause here.
    if (/^node .+ not found/.test(text)) throw explain({ code: 1, stderr: text }, own.most);
    debug(`the open engine refused ${tool}`);
    // An error about one node says nothing about the file.
    if (input['node'] !== undefined) return undefined;
    if (refused.file !== file) refused = { file, tools: new Set() };
    refused.tools.add(tool);
    // Without the search, it has no use.
    if (tool === 'search') await closeEngine();
    return undefined;
  } catch (error) {
    if (error instanceof Error) throw error;
    if (opened === own) await closeEngine();
    if (cancelled.has(child)) throw new Cancelled('the call was cancelled');
    const { code, signal, late, stderr } = error as Ended;
    debug(`the open engine ended with ${signal ? `signal ${signal}` : `code ${String(code)}`}`);
    if (narrow && late === undefined) return undefined;
    throw explain(over ? { stderr: 'out of memory' } : { code, signal, late, stderr }, own.most);
  } finally {
    unwatch?.();
    if (opened === own) {
      if (!keeping || keeping.tight()) await closeEngine();
      else watchIdle(own, keeping);
    }
  }
}

/**
 * `ask`, or the answer that it gave before for the same file. `UNDERPEEL_CUT=off` is to see what the engine says, so it
 * always asks.
 */
async function run(args: string[], ids?: string[], words?: (said: string) => string, onlyCut?: boolean, also?: string[]): Promise<string> {
  assertLocal(args[1]);
  // Wrong values fail also when the answer is there.
  memoryLimit();
  timeLimit();
  const cutting = cutEnabled(), saving = answersEnabled() && cutting;
  const before = stops;
  const engine = await binary();
  if (stops !== before) throw new Cancelled('the call was cancelled');
  if (!swept) {
    swept = true;
    sweepCuts();
    sweepAnswers();
  }
  const key = saving ? answerKey(engine, args, ids) : undefined;
  const known = key === undefined ? undefined : savedAnswer(key);
  if (known !== undefined) {
    debug(`${args[0]}: a saved answer`);
    return known;
  }
  const { answer, whole } = await ask(engine, cutting, args, ids, words, onlyCut, also);
  // The cut failed, and only it leaves out the deleted variables: the next read tries it again.
  const withDeleted = whole && !!ids?.includes(LISTED);
  if (withDeleted && cutting) console.error('warning: the list of variables can have some that were deleted in Figma: the file could not be cut');
  // A file that changed during the read has another key now.
  if (key !== undefined && !withDeleted && key === answerKey(engine, args, ids)) {
    saveAnswer(key, args, answer);
    sweepAnswers();
  }
  return answer;
}

/**
 * The second argument is always the .fig file. `ids` are the nodes that the answer is about: then the engine can read a
 * cut of the file. `words` puts our names in place of those of the engine. With `onlyCut`, a cut that fails is an error:
 * the whole file failed before. `also` is what the cut has for the next read: without room for it, the cut goes without it.
 */
async function ask(
  engine: string, cutting: boolean, args: string[], ids?: string[], words = (said: string): string => said, onlyCut = false, also: string[] = [],
): Promise<{ answer: string; whole: boolean }> {
  const [command, file] = args as [string, string];
  const before = stops;
  const cancel = (): never => { throw new Cancelled('the call was cancelled'); };
  // One engine at a time for each user: each one holds the whole file in memory.
  const seconds = timeLimit();
  const folder = join(cacheFolder(), 'underpeel');
  const release = await acquire(folder, seconds, () => stops !== before);
  if (release === 'cancelled') return cancel();
  if (release === 'late') {
    const orphan = orphanIn(folder);
    if (orphan !== undefined) {
      throw new Error(`the engine of an underpeel that was killed still runs, as process ${orphan}: stop that process, `
        + 'or run the command again in a moment. underpeel stops it after its time limit');
    }
    throw new Error(`another underpeel process used the engine for more than ${seconds} s: run the command again after it, `
      + 'or set UNDERPEEL_ENGINE_TIMEOUT to a larger number of seconds');
  }
  try {
    if (stops !== before) cancel();
    const question = keeping === undefined || onlyCut ? undefined : toolCall(args);
    const version = opened || question ? versionOf(file) : undefined;
    // Before the limit, which counts the free memory.
    if (opened && (opened.over || opened.file !== version || keeping?.tight())) await closeEngine();
    await closing;
    if (stops !== before) cancel();
    /** An open engine had a part of the memory when the limit was set. It can end during the read. */
    let shared = opened !== undefined;
    // The limit comes from the memory that is free now, after the engine before this one.
    let limit = memoryLimit();
    const watched = watchedLimit();
    /** The limit, whoever applies it. */
    let most = limit ?? watched;
    debug(`${command}: canvas.fig ${canvasSize(file) ?? 'not read'} bytes, memory limit ${most === undefined ? 'none' : `${most} MB`}, `
      + `time limit ${seconds} s`);
    // Free memory does not change the limit of macOS: only UNDERPEEL_MEMORY does.
    const asked = !!process.env['UNDERPEEL_MEMORY'] || watched !== undefined;
    /** Ends the open engine, and gives its memory to this read. */
    const room = async (): Promise<number | undefined> => {
      debug('little memory: closing the open engine');
      await closeEngine();
      if (stops !== before) cancel();
      shared = false;
      limit = memoryLimit();
      return most = limit ?? watched;
    };
    const read = async (all: string[], phase: 'cut' | 'whole'): Promise<string> => {
      try {
        return await readOnce(all, phase);
      } catch (error) {
        if (!shared || !ofMemory(error)) throw error;
        await room();
        return readOnce(all, phase);
      }
    };
    const readOnce = (all: string[], phase: 'cut' | 'whole'): Promise<string> => {
      const [program, programArgs] = limit === undefined
        ? [engine, all]
        : ['/bin/sh', ['-c', LIMITED, 'underpeel', String(limit * 1024), engine, ...all]];
      debug(`engine on ${phase === 'cut' ? 'a cut of the file' : 'the whole file'}`);
      return execute(program, programArgs, ran => describe(happened({ ...ran, stderr: words(ownWords(ran.stderr.trim())) }, {
        phase, limit: most, asked, file, command, narrow: ids !== undefined, head: headOf(file), program: engine, given: !!process.env['UNDERPEEL_ENGINE'],
      })), release.engine, limit === undefined ? undefined : 'go\n', watched);
    };
    // A question about some nodes goes to the open engine only when it has the file already: a cut costs less than to open it.
    if (question && version !== undefined && !(refused.file === version && refused.tools.has(question.tool)) && (!ids || opened?.file === version)) {
      const answer = await askOpened(engine, version, question, { limit, watched, seconds, turn: release, narrow: ids !== undefined, explain: (ran, own) => describe(happened(
        { ...ran, stderr: words(ownWords(ran.stderr.trim())) },
        { phase: 'whole', limit: own, asked, file, command, narrow: ids !== undefined, head: headOf(file), program: engine, given: !!process.env['UNDERPEEL_ENGINE'] },
      )) });
      if (answer !== undefined) return { answer, whole: true };
      if (stops !== before) cancel();
      // The usual read shares the memory with the open engine.
      limit = memoryLimit();
      most = limit ?? watched;
      shared = opened !== undefined;
    }
    // Why the cut gave no answer, when the whole file does not either.
    let ofTheCut: CutFailure | undefined;
    let made = cutting && ids ? await cutOf(file, [...ids, ...also], most, release, shared ? room : undefined) : undefined;
    while (made) {
      if (stops !== before) cancel();
      if (typeof made.part !== 'string') {
        ofTheCut = made.part;
        // A cut with more than this read needs did not fit: a smaller one can.
        made = tooLarge(ofTheCut.error) && made.ids.size > distinct(ids!).length ? await cutOf(file, ids!, most, release, shared ? room : undefined) : undefined;
        continue;
      }
      const part: string = made.part;
      // As the JSON of an answer has a path, and then as a plain text has it. By a function, because a name can have
      // the marks of a replacement, such as `$&`.
      const inJson = (path: string): string => JSON.stringify(path).slice(1, -1);
      const said = (text: string): string => text.replaceAll(inJson(part), () => inJson(file)).replaceAll(part, () => file);
      try {
        return { answer: said(await read(args.with(1, part), 'cut')), whole: false };
      } catch (error) {
        // A node that the cut does not have is not in the file either: the whole file gives the same error.
        if (!(error instanceof EngineError) || error.kind === 'node') throw error;
        // Whatever the cut did, the whole file has the last word, if it has room for one.
        made.part = { phase: 'cut', error: new EngineError(error.kind, said(error.message)) };
        debug(`no answer from the cut: ${error.kind}`);
      }
    }
    if (stops !== before) cancel();
    const memory = { limit: most, asked, total: readMemory()?.total ?? totalmem() / 1024 / 1024 };
    if (onlyCut && ofTheCut) throw ofGroup(ofTheCut, memory);
    try {
      return { answer: await read(args, 'whole'), whole: true };
    } catch (error) {
      if (!(error instanceof EngineError)) throw error;
      if (ofTheCut) throw both(error, ofTheCut, memory);
      throw !cutting && ids && (canvasSize(file) ?? 0) >= WORTH_CUTTING ? withoutCut(error) : error;
    }
  } finally {
    release();
  }
}

interface EngineNode extends DesignNode { componentId?: string | null; children?: EngineNode[] }
interface EngineReply {
  document?: EngineNode;
  components?: Record<string, { name: string; componentSetId?: string }>;
  componentSets?: Record<string, { name: string }>;
  styles?: Record<string, { name: string }>;
}

function parsed<T>(output: string): T {
  try {
    return JSON.parse(output) as T;
  } catch {
    throw badAnswer(`the engine gave an answer that underpeel cannot read: ${output.trim() ? 'it is not complete JSON' : 'it is empty'}`);
  }
}

/** Puts on each instance the name and the identity its component has in the design system. */
function nameComponents(node: EngineNode, { components = {}, componentSets = {} }: EngineReply): void {
  const component = components[node.componentId ?? ''];
  if (component) {
    node.component = componentSets[component.componentSetId ?? '']?.name ?? component.name;
    node.componentKey = component.componentSetId ?? node.componentId!;
  } else if (node.type === 'INSTANCE') node.component = null;
  for (const child of node.children ?? []) nameComponents(child, { components, componentSets });
}

/** With `variables`, the cut has every variable too, for a command that reads them next: it makes one cut, not two. */
async function readReply(file: string, node: string, variables = false): Promise<EngineReply & { document: EngineNode }> {
  const reply = parsed<EngineReply>(await run(['nodes', file, node], [node], undefined, false, variables ? [VARIABLES] : []));
  if (!reply.document?.id) throw badAnswer('the engine returned no document for this node');
  nameComponents(reply.document, reply);
  return reply as EngineReply & { document: EngineNode };
}

/** Reads one node with its instances expanded and its final geometry. `variables` as in `readReply`. */
export async function readNode(file: string, node: string, variables = false): Promise<DesignNode> {
  return (await readReply(file, node, variables)).document;
}

export interface Names {
  /** The named styles that the nodes use, by id. */
  styles: Record<string, { name: string }>;
  /** Component names by id: an instance swap gives only the id. */
  components: Record<string, string>;
}
export interface NodeAndNames extends Names { document: DesignNode }

const componentNames = ({ components = {}, componentSets = {} }: EngineReply): Record<string, string> =>
  Object.fromEntries(Object.entries(components).map(([id, c]) => [id, componentSets[c.componentSetId ?? '']?.name ?? c.name]));

/** `readNode`, with the names that the nodes refer to by id. */
export async function readNodeAndNames(file: string, node: string): Promise<NodeAndNames> {
  const reply = await readReply(file, node);
  return { document: reply.document, styles: reply.styles ?? {}, components: componentNames(reply) };
}

/**
 * Reads many nodes with one read of the file, in the order of `nodes`, each an id or a Figma link. The engine takes
 * an argument that starts with a dash as an option: the caller gives only ids and links. `variables` as in `readReply`.
 */
export async function readNodesAndNames(file: string, nodes: string[], variables = false): Promise<Names & { documents: DesignNode[] }> {
  const output = await run(['nodes', file, '--ids', ...nodes], nodes, undefined, false, variables ? [VARIABLES] : []);
  const styles: Names['styles'] = {}, components: Names['components'] = {};
  const documents = output.trim().split('\n').map(line => {
    const reply = parsed<EngineReply & { error?: string }>(line);
    if (reply.error) {
      throw describe({ phase: 'whole', said: ownWords(reply.error), file, command: 'nodes', narrow: true });
    }
    if (!reply.document?.id) throw badAnswer('the engine returned no document for this node');
    nameComponents(reply.document, reply);
    Object.assign(styles, reply.styles);
    Object.assign(components, componentNames(reply));
    return reply.document;
  });
  return { documents, styles, components };
}

export async function readNodes(file: string, nodes: string[]): Promise<DesignNode[]> {
  return (await readNodesAndNames(file, nodes)).documents;
}

export interface Page { id: string; name: string }

/** The pages of the file, without the internal ones. */
export async function listPages(file: string): Promise<Page[]> {
  const reply = parsed<{ children?: (Page & { visible?: boolean })[] }>(await run(['tree', file, '--depth', '1', '--json'], [PAGES]));
  if (!reply.children) throw badAnswer('the engine returned no pages');
  return reply.children.filter(page => page.visible !== false).map(({ id, name }) => ({ id, name }));
}

export interface FoundNode {
  id: string;
  type: string;
  name: string;
  /** Names from the page to the parent. */
  path: string[];
  /** Ids from the child of the page to the node. */
  chain?: string[];
  /** The part of the text that matched, when the text did. */
  text?: string;
  /** The id of the page. */
  page?: string | undefined;
  /** The kind of match, from 0 for a name that is the query. */
  rank?: number;
}
export interface Found {
  results: FoundNode[];
  more: boolean;
  /** Matches left out because the layer is hidden or is on an internal page. */
  excluded: number;
  /** By groups of pages, `excluded` is not exact: a layer can count twice, and one that no page uses does not count. */
  excludedAbout?: true;
  /** False when the engine stopped before it read everything. */
  complete: boolean;
  /** Pages that do not fit in the engine even alone, so nothing in them was searched. */
  skipped?: string[];
  /** Seconds after which the engine stopped the search, when its time was the reason. */
  deadline?: number;
}

/** The highest limit that `findNodes` takes. */
export const MAX_RESULTS = 200;

interface Match { field?: string; reason?: string; span?: { start?: number }; snippet?: { text?: string; sourceStart?: number; truncatedStart?: boolean; truncatedEnd?: boolean } }

/** Characters of a text before and after the start of what matched. */
const BEFORE = 30, SHOWN = 80;

function matched(matches: Match[] = []): string | undefined {
  const match = matches.find(m => m.field === 'text');
  const { text, sourceStart = 0, truncatedStart, truncatedEnd } = match?.snippet ?? {};
  if (!text) return undefined;
  const start = Math.max(0, (match!.span?.start ?? 0) - sourceStart - BEFORE);
  // An index in the middle of a character of two units, as an emoji, goes back to its start.
  const whole = (at: number): number => /[\udc00-\udfff]/.test(text.charAt(at)) && /[\ud800-\udbff]/.test(text.charAt(at - 1)) ? at - 1 : at;
  const from = whole(start), to = whole(start + SHOWN);
  return `${from || truncatedStart ? '…' : ''}${text.slice(from, to)}${to < text.length || truncatedEnd ? '…' : ''}`;
}

/** The engine puts a name that is the query first, then a name with it, a text with it, and the other matches. */
function rankOf(matches: Match[] = []): number {
  const has = (field: string, ...reasons: string[]): boolean => matches.some(m => m.field === field && reasons.includes(m.reason ?? ''));
  return has('name', 'exact') ? 0 : has('name', 'phrase') ? 1 : has('text', 'exact', 'phrase') ? 2 : 3;
}

/** The whole file does not fit in the engine, and a part of it can. */
const tooLarge = (error: unknown): boolean => error instanceof EngineError && ['items', 'memory', 'killed'].includes(error.kind);

/** A small file has no cut: each group of its pages reads all of it. */
const hasCuts = (file: string): boolean => cutEnabled() && worthCutting(file);

/**
 * `types` is a list of node types, as the engine takes it. When the whole file does not fit in the engine, the search
 * goes by groups of pages.
 */
async function search(file: string, query: string, limit: number, types?: string, node?: string): Promise<Found> {
  try {
    return await searchIn(file, query, limit, types, node);
  } catch (error) {
    if (node !== undefined || !cutEnabled() || !tooLarge(error)) throw error;
    debug('the whole file does not fit: searching by groups of pages');
    return searchPages(file, query, limit, types, error as EngineError);
  }
}

/**
 * Calls `read` with each group of pages. A group that does not fit, or that `read` refuses with false, is
 * halved. `alone` gets the page that does not fit by itself.
 */
async function byGroups(groups: string[][], read: (asked: string[]) => Promise<boolean>, alone: (page: string, error: unknown) => void): Promise<void> {
  for (let asked = groups.shift(); asked; asked = groups.shift()) {
    // Each cut has every image of the file: they do not add up on the disk.
    removeCuts();
    try {
      if (!await read(asked)) groups.unshift(...halves(asked));
    } catch (error) {
      if (!tooLarge(error)) throw error;
      if (asked.length > 1) groups.unshift(...halves(asked));
      else alone(asked[0]!, error);
    }
  }
  removeCuts();
}

const halves = (pages: string[]): string[][] => {
  const middle = Math.ceil(pages.length / 2);
  return [pages.slice(0, middle), pages.slice(middle)].filter(half => half.length);
};

/**
 * Searches each group of pages in one cut. The matches of all groups are the ones of the whole file. Their order is the
 * one of the engine by kind of match, and then the one of the pages: the engine also compares how rare a word is in the
 * file, which no group knows.
 */
async function searchPages(file: string, query: string, limit: number, types: string | undefined, whole: EngineError): Promise<Found> {
  const pages = await listPages(file).catch((error: unknown) => {
    // The error of the search has the advice for a search, unless this one says why the cut failed.
    throw tooLarge(error) && !(error as EngineError).withCut ? whole : error;
  });
  const groups: Found[] = [];
  const skipped: string[] = [];
  const ids = pages.map(page => page.id);
  // The whole file did not fit, so the first groups are its halves. Without cuts, only a search in one page needs less.
  await byGroups(hasCuts(file) ? halves(ids) : ids.map(id => [id]), async asked => {
    // What the asked pages use comes from other pages, and it can take the place of their matches. So the list is long,
    // and the group is halved only when it has fewer matches than the person asked for.
    const found = await searchIn(file, query, MAX_RESULTS, types, asked.length === 1 ? asked[0] : undefined, asked);
    if (asked.length > 1 && found.more && found.results.length < limit) return false;
    groups.push(found);
    return true;
  }, page => skipped.push(page));
  if (!groups.length) throw whole;
  const results = groups.flatMap(found => found.results).sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
  const deadline = groups.find(found => found.deadline !== undefined)?.deadline;
  const excluded = groups.reduce((sum, found) => sum + found.excluded, 0);
  return {
    results: results.slice(0, limit),
    more: results.length > limit || groups.some(found => found.more),
    excluded,
    complete: groups.every(found => found.complete),
    ...(excluded && { excludedAbout: true as const }),
    ...(deadline !== undefined && { deadline }),
    ...(skipped.length && { skipped }),
  };
}

/** One search. With `pages`, it reads a cut with only these pages, and gives only the matches in them. */
async function searchIn(file: string, query: string, limit: number, types?: string, node?: string, pages?: string[]): Promise<Found> {
  // The engine reads a query that starts with a dash as an option. It ignores spaces around the query.
  const text = query.startsWith('-') ? ` ${query}` : query;
  const args = ['search', file, text, ...(node ? ['--node', node] : []), ...(types ? ['--type', types] : []), '--limit', String(limit)];
  const reply = parsed<{
    results?: { ref: { nodeId: string }; type: string; name: string; path: { id?: string; name: string }[]; matches?: Match[] }[];
    hasMore?: boolean;
    coverage?: {
      complete?: boolean; excluded?: { hidden?: number; internal?: number };
      reasons?: { code: string }[]; limits?: { deadlineMs?: number };
    };
  }>(await run(args, pages ?? (node ? [node] : undefined), undefined, pages !== undefined));
  if (!reply.results) throw badAnswer('the engine returned no search results');
  return {
    // The engine path goes from the document to the node itself.
    results: reply.results.filter(r => !pages || pages.includes(r.path[1]?.id ?? '')).map(r => {
      const chain = r.path.slice(2).flatMap(p => p.id ?? []);
      const said = matched(r.matches);
      return {
        id: r.ref.nodeId, type: r.type, name: r.name, path: r.path.slice(1, -1).map(p => p.name), page: r.path[1]?.id, rank: rankOf(r.matches),
        ...(chain.length && { chain }), ...(said !== undefined && { text: said }),
      };
    }),
    more: reply.hasMore === true,
    excluded: (reply.coverage?.excluded?.hidden ?? 0) + (reply.coverage?.excluded?.internal ?? 0),
    complete: reply.coverage?.complete !== false,
    ...(reply.coverage?.reasons?.some(r => r.code === 'deadline') && { deadline: (reply.coverage.limits?.deadlineMs ?? 15_000) / 1000 }),
  };
}

/**
 * Finds nodes by name or text, with instances expanded. `component` leaves out every other kind of node. With `node`,
 * only inside that node.
 */
export async function findNodes(file: string, query: string, limit: number, type?: 'component', node?: string): Promise<Found> {
  if (!type) return search(file, query, limit, undefined, node);
  // The engine ranks instances among the definitions, and hundreds of them can come first. Two searches
  // put every definition ahead. They run one after the other: each one holds the whole file in memory.
  const definitions = await search(file, query, limit, 'COMPONENT,COMPONENT_SET', node);
  const instances = await search(file, query, limit, 'INSTANCE', node);
  const results = [...definitions.results, ...instances.results];
  const skipped = [...new Set([...definitions.skipped ?? [], ...instances.skipped ?? []])];
  return {
    results: results.slice(0, limit),
    more: definitions.more || instances.more || results.length > limit,
    excluded: definitions.excluded + instances.excluded,
    complete: definitions.complete && instances.complete,
    ...((definitions.excludedAbout || instances.excludedAbout) && { excludedAbout: true as const }),
    ...(skipped.length && { skipped }),
    ...((definitions.deadline ?? instances.deadline) !== undefined && { deadline: definitions.deadline ?? instances.deadline }),
  };
}

/** Levels of the outline: a page, the sections in it, a screen and two levels inside, which tell a drawing apart. */
const OUTLINE_DEPTH = 6;

interface OutlineNode { id: string; type: string; name: string; size?: [number, number]; visible?: boolean; layoutMode?: string; children?: OutlineNode[] }

/**
 * The first levels of the whole file, by id, with types and sizes, and without places and fills. It takes a fraction of
 * the time of a search. When the whole file does not fit in the engine, it has only `pages`. A page that does not fit
 * alone goes to `skip`, or else it is the error.
 */
export async function readOutline(file: string, pages: string[] = [], depth = OUTLINE_DEPTH, skip?: (page: string) => void): Promise<Map<string, DesignNode>> {
  const args = ['tree', file, '--depth', String(depth), '--json'];
  const outline = async (asked?: string[]): Promise<OutlineNode[]> =>
    parsed<{ children?: OutlineNode[] }>(await run(args, asked, undefined, asked !== undefined)).children ?? [];
  const found = await outline().catch(async (error: unknown) => {
    if (!pages.length || !hasCuts(file) || !tooLarge(error)) throw error;
    const all: OutlineNode[] = [];
    await byGroups(halves(pages), async asked => {
      // A cut also has parts of other pages.
      all.push(...(await outline(asked)).filter(page => asked.includes(page.id)));
      return true;
    }, (page, alone) => {
      if (!skip) throw alone;
      skip(page);
    });
    if (!all.length) throw error;
    return all;
  });
  const byId = new Map<string, DesignNode>();
  const read = ({ size, children, ...node }: OutlineNode): DesignNode => {
    const one: DesignNode = {
      ...node,
      ...(size && { absoluteBoundingBox: { x: 0, y: 0, width: size[0], height: size[1] } }),
      ...(children && { children: children.map(read) }),
    };
    byId.set(one.id, one);
    return one;
  };
  found.forEach(read);
  return byId;
}

/** More levels than a design has. In the samples, 12 and 60 give the same nodes in the same time. */
const CATALOG_DEPTH = 60;

/** The names of what is under a node. */
export async function readNames(file: string, node: string): Promise<DesignNode> {
  // The engine has no tree of a layer inside an instance.
  return node.startsWith('I') ? readNode(file, node)
    : parsed<DesignNode>(await run(['tree', file, node, '--depth', String(CATALOG_DEPTH), '--json'], [node]));
}

/** The names of what is in each page that a person sees, and the pages that are too large for the engine. */
export async function readPages(file: string): Promise<{ pages: DesignNode[]; skipped: Page[] }> {
  const pages = await listPages(file);
  const skipped = new Set<string>();
  const byId = await readOutline(file, pages.map(page => page.id), CATALOG_DEPTH, page => skipped.add(page));
  return { pages: pages.flatMap(page => byId.get(page.id) ?? []), skipped: pages.filter(page => skipped.has(page.id)) };
}

/** A warning of the engine about one layer: how it draws it, or an image that is not there, and why. */
const OF_LAYER = /^(?:Render (approximate|skipped)|Image \S+) at node (\S+?)(?: \([^)]*\))?(?:: | is )(.+)$/;
/** How many layers a warning names. */
const MAX_NAMED = 3;

/** The warnings of the engine, with one line for the layers that have the same one. */
export function gather(warnings: string[]): string[] {
  const groups = new Map<string, Set<string>>();
  for (const warning of warnings) {
    const [, state, id, why] = OF_LAYER.exec(warning) ?? [];
    const text = id === undefined ? warning : state === undefined ? `Image ${why}` : `Render ${state}: ${why}`;
    const ids = groups.get(text) ?? new Set();
    groups.set(text, id === undefined ? ids : ids.add(id));
  }
  return [...groups].map(([text, ids]) => ids.size === 0 ? text
    : `${text} [${[...ids].slice(0, MAX_NAMED).join(', ')}]${ids.size > MAX_NAMED ? ` +${ids.size - MAX_NAMED}` : ''}`);
}

export interface RenderedImage { path: string; width: number; height: number; warnings: string[] }

/** The engine says no path when it cannot write, and it reads the file first: so this comes before it. */
async function assertWritable(out: string): Promise<void> {
  const folder = dirname(absolute(out));
  await access(folder, constants.W_OK).catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') throw new Error(`cannot write ${out}: the folder ${folder} does not exist.\nCreate the folder, or use another path.`);
    throw systemError(e.code ?? '', folder) ?? e;
  });
}

/**
 * Writes the image of one node. The extension of `out` sets the format. With `layout`, the image covers the box of
 * the node; without it, everything that the node draws, such as shadows.
 */
export async function renderNode(file: string, node: string, out: string, scale?: number, layout?: boolean): Promise<RenderedImage> {
  assertLocal(out);
  await assertWritable(out);
  const args = ['export', file, node, out, ...(scale === undefined ? [] : ['--scale', String(scale)]),
    ...(layout ? ['--bounds', 'layout'] : [])];
  // An output that is the .fig itself: only the engine that reads that file can protect it.
  const ids = await sameFile(out, file) ? undefined : [node];
  const { path, width, height, warnings = [] } = parsed<Partial<RenderedImage>>(await run(args, ids));
  if (!path || !width || !height) throw badAnswer('the engine returned no image');
  return { path, width, height, warnings: gather(warnings) };
}

/** An .svg as the engine wrote it. Its warnings are of the layers, one by one: `gather` joins them. */
export interface RawSvg { text: string; warnings: string[] }

/** The most nodes that one export of the engine takes. */
const MAX_EXPORTS = 64;

/**
 * The .svg of many nodes, in their order, with one read of the file for each 64. With `layout`, an image has the box of its
 * node; without it, all that the node draws. A node that the engine cannot draw gives its error.
 */
export async function exportSvgs(file: string, nodes: { id: string; layout: boolean }[]): Promise<(RawSvg | Error)[]> {
  const folder = mkdtempSync(join(tmpdir(), 'underpeel-svg-')), list = join(folder, 'items.json');
  const found: (RawSvg | Error)[] = [];
  try {
    for (let start = 0; start < nodes.length; start += MAX_EXPORTS) {
      const part = nodes.slice(start, start + MAX_EXPORTS);
      writeFileSync(list, JSON.stringify(part.map(({ id, layout }, i) => ({ node: id, out: join(folder, `${start + i}.svg`), bounds: layout ? 'layout' : 'render' }))));
      const { items = [] } = parsed<{ items?: { path?: string; error?: string; warnings?: string[] }[] }>(await run(['export', file, '--batch', list], part.map(n => n.id)));
      found.push(...part.map((_, i) => items[i]?.error === undefined && items[i]?.path ? { text: readFileSync(items[i].path, 'utf8'), warnings: items[i].warnings ?? [] }
        : new Error(ownWords(items[i]?.error ?? 'the engine returned no image'))));
    }
    return found;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

export interface Size { width: number; height: number }
/** One area where the capture and the node differ, in node px from its top-left corner. */
/** `drawn`: the engine does not draw this layer as Figma does, so a difference there can be of the engine. */
export interface Layer { id: string; type: string; name: string; drawn?: 'approximate' | 'skipped' }
export interface Region {
  x: number; y: number; width: number; height: number;
  /** All layers under the area are texts, or all are image fills. */
  text: boolean;
  image: boolean;
  /** The deepest layers under the area. The engine shows only some of them. */
  layers: Layer[];
}
export interface Comparison {
  capture: Size;
  node: Size;
  /** Capture px for each node px. */
  scale: number;
  /** Part of the compared pixels that differ, from 0 to 1. */
  mismatch: number;
  /** All differing regions. `regions` holds only the largest ones. */
  total: number;
  regions: Region[];
  /** Capture px: rows of the capture below the node, or rows of the node that a full-page capture lacks. */
  uncompared?: { below?: number; missing?: number };
  diff?: string;
  warnings: string[];
}
export interface CompareOptions { limit: number; scale?: number; ignore?: string[]; fullPage?: boolean; strict?: boolean; diff?: string }

/** The color difference, from 0 to 255, that `strict` still ignores. The engine default is 48. */
const STRICT_THRESHOLD = 16;

/** The highest limit of regions that `compareImage` takes. */
export const MAX_REGIONS = 50;

/** The messages of a comparison also name the options of the engine. */
const ownOptions = (message: string): string => message
  .replace(' (MCP fullPage)', '')
  .replace(/\b(omit|pass) scale\b/g, '$1 --scale')
  .replace(/^ignore /, '--ignore ')
  .replace(/--out\b/g, '--diff');

/** Compares a PNG capture of the built screen with the image of one node. */
export async function compareImage(file: string, node: string, capture: string, options: CompareOptions): Promise<Comparison> {
  const { limit, scale, ignore = [], fullPage, strict, diff } = options;
  assertLocal(capture);
  assertLocal(diff);
  if (diff !== undefined) await assertWritable(diff);
  const args = ['compare-image', file, node, capture, '--limit', String(limit),
    ...(scale === undefined ? [] : ['--scale', String(scale)]),
    ...(ignore.length ? ['--ignore', ignore.join(',')] : []),
    ...(fullPage ? ['--full-page'] : []),
    ...(strict ? ['--threshold', String(STRICT_THRESHOLD)] : []),
    ...(diff === undefined ? [] : ['--out', diff])];
  const ignored = ignore.join(',').split(',').map(id => id.trim()).filter(Boolean);
  const ids = diff !== undefined && await sameFile(diff, file) ? undefined : [node, ...ignored];
  const output = await run(args, ids, ownOptions);
  const reply = parsed<Partial<Omit<Comparison, 'regions'>> & {
    screenshot?: Size; frame?: Size; regionCount?: number; path?: string;
    regions?: (Omit<Region, 'layers'> & { nodes?: Layer[] })[] | null;
  }>(output);
  const { screenshot, frame, regions, regionCount, mismatch, uncompared, path, warnings = [] } = reply;
  // The whole document has no box, and the engine compares nothing.
  if (frame && !frame.width) throw new Error(`node ${node} has no size: use the id of a frame or a section, from \`underpeel find\``);
  if (!screenshot || !frame || !regions || regionCount === undefined || mismatch === undefined || !reply.scale) {
    throw badAnswer('the engine returned no comparison');
  }
  const drawn = new Map(warnings.flatMap(warning => {
    const [, state, id] = OF_LAYER.exec(warning) ?? [];
    return state === undefined || id === undefined ? [] : [[id, state as 'approximate' | 'skipped'] as const];
  }));
  const layer = (one: Layer): Layer => {
    const state = drawn.get(one.id);
    return state === undefined ? one : { ...one, drawn: state };
  };
  return {
    capture: screenshot,
    node: frame,
    scale: reply.scale,
    mismatch,
    total: regionCount,
    regions: regions.map(({ x, y, width, height, text, image, nodes = [] }) => ({ x, y, width, height, text, image, layers: nodes.map(layer) })),
    ...(uncompared && { uncompared }),
    ...(path && { diff: path }),
    warnings: gather(warnings),
  };
}

type VariableValue = number | { type?: string; id?: string };
interface Variable { id: string; resolvedType?: string; scopes?: string[]; valuesByMode?: Record<string, VariableValue> }

/**
 * The spacing values that the design system of the file declares: its local number variables that are limited to
 * gap, in every mode. A name or an open scope would be a guess. Negative values pull layers together and are left out.
 */
export async function readGapVariables(file: string): Promise<number[]> {
  const { variables = [] } = parsed<{ variables?: Variable[] }>(await run(['variables', file], [LISTED]));
  const byId = new Map(variables.map(v => [v.id, v]));
  /** The numbers of a value. An alias gives the numbers of its variable, and `seen` stops a cycle. */
  const numbers = (value: VariableValue, seen: Set<string>): number[] => {
    if (typeof value === 'number') return [value];
    const target = byId.get(value.id ?? '');
    if (!target || seen.has(target.id)) return [];
    return Object.values(target.valuesByMode ?? {}).flatMap(v => numbers(v, new Set([...seen, target.id])));
  };
  const found = variables
    .filter(v => v.resolvedType === 'FLOAT' && v.scopes?.includes('GAP'))
    .flatMap(v => numbers({ id: v.id }, new Set()));
  return [...new Set(found)].filter(n => n >= 0).sort((a, b) => a - b);
}

/**
 * The nodes of the styles, by id, with one read of the file. A style that the file does not have, as of a library, is
 * null.
 */
export async function readStyleNodes(file: string, ids: string[]): Promise<Record<string, DesignNode | null>> {
  const found: Record<string, DesignNode | null> = Object.fromEntries(ids.map(id => [id, null]));
  // An id comes from the file: only one that cannot pass for an option goes to the engine.
  const asked = ids.filter(id => /^\d+:\d+$/.test(id));
  if (!asked.length) return found;
  const output = await run(['nodes', file, '--ids', ...asked], asked);
  for (const line of output.trim().split('\n')) {
    const { nodeId, document } = parsed<{ nodeId: string; document?: DesignNode }>(line);
    if (document) found[nodeId] = document;
  }
  return found;
}

interface Collection { id: string; defaultModeId: string; modes: { modeId: string; name: string }[] }
type ColorValue = { r?: number; g?: number; b?: number; type?: string; id?: string };

export interface Variables {
  /** Names by id. */
  variables: Record<string, string>;
  /** The value of each color variable in each mode of its collection. */
  modes: Record<string, { name: string; hex: string; default: boolean; collection: string }[]>;
}

/** The variables that a node uses, or every local variable. */
export async function readVariables(file: string, node?: string): Promise<Variables> {
  const reply = parsed<{
    collections?: Collection[];
    variables?: (Variable & { name: string; variableCollectionId?: string })[];
  }>(await run(['variables', file, ...(node === undefined ? [] : [node])], [node ?? VARIABLES]));
  const { variables, collections = [] } = reply;
  if (!variables) throw badAnswer('the engine returned no variables');
  const byId = new Map(variables.map(v => [v.id, v]));
  const byCollection = new Map(collections.map(c => [c.id, c]));
  /** The color of a variable in a mode. An alias of another collection has the mode of that name, or its default. */
  const hex = (id: string, mode: { modeId: string; name: string }, seen: Set<string>): string | undefined => {
    const variable = byId.get(id);
    const collection = byCollection.get(variable?.variableCollectionId ?? '');
    if (!variable || !collection || seen.has(id)) return undefined;
    const own = collection.modes.find(m => m.modeId === mode.modeId) ?? collection.modes.find(m => m.name === mode.name);
    const value = variable.valuesByMode?.[own?.modeId ?? collection.defaultModeId] as ColorValue | number | undefined;
    if (typeof value !== 'object') return undefined;
    if (value.id !== undefined) return hex(value.id, mode, new Set([...seen, id]));
    return `#${[value.r, value.g, value.b].map(c => Math.round((c ?? 0) * 255).toString(16).padStart(2, '0')).join('')}`;
  };
  const modes = variables.filter(v => v.resolvedType === 'COLOR').map(v => {
    const collection = byCollection.get(v.variableCollectionId ?? '');
    const values = (collection?.modes ?? []).flatMap(mode => {
      const found = hex(v.id, mode, new Set());
      return found === undefined ? [] : [{ name: mode.name, hex: found, default: mode.modeId === collection!.defaultModeId, collection: collection!.id }];
    });
    return [v.id, values] as const;
  });
  return { variables: Object.fromEntries(variables.map(v => [v.id, v.name])), modes: Object.fromEntries(modes) };
}

const TOKEN_TYPES: Record<string, string> = { COLOR: 'color', FLOAT: 'number', STRING: 'string', BOOLEAN: 'boolean' };

/** The local variables of the file, or those that a node uses and the ones that they point at, with every value. */
export async function readTokens(file: string, node?: string): Promise<TokenFile> {
  type Given = number | string | boolean | { type?: string; id?: string } | null;
  const { variables, collections = [], missingVariables = [], _figlens } = parsed<{
    collections?: (Collection & { name: string })[];
    variables?: { id: string; name: string; resolvedType: string; variableCollectionId: string;
      codeSyntax?: Record<string, string>; valuesByMode?: Record<string, Given> }[];
    missingVariables?: string[];
    _figlens?: { extendedCollections?: unknown[] };
  }>(await run(['variables', file, ...(node === undefined ? [] : [node])], [node ?? LISTED]));
  if (!variables) throw badAnswer('the engine returned no variables');
  const raw = (value: Exclude<Given, null>): RawValue =>
    typeof value === 'object' && value.id !== undefined ? { alias: value.id } : value as RawValue;
  return {
    collections: collections.map(({ id, name, defaultModeId, modes }) =>
      ({ id, name, modes: modes.map(m => ({ id: m.modeId, name: m.name, default: m.modeId === defaultModeId })) })),
    tokens: variables.map(v => ({
      id: v.id, name: v.name, type: TOKEN_TYPES[v.resolvedType] ?? v.resolvedType.toLowerCase(),
      collection: v.variableCollectionId, code: v.codeSyntax ?? {},
      values: Object.fromEntries(Object.entries(v.valuesByMode ?? {})
        // The engine gives null for a kind of value that it does not know.
        .flatMap(([mode, value]) => value === null ? [] : [[mode, raw(value)]])),
    })),
    missing: missingVariables,
    extended: _figlens?.extendedCollections?.length ?? 0,
  };
}
