/**
 * What to say when something failed: first the cause, then the action that solves that cause, in three lines at most.
 * It reads no file and runs no process: the caller gives the facts. It only asks the system for the real path of the
 * temporary folder.
 */
import { realpathSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';
import { oneLine } from './text.ts';

/** What the program was doing. `cut` is the engine on a cut of the file, and `whole` the engine on the file itself. */
export type Phase = 'download' | 'making' | 'cut' | 'whole';

/**
 * `node` and `file` are about what the person asked. The others are about room, time or a program that failed, so the
 * cut can be the cause. `memory` is the limit of the program, and `killed` the memory of the computer, which ended.
 */
export type Kind = 'node' | 'file' | 'memory' | 'killed' | 'items' | 'time' | 'disk' | 'format' | 'crash' | 'other';

export class EngineError extends Error {
  /** The message also says why the cut failed. */
  withCut?: true;
  readonly kind: Kind;
  constructor(kind: Kind, message: string) {
    super(message);
    this.kind = kind;
  }
}

export interface Happened {
  phase: Phase;
  /** What the program wrote to stderr, in our words for its own names. */
  said: string;
  /** Seconds of the time limit, when the program passed it. */
  late?: number;
  signal?: string | undefined;
  code?: number | string | undefined;
  /** The memory limit, in MB. */
  limit?: number | undefined;
  /** The .fig, as the person gave it. */
  file: string;
  /** The size and the first bytes of the .fig, when it can be read. */
  head?: { size: number; zip: boolean } | undefined;
  command: string;
  /** The read is about some nodes, so it has a cut and a smaller form. */
  narrow: boolean;
  /** The person set the memory limit, so the other programs do not change it. */
  asked?: boolean;
  /** The path of the engine, for one that cannot start. A shell says it, and Node does not. */
  program?: string;
  /** The engine is the one of UNDERPEEL_ENGINE. */
  given?: boolean;
}

/** The largest answer that underpeel takes from a program, in MB. A text of Node holds a little more. */
export const MAX_ANSWER_MB = 500;

/** How the engine, and Node in the cut, say that an allocation failed. Rust aborts, and some libraries answer or panic. */
const NO_MEMORY = /memory allocation of \d+ bytes failed|(?:^|: )out of memory$|Cannot allocate memory|Allocating new space .* failed|heap out of memory|Fatal process out of memory|Array buffer allocation failed/m;

const SAVE = 'in Figma, File > Save local copy';
const PAGE_COPY = `use a copy of the .fig with only this page (${SAVE})`;
const REPORT = 'Run it again with UNDERPEEL_DEBUG=1, and report those lines.';

const where = (phase: Phase): string => phase === 'cut' ? 'a cut of the file' : 'the whole file';

/** The temporary folders that underpeel makes: a message does not give their paths. */
const OWN_FOLDERS = ['underpeel-cut-', 'underpeel-review-'];

/** On macOS the temporary folder is behind a link, and the engine gets the real path of the cut. */
function inOwnFolder(path: string): boolean {
  const roots = [tmpdir()];
  try {
    roots.push(realpathSync(tmpdir()));
  } catch {
    // Without the folder, there is nothing of ours in it.
  }
  return roots.some(root => OWN_FOLDERS.some(name => path.startsWith(join(root, name))));
}

/** macOS denies Desktop, Documents and Downloads to an application, whatever the permissions of the file say. */
export const PRIVACY = '\nmacOS can also deny the folder to your terminal or editor: see System Settings > Privacy & Security > Files and Folders.';

/** Errors of the system, by their code or by the words of the engine. Undefined for another one. */
export function systemError(code: string, path?: string, platform: string = process.platform): EngineError | undefined {
  const at = path === undefined ? undefined
    : inOwnFolder(path) ? 'the temporary folder' : oneLine(path);
  if (code === 'ENOSPC' || code === 'EDQUOT') {
    return new EngineError('disk', `the disk is full${at === undefined ? '' : `: cannot write ${at}`}.\n`
      + 'Free space on that disk, or write to another one (--out, TMPDIR).');
  }
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
    return new EngineError('file', `${code === 'EROFS' ? 'the disk is read-only' : 'no permission'}${at === undefined ? '' : `: ${at}`}.\n`
      + `Change the permission, or use another file or folder.${code === 'EPERM' && platform === 'darwin' ? PRIVACY : ''}`);
  }
  if (code === 'ENOENT') return new EngineError('file', `cannot find ${at ?? 'a file'}.\nCheck the path.`);
  if (code === 'EISDIR') return new EngineError('file', `${at ?? 'the path'} is a folder.\nGive the path of a file.`);
  return undefined;
}

/** The numbers of the system in the messages of the engine, and their codes. Some differ between Linux and macOS. */
const OS_ERRORS = new Map((['ENOENT', 'EPERM', 'EACCES', 'EISDIR', 'ENOSPC', 'EROFS', 'EDQUOT'] as const)
  .map(code => [constants.errno[code], code]));

function tooMany(said: string, { command, narrow }: Happened): EngineError | undefined {
  const [, what, limit] = /parse budget exceeded: (.+?) \(limit (\d+)\)/.exec(said) ?? [];
  if (!what) return undefined;
  const size = /bytes|memory/.test(what) ? `its layers take more than ${Math.floor(Number(limit) / 1024 / 1024)} MB`
    : `it has more than ${limit} ${what.replace('decoded ', '')}`;
  const advice = command === 'search' && !narrow
    ? 'Search inside one screen: give its link, or its id with find --node.'
    : `Give the link or id of one screen, or ${PAGE_COPY}.`;
  return new EngineError('items', `the file is too large for the engine to read whole: ${size}.\nMore memory does not help. ${advice}`);
}

const damaged = (file: string): EngineError => new EngineError('file',
  `${file} is damaged: a part of it cannot be read.\nCopy it again, or save a new local copy (${SAVE}).`);

/** The messages of the engine that a person can meet, in our words. Undefined for one that underpeel does not know. */
function known(happened: Happened): EngineError | undefined {
  const { said, head } = happened;
  const file = oneLine(happened.file);
  if (said.includes('invalid Zip archive')) {
    if (head?.size === 0) return new EngineError('file', `${file} is empty.\nSave the local copy again (${SAVE}).`);
    if (head?.zip && !said.includes('EOCD')) return damaged(file);
    if (head?.zip) {
      return new EngineError('file', `${file} is incomplete: its end is missing, so a download or a copy did not finish.\n`
        + `Copy it again, or save a new local copy (${SAVE}).`);
    }
    return new EngineError('file', `${file} is not a .fig file.\nGive the file that Figma saves (${SAVE}).`);
  }
  if (/Invalid checksum|corrupt deflate stream|Failed to parse block header|chunk at byte \d+ claims|truncated chunk header/.test(said)) return damaged(file);
  if (said.includes('no canvas.fig')) {
    return new EngineError('file', `${file} is a ZIP with no canvas.fig, so it is not a .fig.\nGive the file that Figma saves (${SAVE}).`);
  }
  if (said.includes('not a fig-kiwi canvas')) {
    return new EngineError('file', `${file} is not a design file: it is a FigJam board, a Figma Slides deck or alike, or it is damaged.\n`
      + `Give the .fig of a design file (${SAVE}).`);
  }
  if (/message does not match its schema|canvas\.fig has \d+ chunk/.test(said)) {
    return new EngineError('file', `the engine cannot read the layers of ${file}: the file is damaged, or newer than the engine.\n`
      + `Save a new local copy (${SAVE}). If it fails again, update underpeel.`);
  }
  if (/^node .+ not found/.test(said) || /^--ignore .+ is not a layer/.test(said)) return new EngineError('node', said);
  if (said.includes('the scale or the maximum size')) {
    return new EngineError('items', 'the image has more pixels than the engine can make.\nUse a smaller --scale or a smaller node, or write a .svg.');
  }
  // It says the two sizes and the options that solve it.
  if (/^screenshot is \d+(?:x\d+)? px/.test(said)) return new EngineError('file', said);
  if (said === 'screenshot must be a PNG') return new EngineError('file', 'the capture is not a PNG.\nSave the capture as a PNG.');
  if (said === 'invalid PNG screenshot') return new EngineError('file', 'the capture is a damaged PNG.\nCapture the screen again.');
  if (/output is read-only$/.test(said)) return new EngineError('file', 'the output file is read-only.\nAllow writes to it, or give another path.');
  const system = /^(?:(.*): )?[^:]*\(os error (\d+)\)$/.exec(said);
  if (system) return systemError(OS_ERRORS.get(Number(system[2])) ?? '', system[1]);
  return tooMany(said, happened);
}

function noMemory({ limit, asked, signal, command, narrow }: Happened): EngineError {
  // A SIGKILL that underpeel did not send is the system, which kills when the memory ends.
  const killed = signal === 'SIGKILL';
  const what = killed ? 'the system stopped the engine, probably for lack of memory' : 'the engine ran out of memory';
  // A higher limit does not help a computer with no memory left.
  const only = killed || asked || limit === undefined;
  const more = killed || limit === undefined ? 'close other programs'
    : asked ? `set UNDERPEEL_MEMORY above ${limit} (MB)` : 'close other programs, or set UNDERPEEL_MEMORY (MB)';
  // The pixels of an image take the memory, and a cut does not make them fewer.
  const less = command === 'export' ? 'Use a smaller --scale or a smaller node' : narrow ? 'Ask for a smaller node' : `U${PAGE_COPY.slice(1)}`;
  const action = `${less}, ${only ? 'or ' : ''}${more}`;
  // A search reads the whole file, and has a narrow form.
  const inside = command === 'search' && !narrow ? '.\nA search inside one screen needs much less memory: give its link or id (find --node).' : '';
  return new EngineError(killed ? 'killed' : 'memory', `${what}${limit === undefined ? '' : ` (it could use ${limit} MB)`}.\n${action}${inside}`);
}

/** The error of a program that underpeel ran. */
export function describe(happened: Happened): EngineError {
  const { phase, said, late, signal, code, given, program } = happened;
  if (late !== undefined) {
    const longer = 'UNDERPEEL_ENGINE_TIMEOUT to a larger number of seconds';
    if (phase === 'download') {
      return new EngineError('time', `the download of the engine did not finish in ${late} s.\nRun it again, or set ${longer}.`);
    }
    if (phase === 'making') return new EngineError('time', `the cut of the file was not ready in ${late} s.\nSet ${longer}.`);
    return new EngineError('time', `the engine did not answer in ${late} s on ${where(phase)} and was stopped.\nSet ${longer}.`);
  }
  if (code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
    return new EngineError('other', `the answer of the engine is larger than ${MAX_ANSWER_MB} MB.\nAsk for a smaller node.`);
  }
  const lines = said.split('\n').map(line => line.trim()).filter(Boolean);
  if (phase === 'download') {
    const system = /^E[A-Z]+(?=:)/.exec(said)?.[0];
    return (system && systemError(system, /'(.*)'/.exec(said)?.[1])) || new EngineError('other',
      `the download of the engine failed${lines[0] ? `: ${lines[0]}` : ''}\nCheck the network, and run the command again.`);
  }
  if (signal === 'SIGKILL' || NO_MEMORY.test(said)) return noMemory(happened);
  if (said.startsWith('the engine cannot start') || code === 'ENOENT' || code === 'EACCES') {
    const cause = said.startsWith('the engine cannot start') ? said
      : `the engine cannot start: ${program === undefined ? '' : `${oneLine(program)}: `}${String(code)}`;
    return new EngineError('other', `${cause}\n${given ? 'Check UNDERPEEL_ENGINE, or unset it.' : 'Run underpeel doctor.'}`);
  }
  const translated = known(happened);
  if (translated) return translated;
  const panic = lines.findIndex(line => line.includes('panicked at'));
  if (signal !== undefined || panic >= 0) {
    const how = signal === undefined ? `an internal fault: ${lines[panic + 1] ?? lines[panic]!}` : `signal ${signal}`;
    return new EngineError('crash', `the engine crashed (${how}). Your command is not the cause.\n${REPORT}`);
  }
  if (!said) return new EngineError('crash', `the engine ended with exit code ${String(code)} and gave no reason.\n${REPORT}`);
  return new EngineError('other', `figlens: ${said}`);
}

/** An answer of the engine that underpeel cannot use. */
export const badAnswer = (what: string): EngineError => new EngineError('other', `${what}.\n${REPORT}`);

/** Why there is no answer from the cut: it was not made, or the engine failed on it. */
export interface CutFailure { phase: 'making' | 'cut'; error: EngineError }

/** The cut could not be made, for a reason that its process or the file system gave. */
export function notMade(kind: Kind, limit: number | undefined, seconds?: number): EngineError {
  if (kind === 'memory') return new EngineError(kind, `underpeel could not make it in ${limit} MB of memory`);
  if (kind === 'killed') return new EngineError(kind, 'the system stopped it, probably for lack of memory');
  if (kind === 'time') return new EngineError(kind, `it was not ready in ${seconds} s`);
  if (kind === 'disk') return new EngineError(kind, 'underpeel could not write it in the temporary folder');
  return new EngineError(kind, 'underpeel cannot cut this file');
}

/** The kind of a failure of the process of the cut. */
export function cutKind(said: string, signal: string | undefined): Kind {
  if (signal === 'SIGKILL') return 'killed';
  if (NO_MEMORY.test(said)) return 'memory';
  return /ENOENT|ENOSPC|EDQUOT|EACCES|EPERM|EROFS/.test(said) ? 'disk' : 'other';
}

const first = (message: string): string => message.split('\n')[0]!.replace(/\.$/, '');

/** A limit that cuts a file of 436,000 layers, five times a large design system: 900 MB do, and 800 MB do not. */
const SURE_MB = 1200;

/** The limit of memory of the run. `asked` is a limit that the person set, and `total` the memory of the computer. */
export interface Room { limit: number | undefined; asked: boolean; total: number }

function cutAction({ phase, error: { kind, message } }: CutFailure, { limit, asked, total }: Room): string {
  // The engine ran out of memory on the cut: its own error has what helps.
  if ((kind === 'memory' || kind === 'killed') && phase === 'cut') return message.split('\n').slice(1).join(' ');
  if (kind === 'memory' && limit !== undefined) {
    const enough = Math.max(SURE_MB, limit * 2);
    return `Set UNDERPEEL_MEMORY above ${limit} (MB)${enough <= total ? `, such as ${enough}` : ''}`
      + `${asked ? '' : ', or close other programs'}: the cut needs more.`;
  }
  if (kind === 'killed') return 'Close other programs, and run the command again.';
  if (kind === 'time') return 'Set UNDERPEEL_ENGINE_TIMEOUT to a larger number of seconds.';
  if (kind === 'disk') return 'Free space in the temporary folder, or set TMPDIR to another one.';
  const copy = `${PAGE_COPY}.`;
  return copy[0]!.toUpperCase() + copy.slice(1);
}

const NO_ROOM: Kind[] = ['memory', 'killed', 'items', 'time'];

/**
 * Both reads failed. An answer about the node or the file stands alone, as one that the two reads gave. When the whole
 * file had no room or no time, an error of the engine on the cut comes first: the whole file did not get that far.
 */
export function both(whole: EngineError, cut: CutFailure, room: Room): EngineError {
  const { phase, error } = cut;
  if (whole.kind === 'node' || whole.kind === 'file' || error.message === whole.message) return whole;
  if (phase === 'cut' && NO_ROOM.includes(whole.kind) && !NO_ROOM.includes(error.kind)) {
    return new EngineError(error.kind, `${error.message}\nThe whole file also failed: ${first(whole.message)}.`);
  }
  const all = new EngineError(whole.kind, `${first(whole.message)}.\n`
    + `A cut with only the asked layers also failed: ${first(error.message)}.\n${cutAction(cut, room)}`);
  all.withCut = true;
  return all;
}

/** A group of pages has no whole file to read after its cut. The error of the engine on the cut says all alone. */
export function ofGroup(cut: CutFailure, room: Room): EngineError {
  if (cut.phase === 'cut') return cut.error;
  return new EngineError(cut.error.kind, `the whole file does not fit in the engine, and a cut of a part of its pages failed: ${first(cut.error.message)}.\n`
    + cutAction(cut, room));
}

/** The file is worth a cut, and UNDERPEEL_CUT stopped it. */
export function withoutCut(whole: EngineError): EngineError {
  if (!NO_ROOM.includes(whole.kind)) return whole;
  return new EngineError(whole.kind, `${first(whole.message)}.\nUnset UNDERPEEL_CUT: with a cut, the engine reads much less.`);
}

/** Errors that no code of underpeel throws on purpose. */
const UNEXPECTED = [TypeError, RangeError, ReferenceError, SyntaxError];

/** What to say for an error that no one translated yet. */
export function explain(error: unknown): unknown {
  if (!(error instanceof Error) || error instanceof EngineError) return error;
  const { code, syscall, path } = error as NodeJS.ErrnoException;
  if (syscall !== undefined && code !== undefined) {
    const system = systemError(code, path);
    if (system) return system;
  }
  if (!UNEXPECTED.some(type => error instanceof type) || code?.startsWith('ERR_PARSE_ARGS')) return error;
  return new Error(`underpeel failed in an unexpected way: ${first(error.message)}\n${REPORT}`, { cause: error });
}
