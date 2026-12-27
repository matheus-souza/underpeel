import { mkdtempSync, rmSync } from 'node:fs';
import { access, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { assertLocal, compareImage, MAX_REGIONS, type Comparison, type Region } from '../engine.ts';
import { cropPng } from '../png.ts';
import { oneLine } from '../text.ts';
import { parseScale } from './render.ts';

const DEFAULT_LIMIT = 5;
/** From this number of regions, a taller capture probably has a status bar that moves everything. */
const MANY_REGIONS = 3;
/** The most that system bars take from the height of a capture. */
const MAX_BARS = 0.15;
/** No region is not proof. These are the differences that the comparison does not see, measured on real renders. */
const BLIND = 'it can miss 1 px shifts, light borders and small color differences';
const STRICT_BLIND = 'it can miss 1 px shifts, very light borders and backgrounds';

export interface Crop { top: number; bottom: number }

/** The rows below the node, and what to do about them. A number shows only when system bars can explain it. */
function rowsBelow(below: number, { capture, total }: Comparison, { top, bottom }: Crop): string {
  const start = `warning: ${below} px of the capture below the node were not compared`;
  if (total < MANY_REGIONS) return start;
  const bars = top + bottom + below;
  if (bars > MAX_BARS * (capture.height + top + bottom)) return `${start}; if it has system bars, cut them with --crop-top and --crop-bottom`;
  // The rows below hold both bars, so no number is safe for one of them.
  return `${start}; system bars can take ${bars} px in total: look at the capture, then split them between --crop-top and --crop-bottom`;
}

function formatRegion({ x, y, width, height, text, image, layers }: Region): string {
  const [left, top, wide, high] = [x, y, width, height].map(Math.round);
  const mark = text ? ' (text)' : image ? ' (image)' : '';
  const names = layers.map(l => `${oneLine(l.name)} [${l.id}]`).join(', ') || 'no layer';
  return `x=${left} y=${top} ${wide}x${high}${mark}: ${names}`;
}

/** Rows in capture px, 0 when the option is absent. */
function rows(option: string, value: string | undefined): number {
  if (value === undefined) return 0;
  if (!/^\d+$/.test(value)) throw new UsageError(`${option} takes a number of capture pixels`);
  return Number(value);
}

/** Calls `use` with a copy of the capture without the rows of `crop`. The copy never outlives the call. */
async function withCrop<T>(capture: string, { top, bottom }: Crop, use: (path: string) => Promise<T>): Promise<T> {
  if (!top && !bottom) return use(capture);
  const cropped = cropPng(await readFile(capture), top, bottom);
  const dir = mkdtempSync(join(tmpdir(), 'underpeel-crop-'));
  // A signal skips `finally`, and cannot come between these two steps: nothing here awaits. Once the copy is gone, the signal goes on and ends the process.
  const stop = (signal: NodeJS.Signals): void => {
    rmSync(dir, { recursive: true, force: true });
    process.kill(process.pid, signal);
  };
  process.once('SIGINT', stop).once('SIGTERM', stop);
  try {
    const path = join(dir, 'capture.png');
    await writeFile(path, cropped);
    return await use(path);
  } finally {
    process.off('SIGINT', stop).off('SIGTERM', stop);
    await rm(dir, { recursive: true, force: true });
  }
}

/** True when both paths reach one file, through symbolic links, hard links or linked folders. */
async function sameFile(a: string, b: string): Promise<boolean> {
  const [first, second] = await Promise.all([a, b].map(path => stat(path).catch(() => undefined)));
  return first !== undefined && first.dev === second?.dev && first.ino === second.ino;
}

const blindSpot = (strict = false): string => `${strict ? STRICT_BLIND : BLIND}: check the values with underpeel measure`;

/** A summary line and one line per region. The line about more regions says how to see them. */
export function formatReview(comparison: Comparison, limit: number, crop: Crop, strict = false): string {
  const { scale, mismatch, total, regions, uncompared, diff, warnings } = comparison;
  const percent = mismatch < 0.001 ? '<0.1' : (mismatch * 100).toFixed(1);
  const at = scale === 1 ? '' : `, scale ${scale}`;
  const count = total === 1 ? '1 region differs' : `${total} regions differ`;
  const summary = total === 0 ? 'no differences found' : `${count}, ${percent}% of pixels`;
  const lines = [summary + at, ...regions.map(formatRegion)];
  if (total === 0) lines.push(blindSpot(strict));
  if (uncompared?.below) lines.push(rowsBelow(uncompared.below, comparison, crop));
  if (uncompared?.missing) lines.push(`warning: the capture ends ${uncompared.missing} px before the node does`);
  lines.push(...warnings.map(w => `warning: ${oneLine(w)}`));
  if (diff) lines.push(`diff image: ${diff}`);
  const hidden = total - regions.length;
  if (hidden > 0) {
    lines.push(`${hidden} more regions: ${limit < MAX_REGIONS ? `use --limit ${Math.min(limit * 4, MAX_REGIONS)}` : 'fix these and run again'}`);
  }
  return lines.join('\n');
}

export const reviewCommand: Command<string> = {
  usage: ['review <file.fig> <node> <capture.png> [--diff out.png] [--ignore <id>] [--crop-top N] [--crop-bottom N] [--full-page] [--strict] [--scale N] [--limit N] [--json]   screen against design'],
  async run(args) {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true,
      options: {
        diff: { type: 'string' }, ignore: { type: 'string', multiple: true }, 'full-page': { type: 'boolean' }, strict: { type: 'boolean' },
        scale: { type: 'string' }, limit: { type: 'string' }, json: { type: 'boolean' },
        'crop-top': { type: 'string' }, 'crop-bottom': { type: 'string' },
      },
    });
    const [file, node, capture, extra] = positionals;
    if (!file || !node || !capture || extra !== undefined) throw new UsageError('review needs a file, a node and a capture');
    const limit = Number(values.limit ?? DEFAULT_LIMIT);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_REGIONS) throw new UsageError(`--limit takes 1 to ${MAX_REGIONS}`);
    const scale = parseScale(values.scale);
    const { diff, ignore } = values;
    const crop = { top: rows('--crop-top', values['crop-top']), bottom: rows('--crop-bottom', values['crop-bottom']) };
    // The engine would read an id that starts with a dash as an option.
    if (ignore?.some(id => !id.trim() || id.trim().startsWith('-'))) throw new UsageError('--ignore takes a node id');
    if (diff !== undefined && !/\.png$/i.test(diff)) throw new UsageError('--diff takes a path that ends in .png');
    assertLocal(capture);
    assertLocal(diff);
    if (diff !== undefined && (await sameFile(diff, capture) || await sameFile(diff, file))) {
      throw new UsageError('--diff cannot overwrite the capture or the .fig file');
    }
    await access(capture).catch(() => { throw new Error(`capture not found: ${capture}`); });
    const comparison = await withCrop(capture, crop, path =>
      compareImage(file, node, path, { limit, scale, ignore, fullPage: values['full-page'], strict: values.strict, diff }));
    if (values.json) return JSON.stringify(comparison.total ? comparison : { ...comparison, note: blindSpot(values.strict) });
    return formatReview(comparison, limit, crop, values.strict);
  },
};
