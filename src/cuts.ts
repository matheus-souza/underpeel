/**
 * The cut copies of a .fig: where they are, and how long they last. Each one is in a folder that only the person can
 * read, with the process id of its underpeel in the name.
 */
import { lstatSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CutFailure } from './failure.ts';

const PREFIX = 'underpeel-cut-';
/** The folders of this module, and of no other program: the prefix, a process id and the six characters of mkdtemp. */
const NAME = new RegExp(`^${PREFIX}(\\d+)-\\w{6}$`);

/** False with `UNDERPEEL_CUT=off`. */
export function cutEnabled(): boolean {
  const value = process.env['UNDERPEEL_CUT'];
  if (value && value !== 'off') throw new Error(`UNDERPEEL_CUT takes only "off", not "${value}"`);
  return !value;
}

/** The path of the cut of a file for some nodes, by both, or why that file and nodes have no cut. */
export const cuts = new Map<string, string | CutFailure>();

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
