import { constants, mkdtempSync, rmSync } from 'node:fs';
import { access, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { parseScreen } from '../android.ts';
import { parseCompose } from '../compose.ts';
import { checkPage, type PageCheck } from '../check-page.ts';
import { assertLocal, compareImage, MAX_REGIONS, readNode, renderNode, type Comparison, type Region } from '../engine.ts';
import { systemError } from '../failure.ts';
import { isIos, parseIos } from '../ios.ts';
import { locate, shrink, type Gray } from '../locate.ts';
import { pageScript } from '../page-script.ts';
import { parsePage } from '../page.ts';
import { cropPng, readGray } from '../png.ts';
import { check, plan, type Check, type Difference } from '../spacing.ts';
import { sameFile, target } from '../target.ts';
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
  // The rows below hold both bars, so no number is safe for one of them.
  return `${start}; system bars can take ${bars} px in total: look at the capture, then split them between --crop-top and --crop-bottom`;
}

function formatRegion({ x, y, width, height, text, image, layers }: Region): string {
  const [left, top, wide, high] = [x, y, width, height].map(Math.round);
  const mark = text ? ' (text)' : image ? ' (image)' : '';
  const names = layers.map(l => `${oneLine(l.name)} [${l.id}]${l.drawn ? ` (${l.drawn} in render)` : ''}`).join(', ') || 'no layer';
  return `x=${left} y=${top} ${wide}x${high}${mark}: ${names}`;
}

/** Rows in capture px, 0 when the option is absent. */
function rows(option: string, value: string | undefined): number {
  if (value === undefined) return 0;
  if (!/^\d+$/.test(value)) throw new UsageError(`${option} takes a number of capture pixels`);
  return Number(value);
}

/** The ids of `--ignore`. The engine would read one that starts with a dash as an option. */
function ignoredIds(ignore: string[] = []): string[] {
  if (ignore.some(id => !id.trim() || id.trim().startsWith('-'))) throw new UsageError('--ignore takes a node id');
  return ignore.flatMap(ids => ids.split(',')).map(id => id.trim());
}

/** The engine says no path when it cannot read the capture, and it reads the .fig first: so this comes before it. */
async function assertCapture(capture: string): Promise<void> {
  const found = await stat(capture).catch((e: NodeJS.ErrnoException) => {
    throw e.code === 'ENOENT' ? new Error(`capture not found: ${capture}`) : systemError(e.code ?? '', capture) ?? e;
  });
  if (found.isDirectory()) throw new Error(`the capture ${capture} is a folder.\nGive the PNG file, or the .json of the page.`);
  await access(capture, constants.R_OK).catch((e: NodeJS.ErrnoException) => { throw systemError(e.code ?? '', capture) ?? e; });
}

/** Calls `use` with a new folder. The folder never outlives the call. */
async function withFolder<T>(use: (dir: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'underpeel-review-'));
  // A signal skips `finally`, and cannot come between these two steps: nothing here awaits. Once the folder is gone, the signal goes on and ends the process.
  const stop = (signal: NodeJS.Signals): void => {
    rmSync(dir, { recursive: true, force: true });
    process.kill(process.pid, signal);
  };
  process.once('SIGINT', stop).once('SIGTERM', stop);
  try {
    return await use(dir);
  } finally {
    process.off('SIGINT', stop).off('SIGTERM', stop);
    await rm(dir, { recursive: true, force: true });
  }
}

/** Calls `use` with a copy of the capture without the rows of `crop`. The copy never outlives the call. */
async function withCrop<T>(capture: string, { top, bottom }: Crop, use: (path: string) => Promise<T>): Promise<T> {
  if (!top && !bottom) return use(capture);
  const cropped = cropPng(await readFile(capture), top, bottom);
  return withFolder(async dir => {
    const path = join(dir, 'capture.png');
    await writeFile(path, cropped);
    return use(path);
  });
}

/** The capture without the rows of `crop`, as `withCrop` gives it to the engine. */
function cut({ width, height, data }: Gray, { top, bottom }: Crop): Gray {
  return { width, height: height - top - bottom, data: data.subarray(top * width, (height - bottom) * width) };
}

/** Pixels of the image of the design above which the check takes too long at the density of the capture. */
const LARGE = 8e6;

/** Measures on the capture each spacing of the node, against the image of the design at the same density. */
async function checkSpacings(file: string, node: string, capture: string, crop: Crop, scale: number, ignore?: string[]): Promise<Check> {
  // The engine reads the file again in each call, so the calls go one at a time.
  const wanted = plan(await readNode(file, node), ignoredIds(ignore));
  if (!wanted.spacings.length) return check(wanted, []);
  // A large capture is reduced by a whole number, to 1x or a little more: the offsets stay in node px.
  const { width, height } = wanted.root.absoluteBoundingBox!;
  const factor = width * height * scale * scale > LARGE ? Math.max(1, Math.floor(scale)) : 1;
  return withFolder(async dir => {
    const { path } = await renderNode(file, wanted.root.id, join(dir, 'design.png'), scale / factor, true);
    const design = readGray(await readFile(path));
    const screen = cut(readGray(await readFile(capture)), crop);
    return check(wanted, locate(design, factor > 1 ? shrink(screen, factor) : screen, wanted.anchors, scale / factor));
  });
}

const signed = (n: number): string => `${n > 0 ? '+' : ''}${n}`;
const num = (n: number): number => Math.round(n * 10) / 10 + 0;

function differenceLine({ spacing: s, design, screen, change, estimate, inset }: Difference): string {
  const where = s.kind === 'edge' ? `${s.side} → ${oneLine(s.to.name)}` : `${s.axis} ${s.lines ? 'lines ' : ''}${oneLine(s.from.name)} → ${oneLine(s.to.name)}`;
  return `${where}: ${num(design)} in the design, ${num(screen)} on the screen (${signed(num(change))})${estimate ? ' estimate' : ''}${inset ? ', or a padding in the view' : ''}`;
}

/** The spacings that differ, grouped by container, then what was not checked. The largest differences come first. */
function formatSpacings({ total, checked, estimated, notFound, hidden: flexible, differences }: Check, limit: number): string[] {
  const shown = [...differences].sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, limit);
  const containers = new Map<string, { name: string; lines: Map<string, number> }>();
  for (const d of differences.filter(one => shown.includes(one))) {
    const { id, name } = d.spacing.container;
    const group = containers.get(id) ?? { name, lines: new Map<string, number>() };
    const text = differenceLine(d);
    group.lines.set(text, (group.lines.get(text) ?? 0) + 1);
    containers.set(id, group);
  }
  const lines = [...containers].flatMap(([id, group]) => [
    `${oneLine(group.name)} [${id}]`, ...[...group.lines].map(([text, count]) => `  ${text}${count > 1 ? ` ×${count}` : ''}`),
  ]);
  const hidden = differences.length - shown.length;
  const more = hidden === 1 ? 'more spacing differs' : 'more spacings differ';
  if (hidden) lines.push(`${hidden} ${more}: ${limit < MAX_REGIONS ? `use --limit ${Math.min(limit * 4, MAX_REGIONS)}` : 'fix these and run again'}`);
  if (flexible) {
    const spacings = flexible === 1 ? 'flexible spacing also differs' : 'flexible spacings also differ';
    lines.push(`${flexible} ${spacings}, not listed while a fixed one differs`);
  }
  if (total) {
    const unknown = total - checked;
    let rest = estimated ? ` (${estimated} by estimate)` : '';
    // "All" is only true when no spacing is left out.
    if (checked && !differences.length) {
      if (unknown) rest = `, no difference above 1 px${estimated ? ` (2 px for the ${estimated} by estimate)` : ''} in them`;
      else rest = estimated ? `, all within tolerance: 1 px, or 2 px for the ${estimated} by estimate` : ', all within 1 px';
    }
    lines.push(`${checked} of ${total} spacings checked${rest}${unknown ? `; ${unknown} unknown` : ''}`);
  }
  if (notFound) lines.push(`${notFound} ${notFound === 1 ? 'layer' : 'layers'} not found in the capture`);
  return lines;
}

/** What "no difference" leaves open. Spacings that were checked cover shifts above 1 px, and only those. */
function blindSpot(strict = false, spacings?: Check): string {
  const colors = strict ? 'very light borders and backgrounds' : 'light borders and small color differences';
  const { checked = 0, estimated = 0, total = 0 } = spacings ?? {};
  if (!checked) return `it can miss 1 px shifts, ${colors}: check the values with underpeel measure`;
  if (checked === total) return `it can miss shifts of ${estimated ? 2 : 1} px, ${colors}: check the values with underpeel measure`;
  const left = total - checked;
  return `${left} ${left === 1 ? 'spacing was' : 'spacings were'} not checked, and it can miss ${colors}: check those with underpeel measure`;
}

/** The spacings, a summary line and one line per region. The line about more regions says how to see them. */
export function formatReview(comparison: Comparison, limit: number, crop: Crop, strict = false, spacings?: Check): string {
  const { scale, mismatch, total, regions, uncompared, diff, warnings } = comparison;
  const percent = mismatch < 0.001 ? '<0.1' : (mismatch * 100).toFixed(1);
  const at = scale === 1 ? '' : `, scale ${scale}`;
  const count = total === 1 ? '1 region differs' : `${total} regions differ`;
  const none = spacings?.differences.length ? 'no region differs' : 'no differences found';
  const summary = total === 0 ? none : `${count}, ${percent}% of pixels`;
  // With the capture moved as a whole, a bar can be the cause of the lines: the warning goes first, and they stay.
  const bars = spacings?.shifted && uncompared?.below ? spacings.shifted : 0;
  const lines = [
    ...bars ? [`warning: everything is ${bars} px lower in the capture, which is taller than the node: if it has a status bar, cut it with --crop-top; if not, check the space at the top`] : [],
    ...spacings ? formatSpacings(spacings, limit) : [],
    summary + at, ...regions.map(formatRegion),
  ];
  if (total === 0 && !spacings?.differences.length) lines.push(blindSpot(strict, spacings));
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

/** The layers named in the line of the ones that were not found. */
const NAMED = 5;

/** The spacings of a page, then what the check leaves open. */
export function formatPage(result: PageCheck, limit: number): string {
  const { missing, layers, compared, widths, checked, differences, native } = result;
  const found = layers - missing.length;
  const place = native ? 'screen' : 'page';
  const lines = widths ? [`warning: the ${place} is ${num(widths.page)}${native ? '' : ' px'} wide and the node is ${num(widths.design)}: open it at the width of the node, or a flexible space differs too`] : [];
  if (!compared) {
    lines.push(`not compared: only ${found} of the ${layers} layers of the node were found on the ${place}. Check the node, the ${place} and ${native ? '--root' : 'the selector of the script'}`);
  } else lines.push(...formatSpacings(result, limit));
  if (missing.length) {
    const names = new Map<string, { id: string; count: number }>();
    for (const { id, name } of missing) {
      const known = names.get(name);
      if (known) known.count++;
      else names.set(name, { id, count: 1 });
    }
    const shown = [...names].slice(0, NAMED).map(([name, { id, count }]) => `${oneLine(name)} [${id}]${count > 1 ? ` ×${count}` : ''}`);
    lines.push(`not found on the ${place}: ${shown.join(', ')}${names.size > NAMED ? `, and ${names.size - NAMED} more` : ''}`);
  }
  if (checked && !differences.length) lines.push('this checks only positions: compare a PNG capture for the colors, the fonts and the images');
  return lines.join('\n');
}

/** The dots per inch of a screen, as `adb shell wm density` gives them. */
function parseDensity(value: string | undefined): number {
  const density = Number(value);
  if (value === undefined) throw new UsageError('the tree of an Android screen is in pixels: give --density N, the number of `adb shell wm density`');
  if (!Number.isInteger(density) || density < 100 || density > 1000) throw new UsageError('--density takes the number of `adb shell wm density`, such as 420');
  return density;
}

/** What only makes sense for an image. */
const FOR_IMAGES = ['diff', 'crop-top', 'crop-bottom', 'full-page', 'strict', 'scale', 'spacing'] as const;

export const reviewCommand: Command<string> = {
  usage: ['review <file.fig> <node> <capture.png> [--diff out.png] [--ignore <id>] [--crop-top N] [--crop-bottom N] [--full-page] [--strict] [--scale N] [--limit N] [--json] [--spacing (experimental)]   screen against design',
    'review <file.fig> <node> <page.json> [--ignore <id>] [--limit N] [--json]   spacings of a web page',
    'review <file.fig> <node> <screen.xml|tree.txt> --density N [--root <id>] [--ignore <id>] [--limit N] [--json]   spacings of an Android screen',
    'review <file.fig> <node> <tree.txt> [--root <id>] [--ignore <id>] [--limit N] [--json]   spacings of an iOS screen',
    'review --page-script [selector]   the script that gives page.json, to run in the page'],
  async run(args) {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true,
      options: {
        diff: { type: 'string' }, ignore: { type: 'string', multiple: true }, 'full-page': { type: 'boolean' }, strict: { type: 'boolean' },
        scale: { type: 'string' }, limit: { type: 'string' }, json: { type: 'boolean' },
        'crop-top': { type: 'string' }, 'crop-bottom': { type: 'string' }, spacing: { type: 'boolean' },
        'page-script': { type: 'boolean' }, density: { type: 'string' }, root: { type: 'string' },
      },
    });
    if (values['page-script']) {
      if (positionals.length > 1) throw new UsageError('--page-script takes one CSS selector, between quotes');
      return pageScript(positionals[0]);
    }
    const { file, asked, rest: [capture, extra] } = await target(positionals);
    const node = asked[0]?.node;
    if (!file || !node || !capture || extra !== undefined) throw new UsageError('review needs a file, a node and a capture');
    const limit = Number(values.limit ?? DEFAULT_LIMIT);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_REGIONS) throw new UsageError(`--limit takes 1 to ${MAX_REGIONS}`);
    const tree = /\.(xml|txt|json)$/i.exec(capture)?.[1]?.toLowerCase();
    for (const option of ['density', 'root'] as const) {
      if ((!tree || tree === 'json') && values[option] !== undefined) throw new UsageError(`--${option} is for the .xml or .txt of the screen of an app`);
    }
    if (tree) {
      const wrong = FOR_IMAGES.find(option => values[option] !== undefined);
      if (wrong) throw new UsageError(`--${wrong} is for a PNG capture`);
      assertLocal(capture);
      await assertCapture(capture);
      const text = await readFile(capture, 'utf8'), ios = tree === 'txt' && isIos(text);
      if (ios && values.density !== undefined) throw new UsageError('the tree of an iOS screen is in points: leave --density out');
      const density = ios || tree === 'json' ? 0 : parseDensity(values.density);
      const root = await readNode(file, node);
      if (!root.absoluteBoundingBox) throw new Error(`the node ${node} has no size, so it cannot be compared`);
      const page = tree === 'json' ? parsePage(text, capture) : ios ? parseIos(text, capture, root.absoluteBoundingBox.width, values.root)
        : (tree === 'txt' ? parseCompose : parseScreen)(text, capture, density, values.root);
      const result = checkPage(root, page, ignoredIds(values.ignore));
      return values.json ? JSON.stringify(result) : formatPage(result, limit);
    }
    const scale = parseScale(values.scale);
    const { diff, ignore } = values;
    ignoredIds(ignore);
    const crop = { top: rows('--crop-top', values['crop-top']), bottom: rows('--crop-bottom', values['crop-bottom']) };
    if (diff !== undefined && !/\.png$/i.test(diff)) throw new UsageError('--diff takes a path that ends in .png');
    assertLocal(capture);
    assertLocal(diff);
    if (diff !== undefined && (await sameFile(diff, capture) || await sameFile(diff, file))) {
      throw new UsageError('--diff cannot overwrite the capture or the .fig file');
    }
    await assertCapture(capture);
    let comparison = await withCrop(capture, crop, path =>
      compareImage(file, node, path, { limit, scale, ignore, fullPage: values['full-page'], strict: values.strict, diff }));
    let spacings: Check | undefined;
    // Experimental: it costs time and misses many spacings, so only who asks gets it.
    if (values.spacing) {
      try {
        spacings = await checkSpacings(file, node, capture, crop, comparison.scale, ignore);
      } catch (error) {
        // The regions are still true, so a capture that only the engine can read keeps them.
        comparison = { ...comparison, warnings: [...comparison.warnings, `spacings not checked: ${(error as Error).message}`] };
      }
    }
    if (values.json) {
      const clean = !comparison.total && !spacings?.differences.length;
      return JSON.stringify({ ...comparison, ...(spacings?.total && { spacings }), ...(clean && { note: blindSpot(values.strict, spacings) }) });
    }
    return formatReview(comparison, limit, crop, values.strict, spacings);
  },
};
