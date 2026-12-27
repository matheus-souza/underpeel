import { execFile, type ChildProcess } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve as absolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cutEnabled, cuts, newCutDir, removeCutDir, removeCuts, sweepCuts } from './cuts.ts';
import { worthCutting, type CutResult } from './fig/cut-file.ts';
import { NODE_ID, PAGES, VARIABLES } from './fig/cut-message.ts';
import { CUT_ENTRY } from './fig/entry.ts';
import { acquire, orphanIn, releaseAll, type Turn } from './lock.ts';
import { memoryLimit } from './memory.ts';
import type { DesignNode } from './node.ts';

const MAX_OUTPUT = 512 * 1024 * 1024;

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

type Failure = { code?: unknown; signal?: unknown };

/**
 * Runs one program within the time limit. `late` is the message for a program that passed it, and `explain` can give
 * the message for another failure.
 */
function execute(
  file: string, args: string[], late: (seconds: number) => string, explain?: (error: Failure, stderr: string) => string | undefined,
  started?: (pid: number) => void, input?: string,
): Promise<string> {
  const seconds = timeLimit();
  return new Promise((resolve, reject) => {
    const options = { maxBuffer: MAX_OUTPUT, timeout: Math.ceil(seconds * 1000), killSignal: 'SIGKILL' } as const;
    const child = execFile(file, args, options, (error, stdout, stderr) => {
      running.delete(child);
      if (!error) resolve(stdout);
      else if (cancelled.has(child)) reject(new Cancelled('the call was cancelled'));
      // `killed` is also true for too much output, which has a code.
      else if (error.killed && error.code === null) reject(new Error(late(seconds)));
      else reject(new Error(explain?.(error, stderr) ?? ownWords(stderr.trim() || error.message)));
    });
    running.add(child);
    if (child.pid !== undefined) started?.(child.pid);
    if (input !== undefined) {
      // A child that ended before it read says why by its exit.
      child.stdin?.on('error', () => {});
      child.stdin?.end(input);
    }
  });
}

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
    await execute(process.execPath, [launcher, '--help'], seconds =>
      `the download of the engine did not finish in ${seconds} s: run it again, or set UNDERPEEL_ENGINE_TIMEOUT to a larger number`);
  }
  return path;
}

/**
 * Sets the limit of address space, and becomes the engine: the process id stays, so the time limit, the cancel and the
 * signals reach the engine. The values are arguments, never text of the script. A lower limit that is already there
 * stays. Only the soft limit changes.
 */
const LIMITED = 'now=$(ulimit -S -v); [ "$now" != unlimited ] && [ "$now" -le "$1" ] || ulimit -S -v "$1"; shift; exec "$@"';

/** How the engine says that an allocation failed. Rust aborts, and some libraries answer or panic instead. */
const NO_MEMORY = /memory allocation of \d+ bytes failed|: out of memory$|Cannot allocate memory|Allocating new space .* failed/m;

/** What to say when the engine ended for lack of memory, or undefined for another failure. */
function memoryError(limit: number | undefined, { signal }: Failure, stderr: string): string | undefined {
  // A SIGKILL that underpeel did not send is the system, which kills when the memory ends.
  const killed = signal === 'SIGKILL';
  if (!killed && !NO_MEMORY.test(stderr)) return undefined;
  const what = killed ? 'the system stopped the engine, probably for lack of memory' : 'the engine ran out of memory';
  return `${what}${limit === undefined ? '' : ` (it could use ${limit} MB)`}.\n`
    + 'Close other programs, or use a copy of the .fig with only this page (in Figma, File > Save local copy)'
    + (limit === undefined ? '' : ', or set UNDERPEEL_MEMORY (MB)');
}

/** The start of each message about an engine that had no memory or no time: these say nothing about the cut. */
const NO_ROOM = /^(?:the engine ran out of memory|the system stopped the engine|the engine did not answer)/;

const cacheFolder = (): string => process.env['XDG_CACHE_HOME'] || join(homedir(), '.cache');

const late = (seconds: number): string =>
  `the engine did not answer in ${seconds} s and was stopped: set UNDERPEEL_ENGINE_TIMEOUT to a larger number of seconds`;

/**
 * Writes a cut of `file` in a process of its own, which gives its memory back and can be killed. Undefined when there
 * is no cut, for any reason: then the engine reads the whole file. Only a cancel is an error.
 */
async function writeCut(file: string, ids: string[], limit: number | undefined, turn: Turn): Promise<string | undefined> {
  let dir: string | undefined;
  try {
    dir = newCutDir();
    // The name of the file, in case an answer says it. The real path, so that the engine can say no other one.
    const out = join(realpathSync(dir), basename(file));
    // Node does not start under `ulimit -v`, which counts all of the address space. So the cut limits its own heap,
    // and the size of each part that it decompresses, from the limit of the engine.
    const heap = limit === undefined ? [] : [`--max-old-space-size=${Math.floor(limit / 2)}`];
    const most = limit === undefined ? [] : [String(Math.floor(limit / 4))];
    const answer = await execute(process.execPath, [...heap, CUT_ENTRY, file, out, ...most],
      seconds => `the cut did not finish in ${seconds} s`, undefined, turn.engine, ids.join('\n'));
    if ((JSON.parse(answer) as CutResult).cut) return out;
  } catch (error) {
    if (error instanceof Cancelled) {
      if (dir !== undefined) removeCutDir(dir);
      throw error;
    }
  }
  if (dir !== undefined) removeCutDir(dir);
  return undefined;
}

/** The cut of the file for these nodes. One run of a command cuts the same file for the same nodes once. */
async function cutOf(file: string, ids: string[], limit: number | undefined, turn: Turn): Promise<{ key: string; path: string } | undefined> {
  const found = await stat(file).catch(() => undefined);
  if (!found || !worthCutting(file)) return undefined;
  const wanted = [...new Set(ids.map(id => NODE_ID.test(id) ? id.replaceAll('-', ':') : id))].sort();
  const key = JSON.stringify([absolute(file), found.size, found.mtimeMs, wanted]);
  if (!cuts.has(key)) cuts.set(key, await writeCut(file, wanted, limit, turn));
  const path = cuts.get(key);
  return path === undefined ? undefined : { key, path };
}

/** True when both paths reach one file, through any link. */
async function sameFile(a: string, b: string): Promise<boolean> {
  const [first, second] = await Promise.all([a, b].map(path => stat(path).catch(() => undefined)));
  return first !== undefined && first.dev === second?.dev && first.ino === second.ino;
}

/** A node that the cut does not have is not in the file either: the whole file gives the same error. */
const NOT_FOUND = /^node .+ not found/;

let swept = false;

/**
 * The second argument is always the .fig file. `ids` are the nodes that the answer is about: then the engine can read a
 * cut of the file.
 */
async function run(args: string[], ids?: string[]): Promise<string> {
  const file = args[1]!;
  assertLocal(file);
  const before = stops;
  const cancel = (): never => { throw new Cancelled('the call was cancelled'); };
  // A wrong value fails before any wait.
  memoryLimit();
  const cutting = cutEnabled();
  const engine = await binary();
  if (!swept) {
    swept = true;
    sweepCuts();
  }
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
    // The limit comes from the memory that is free now, after the engine before this one.
    const limit = memoryLimit();
    const read = (all: string[], advice?: string): Promise<string> => {
      const [program, programArgs] = limit === undefined
        ? [engine, all]
        : ['/bin/sh', ['-c', LIMITED, 'underpeel', String(limit * 1024), engine, ...all]];
      return execute(program, programArgs, late, (error, stderr) => {
        const lack = memoryError(limit, error, stderr);
        return lack && advice ? `${lack}.\n${advice}` : lack;
      }, release.engine);
    };
    const part = cutting && ids ? await cutOf(file, ids, limit, release) : undefined;
    if (stops !== before) cancel();
    // What the engine said about the cut, when the whole file may not get as far.
    let ofTheCut: Error | undefined;
    if (part) {
      // As the JSON of an answer has a path, and then as a plain text has it.
      const inJson = (path: string): string => JSON.stringify(path).slice(1, -1);
      const said = (text: string): string => text.replaceAll(inJson(part.path), inJson(file)).replaceAll(part.path, file);
      try {
        return said(await read(args.with(1, part.path)));
      } catch (error) {
        if (error instanceof Cancelled || NOT_FOUND.test((error as Error).message)) throw error;
        // Whatever the cut did, the whole file has the last word, if it has room for one.
        const { message } = error as Error;
        if (!NO_ROOM.test(message)) ofTheCut = new Error(said(message));
        cuts.set(part.key, undefined);
        if (stops !== before) cancel();
      }
    }
    // Only a search reads the whole file and has a narrow form.
    try {
      return await read(args, cutting && args[0] === 'search' && !ids
        ? 'A search inside one screen needs much less memory: give its link or id (find --node).' : undefined);
    } catch (error) {
      throw ofTheCut && NO_ROOM.test((error as Error).message) ? ofTheCut : error;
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

/** Puts on each instance the name and the identity its component has in the design system. */
function nameComponents(node: EngineNode, { components = {}, componentSets = {} }: EngineReply): void {
  const component = components[node.componentId ?? ''];
  if (component) {
    node.component = componentSets[component.componentSetId ?? '']?.name ?? component.name;
    node.componentKey = component.componentSetId ?? node.componentId!;
  } else if (node.type === 'INSTANCE') node.component = null;
  for (const child of node.children ?? []) nameComponents(child, { components, componentSets });
}

async function readReply(file: string, node: string): Promise<EngineReply & { document: EngineNode }> {
  const reply = JSON.parse(await run(['nodes', file, node], [node])) as EngineReply;
  if (!reply.document?.id) throw new Error('the engine returned no document for this node');
  nameComponents(reply.document, reply);
  return reply as EngineReply & { document: EngineNode };
}

/** Reads one node with its instances expanded and its final geometry. */
export async function readNode(file: string, node: string): Promise<DesignNode> {
  return (await readReply(file, node)).document;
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
 * an argument that starts with a dash as an option: the caller gives only ids and links.
 */
export async function readNodesAndNames(file: string, nodes: string[]): Promise<Names & { documents: DesignNode[] }> {
  const output = await run(['nodes', file, '--ids', ...nodes], nodes);
  const styles: Names['styles'] = {}, components: Names['components'] = {};
  const documents = output.trim().split('\n').map(line => {
    const reply = JSON.parse(line) as EngineReply & { error?: string };
    if (reply.error) throw new Error(ownWords(reply.error));
    if (!reply.document?.id) throw new Error('the engine returned no document for this node');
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
  const reply = JSON.parse(await run(['tree', file, '--depth', '1', '--json'], [PAGES])) as {
    children?: (Page & { visible?: boolean })[];
  };
  if (!reply.children) throw new Error('the engine returned no pages');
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
}
export interface Found {
  results: FoundNode[];
  more: boolean;
  /** Matches left out because the layer is hidden or is on an internal page. */
  excluded: number;
  /** False when the engine stopped before it read everything. */
  complete: boolean;
  /** Seconds after which the engine stopped the search, when its time was the reason. */
  deadline?: number;
}

/** The highest limit that `findNodes` takes. */
export const MAX_RESULTS = 200;

interface Match { field?: string; span?: { start?: number }; snippet?: { text?: string; sourceStart?: number; truncatedStart?: boolean; truncatedEnd?: boolean } }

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

/** `types` is a list of node types, as the engine takes it. */
async function search(file: string, query: string, limit: number, types?: string, node?: string): Promise<Found> {
  // The engine reads a query that starts with a dash as an option. It ignores spaces around the query.
  const text = query.startsWith('-') ? ` ${query}` : query;
  const args = ['search', file, text, ...(node ? ['--node', node] : []), ...(types ? ['--type', types] : []), '--limit', String(limit)];
  const reply = JSON.parse(await run(args, node ? [node] : undefined)) as {
    results?: { ref: { nodeId: string }; type: string; name: string; path: { id?: string; name: string }[]; matches?: Match[] }[];
    hasMore?: boolean;
    coverage?: {
      complete?: boolean; excluded?: { hidden?: number; internal?: number };
      reasons?: { code: string }[]; limits?: { deadlineMs?: number };
    };
  };
  if (!reply.results) throw new Error('the engine returned no search results');
  return {
    // The engine path goes from the document to the node itself.
    results: reply.results.map(r => {
      const chain = r.path.slice(2).flatMap(p => p.id ?? []);
      const said = matched(r.matches);
      return {
        id: r.ref.nodeId, type: r.type, name: r.name, path: r.path.slice(1, -1).map(p => p.name),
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
  return {
    results: results.slice(0, limit),
    more: definitions.more || instances.more || results.length > limit,
    excluded: definitions.excluded + instances.excluded,
    complete: definitions.complete && instances.complete,
    ...((definitions.deadline ?? instances.deadline) !== undefined && { deadline: definitions.deadline ?? instances.deadline }),
  };
}

/** Levels of the outline: a page, the sections in it, a screen and two levels inside, which tell a drawing apart. */
const OUTLINE_DEPTH = 6;

interface OutlineNode { id: string; type: string; name: string; size?: [number, number]; visible?: boolean; layoutMode?: string; children?: OutlineNode[] }

/**
 * The first levels of the whole file, by id, with types and sizes, and without places and fills. It takes a fraction of
 * the time of a search.
 */
export async function readOutline(file: string): Promise<Map<string, DesignNode>> {
  const reply = JSON.parse(await run(['tree', file, '--depth', String(OUTLINE_DEPTH), '--json'])) as { children?: OutlineNode[] };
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
  reply.children?.forEach(read);
  return byId;
}

export interface RenderedImage { path: string; width: number; height: number; warnings: string[] }

/**
 * Writes the image of one node. The extension of `out` sets the format. With `layout`, the image covers the box of
 * the node; without it, everything that the node draws, such as shadows.
 */
export async function renderNode(file: string, node: string, out: string, scale?: number, layout?: boolean): Promise<RenderedImage> {
  assertLocal(out);
  const args = ['export', file, node, out, ...(scale === undefined ? [] : ['--scale', String(scale)]),
    ...(layout ? ['--bounds', 'layout'] : [])];
  // An output that is the .fig itself: only the engine that reads that file can protect it.
  const ids = await sameFile(out, file) ? undefined : [node];
  const { path, width, height, warnings = [] } = JSON.parse(await run(args, ids)) as Partial<RenderedImage>;
  if (!path || !width || !height) throw new Error('the engine returned no image');
  return { path, width, height, warnings };
}

export interface Size { width: number; height: number }
/** One area where the capture and the node differ, in node px from its top-left corner. */
export interface Region {
  x: number; y: number; width: number; height: number;
  /** All layers under the area are texts, or all are image fills. */
  text: boolean;
  image: boolean;
  /** The deepest layers under the area. The engine shows only some of them. */
  layers: { id: string; type: string; name: string }[];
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
  const args = ['compare-image', file, node, capture, '--limit', String(limit),
    ...(scale === undefined ? [] : ['--scale', String(scale)]),
    ...(ignore.length ? ['--ignore', ignore.join(',')] : []),
    ...(fullPage ? ['--full-page'] : []),
    ...(strict ? ['--threshold', String(STRICT_THRESHOLD)] : []),
    ...(diff === undefined ? [] : ['--out', diff])];
  const layers = ignore.join(',').split(',').map(id => id.trim()).filter(Boolean);
  const ids = diff !== undefined && await sameFile(diff, file) ? undefined : [node, ...layers];
  const output = await run(args, ids).catch((e: Error) => { throw new Error(ownOptions(e.message)); });
  const reply = JSON.parse(output) as Partial<Omit<Comparison, 'regions'>> & {
    screenshot?: Size; frame?: Size; regionCount?: number; path?: string;
    regions?: (Omit<Region, 'layers'> & { nodes?: Region['layers'] })[] | null;
  };
  const { screenshot, frame, regions, regionCount, mismatch, uncompared, path, warnings = [] } = reply;
  // The whole document has no box, and the engine compares nothing.
  if (frame && !frame.width) throw new Error(`node ${node} has no size, as the whole document: use the id of a frame, from \`underpeel find\``);
  if (!screenshot || !frame || !regions || regionCount === undefined || mismatch === undefined || !reply.scale) {
    throw new Error('the engine returned no comparison');
  }
  return {
    capture: screenshot,
    node: frame,
    scale: reply.scale,
    mismatch,
    total: regionCount,
    regions: regions.map(({ x, y, width, height, text, image, nodes = [] }) => ({ x, y, width, height, text, image, layers: nodes })),
    ...(uncompared && { uncompared }),
    ...(path && { diff: path }),
    warnings,
  };
}

type VariableValue = number | { type?: string; id?: string };
interface Variable { id: string; resolvedType?: string; scopes?: string[]; valuesByMode?: Record<string, VariableValue> }

/**
 * The spacing values that the design system of the file declares: its local number variables that are limited to
 * gap, in every mode. A name or an open scope would be a guess. Negative values pull layers together and are left out.
 */
export async function readGapVariables(file: string): Promise<number[]> {
  const { variables = [] } = JSON.parse(await run(['variables', file], [VARIABLES])) as { variables?: Variable[] };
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
    const { nodeId, document } = JSON.parse(line) as { nodeId: string; document?: DesignNode };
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
  const reply = JSON.parse(await run(['variables', file, ...(node === undefined ? [] : [node])], [node ?? VARIABLES])) as {
    collections?: Collection[];
    variables?: (Variable & { name: string; variableCollectionId?: string })[];
  };
  const { variables, collections = [] } = reply;
  if (!variables) throw new Error('the engine returned no variables');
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
