/**
 * The cut copies of a .fig: where they are, and how long they last. Each one is in a folder that only the person can
 * read, with the process id of its underpeel in the name.
 */
import { lstatSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CutFailure } from './failure.ts';
import { VARIABLES } from './fig/cut-message.ts';

const PREFIX = 'underpeel-cut-';
/** The folders of this module, and of no other program: the prefix, a process id and the six characters of mkdtemp. */
const NAME = new RegExp(`^${PREFIX}(\\d+)-\\w{6}$`);

function cutSetting(): string {
  const value = process.env['UNDERPEEL_CUT'] ?? '';
  if (value && value !== 'off' && value !== 'node') throw new Error(`UNDERPEEL_CUT takes only "off" or "node", not "${value}"`);
  return value;
}

/** False with `UNDERPEEL_CUT=off`. */
export const cutEnabled = (): boolean => cutSetting() !== 'off';

/** With `UNDERPEEL_CUT=node`, the program in Rust makes no cut. */
export const cutInNode = (): boolean => cutSetting() === 'node';

/** The path of a cut with the nodes of `ids`, or why there is none. */
export interface Cut { ids: Set<string>; part: string | CutFailure }

/** The cuts of each file, at one time of the file. */
const cuts = new Map<string, Cut[]>();

/**
 * The cut of these nodes. One with more than `VARIABLES` serves for them alone too: their list is the same. It does not
 * serve for some of its nodes: a search finds what is in the cut. A cut that failed says nothing about a smaller one.
 */
export function knownCut(file: string, ids: string[]): Cut | undefined {
  const all = cuts.get(file)?.filter(cut => ids.every(id => cut.ids.has(id)));
  return all?.find(cut => cut.ids.size === ids.length)
    ?? (ids.length === 1 && ids[0] === VARIABLES ? all?.find(cut => typeof cut.part === 'string') : undefined);
}

export function keepCut(file: string, cut: Cut): Cut {
  cuts.set(file, [...cuts.get(file) ?? [], cut]);
  return cut;
}

const folders = new Set<string>();

export function newCutDir(): string {
  const dir = mkdtempSync(join(tmpdir(), `${PREFIX}${process.pid}-`));
  folders.add(dir);
  return dir;
}

const remove = (dir: string): void => {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // The next run tries again.
  }
};

export function removeCutDir(dir: string): void {
  folders.delete(dir);
  remove(dir);
}

/** Removes every cut of this process: at its end, and after each call of a tool. */
export function removeCuts(): void {
  for (const dir of folders) removeCutDir(dir);
  cuts.clear();
}

function dead(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH';
  }
}

/** Removes the cuts that a killed underpeel left: only real folders of this person, of a process that ended. */
export function sweepCuts(root = tmpdir()): void {
  let names: string[];
  try {
    names = readdirSync(root);
  } catch {
    return;
  }
  for (const name of names) {
    const pid = Number(NAME.exec(name)?.[1]);
    if (!pid || !dead(pid)) continue;
    const dir = join(root, name);
    try {
      const found = lstatSync(dir);
      if (found.isDirectory() && found.uid === (process.getuid?.() ?? found.uid)) remove(dir);
    } catch {
      // Another process removed it.
    }
  }
}
