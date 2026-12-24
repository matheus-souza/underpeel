import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { compareImage, MAX_REGIONS, type Comparison, type Region } from '../engine.ts';
import { oneLine } from '../text.ts';
import { parseScale } from './render.ts';

const DEFAULT_LIMIT = 5;

function formatRegion({ x, y, width, height, text, image, layers }: Region): string {
  const [left, top, wide, high] = [x, y, width, height].map(Math.round);
  const mark = text ? ' (text)' : image ? ' (image)' : '';
  const names = layers.map(l => `${oneLine(l.name)} [${l.id}]`).join(', ') || 'no layer';
  return `x=${left} y=${top} ${wide}x${high}${mark}: ${names}`;
}

/** A summary line and one line per region. The line about more regions says how to see them. */
export function formatReview({ scale, mismatch, total, regions, uncompared, diff, warnings }: Comparison, limit: number): string {
  const percent = mismatch < 0.001 ? '<0.1' : (mismatch * 100).toFixed(1);
  const at = scale === 1 ? '' : `, scale ${scale}`;
  const lines = [total === 0 ? 'no differences' : `${total === 1 ? '1 region differs' : `${total} regions differ`}, ${percent}% of pixels${at}`, ...regions.map(formatRegion)];
  if (uncompared?.below) {
    lines.push(`warning: ${uncompared.below} px of the capture below the node were not compared; if it has a status bar at the top, crop it and run again`);
  }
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
  usage: ['review <file.fig> <node> <capture.png> [--diff out.png] [--ignore <id>] [--full-page] [--scale N] [--limit N] [--json]   screen against design'],
  async run(args) {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true,
      options: {
        diff: { type: 'string' }, ignore: { type: 'string', multiple: true }, 'full-page': { type: 'boolean' },
        scale: { type: 'string' }, limit: { type: 'string' }, json: { type: 'boolean' },
      },
    });
    const [file, node, capture, extra] = positionals;
    if (!file || !node || !capture || extra !== undefined) throw new UsageError('review needs a file, a node and a capture');
    const limit = Number(values.limit ?? DEFAULT_LIMIT);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_REGIONS) throw new UsageError(`--limit takes 1 to ${MAX_REGIONS}`);
    const scale = parseScale(values.scale);
    const { diff, ignore } = values;
    if (ignore?.some(id => !id.trim())) throw new UsageError('--ignore takes a node id');
    if (diff !== undefined && !/\.png$/i.test(diff)) throw new UsageError('--diff takes a path that ends in .png');
    if (diff !== undefined && resolve(diff) === resolve(capture)) throw new UsageError('--diff cannot overwrite the capture');
    await access(capture).catch(() => { throw new Error(`capture not found: ${capture}`); });
    const comparison = await compareImage(file, node, capture, { limit, scale, ignore, fullPage: values['full-page'], diff });
    return values.json ? JSON.stringify(comparison) : formatReview(comparison, limit);
  },
};
