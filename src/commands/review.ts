import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { compareImage, MAX_REGIONS, type Comparison, type Region } from '../engine.ts';
import { cropPng } from '../png.ts';
import { oneLine } from '../text.ts';
import { parseScale } from './render.ts';

const DEFAULT_LIMIT = 5;
/** From this number of regions, a taller capture probably has a status bar that moves everything. */
const MANY_REGIONS = 3;
/** The most that system bars take from the height of a capture. */
const MAX_BARS = 0.15;

export interface Crop { top: number; bottom: number }

/** The rows below the node, and what to do about them. A number shows only when system bars can explain it. */
function rowsBelow(below: number, { capture, total }: Comparison, { top, bottom }: Crop): string {
  const start = `warning: ${below} px of the capture below the node were not compared`;
  if (total < MANY_REGIONS) return start;
  const bars = top + bottom + below;
  if (bars > MAX_BARS * (capture.height + top + bottom)) return `${start}; if it has system bars, cut them with --crop-top and --crop-bottom`;
  return `${start}; if they are a status bar at the top, run again with --crop-top ${top + below}; `
    + `with a navigation bar too, --crop-top and --crop-bottom add up to ${bars}`;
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
  const dir = await mkdtemp(join(tmpdir(), 'underpeel-crop-'));
  try {
    const path = join(dir, 'capture.png');
    await writeFile(path, cropped);
    return await use(path);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** A summary line and one line per region. The line about more regions says how to see them. */
export function formatReview(comparison: Comparison, limit: number, crop: Crop): string {
  const { scale, mismatch, total, regions, uncompared, diff, warnings } = comparison;
  const percent = mismatch < 0.001 ? '<0.1' : (mismatch * 100).toFixed(1);
  const at = scale === 1 ? '' : `, scale ${scale}`;
  const count = total === 1 ? '1 region differs' : `${total} regions differ`;
  const summary = total === 0 ? 'no differences' : `${count}, ${percent}% of pixels`;
  const lines = [summary + at, ...regions.map(formatRegion)];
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

export const reviewCommand: Command = {
  usage: ['review <file.fig> <node> <capture.png> [--diff out.png] [--ignore <id>] [--crop-top N] [--crop-bottom N] [--full-page] [--scale N] [--limit N] [--json]   screen against design'],
  async run(args) {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true,
      options: {
        diff: { type: 'string' }, ignore: { type: 'string', multiple: true }, 'full-page': { type: 'boolean' },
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
    if (ignore?.some(id => !id.trim())) throw new UsageError('--ignore takes a node id');
    if (diff !== undefined && !/\.png$/i.test(diff)) throw new UsageError('--diff takes a path that ends in .png');
    if (diff !== undefined && resolve(diff) === resolve(capture)) throw new UsageError('--diff cannot overwrite the capture');
    await access(capture).catch(() => { throw new Error(`capture not found: ${capture}`); });
    const comparison = await withCrop(capture, crop, path =>
      compareImage(file, node, path, { limit, scale, ignore, fullPage: values['full-page'], diff }));
    return values.json ? JSON.stringify(comparison) : formatReview(comparison, limit, crop);
  },
};
