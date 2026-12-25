/**
 * Finds the drawing of layers of the design image in the capture, by normalized correlation. It is pure: no file,
 * process or network. A weak or ambiguous fit is not a measure: it gives no result.
 */
import type { Box } from './node.ts';
import type { Side } from './measure.ts';

/** One luminance byte for each pixel. */
export interface Gray { width: number; height: number; data: Uint8Array }

export interface Anchor {
  /** The box of the layer, in node px from the top-left corner of the node. */
  box: Box;
  /** The axis of the space that the layer limits. Only the offset on this axis has to be certain. */
  axis: 'x' | 'y';
  /** Only the band of this side: the other side of the box can move on its own. */
  side?: Side;
  /** A text can be found by the center of its ink, when its letters do not fit. */
  text?: boolean;
}

export interface Fit { /** Node px that the layer is away from its place in the design. */ dx: number; dy: number; estimate?: true }

/** Node px of the band of a side. */
const BAND = 12;
/** Node px around a predicted place where a layer is searched. */
const REACH = 64;
/** Capture px of background around the ink. */
const MARGIN = 2;
/** Levels of 255 above which a pixel is ink, on the clean image of the design. */
const INK = 6;
const MIN_SCORE = 0.9;
/** Another renderer draws letters up to 1 px away from their place, which lowers the score of a text that did not move. */
const MIN_TEXT_SCORE = 0.8;
/** Node px above and below the predicted place where the ink of a text is looked for. */
const TEXT_REACH = 4;
/** Part of the height of the ink of a text that the ink in the capture can differ: more than that is other content. */
const TEXT_HEIGHT = 0.35;
/** A second place with a score this close to the best one makes the fit ambiguous. */
const RIVAL = 0.05;
/** Largest difference of the mean level between the drawing and its fit. */
const MAX_SHADE = 24;
const COARSE_MIN = 0.35;
const CANDIDATES = 8;
/** A coarse place this far below the best one is not worth a look at full size. */
const COARSE_GAP = 0.3;
const COARSE_PIXELS = 1500;

interface Rect { x: number; y: number; width: number; height: number }
/** A drawing in capture px, ready to correlate. */
interface Template { rect: Rect; data: Float64Array; mean: number; norm: number }
/** A place of a template in the capture: offset in capture px from its place in the design. */
interface Place { dx: number; dy: number; score: number }

function sub(image: Gray, { x, y, width, height }: Rect): Uint8Array {
  const out = new Uint8Array(width * height);
  for (let row = 0; row < height; row++) {
    out.set(image.data.subarray((y + row) * image.width + x, (y + row) * image.width + x + width), row * width);
  }
  return out;
}

function clip(image: Gray, x0: number, y0: number, x1: number, y1: number): Rect {
  const x = Math.max(0, x0), y = Math.max(0, y0);
  return { x, y, width: Math.max(0, Math.min(image.width, x1) - x), height: Math.max(0, Math.min(image.height, y1) - y) };
}

/** The rectangle of the ink of an area, with its margin. The background is the median of the border of the area. */
function inkOf(image: Gray, area: Rect): Rect | undefined {
  const { width, height } = area;
  if (width < 2 || height < 2) return undefined;
  const data = sub(image, area);
  const border: number[] = [];
  for (let x = 0; x < width; x++) border.push(data[x]!, data[(height - 1) * width + x]!);
  for (let y = 1; y < height - 1; y++) border.push(data[y * width]!, data[y * width + width - 1]!);
  const background = border.sort((a, b) => a - b)[border.length >> 1]!;
  let left = width, top = height, right = -1, bottom = -1, count = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (Math.abs(data[y * width + x]! - background) <= INK) continue;
      count++;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  if (count < 6) return undefined;
  return clip(image, area.x + left - MARGIN, area.y + top - MARGIN, area.x + right + 1 + MARGIN, area.y + bottom + 1 + MARGIN);
}

/** The part of the design that stands for an anchor, in capture px. */
function areaOf(design: Gray, { box, side }: Anchor, scale: number): Rect {
  let { x, y, width, height } = box;
  if (side === 'top') height = Math.min(height, BAND);
  if (side === 'left') width = Math.min(width, BAND);
  if (side === 'bottom') [y, height] = [y + height - Math.min(height, BAND), Math.min(height, BAND)];
  if (side === 'right') [x, width] = [x + width - Math.min(width, BAND), Math.min(width, BAND)];
  return clip(design, Math.round(x * scale) - MARGIN, Math.round(y * scale) - MARGIN,
    Math.round((x + width) * scale) + MARGIN, Math.round((y + height) * scale) + MARGIN);
}

function templateOf(image: Gray, rect: Rect): Template | undefined {
  const pixels = sub(image, rect);
  const mean = pixels.reduce((sum, v) => sum + v, 0) / pixels.length;
  const data = Float64Array.from(pixels, v => v - mean);
  const norm = data.reduce((sum, v) => sum + v * v, 0);
  return norm > pixels.length ? { rect, data, mean, norm } : undefined;
}

/** A smaller image: each pixel is the mean of a square of `factor` pixels. */
function shrink(image: Gray, factor: number): Gray {
  const width = Math.floor(image.width / factor), height = Math.floor(image.height / factor);
  const data = new Uint8Array(width * height);
  const area = factor * factor;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let row = y * factor; row < (y + 1) * factor; row++) {
        for (let at = row * image.width + x * factor, end = at + factor; at < end; at++) sum += image.data[at]!;
      }
      data[y * width + x] = Math.round(sum / area);
    }
  }
  return { width, height, data };
}

/** Sums of the levels and of their squares above and left of each pixel: they give the variance of any window. */
interface Integral { image: Gray; sum: Float64Array; square: Float64Array }

function integral(image: Gray): Integral {
  const stride = image.width + 1;
  const sum = new Float64Array(stride * (image.height + 1)), square = new Float64Array(sum.length);
  for (let y = 0; y < image.height; y++) {
    let line = 0, lineSquare = 0;
    for (let x = 0; x < image.width; x++) {
      const value = image.data[y * image.width + x]!;
      line += value;
      lineSquare += value * value;
      sum[(y + 1) * stride + x + 1] = sum[y * stride + x + 1]! + line;
      square[(y + 1) * stride + x + 1] = square[y * stride + x + 1]! + lineSquare;
    }
  }
  return { image, sum, square };
}

/** The correlation of the template with the window at `x`, `y`, from -1 to 1. Also null for another shade. */
function correlate({ image, sum, square }: Integral, t: Template, x: number, y: number): number {
  const { width, height } = t.rect, stride = image.width + 1;
  const a = y * stride + x, b = a + width, c = a + height * stride, d = c + width;
  const total = sum[d]! - sum[c]! - sum[b]! + sum[a]!;
  const count = width * height;
  const variance = square[d]! - square[c]! - square[b]! + square[a]! - total * total / count;
  if (variance <= count || Math.abs(total / count - t.mean) > MAX_SHADE) return 0;
  let dot = 0;
  for (let row = 0, i = 0; row < height; row++) {
    for (let at = (y + row) * image.width + x, end = at + width; at < end; at++, i++) dot += t.data[i]! * image.data[at]!;
  }
  return dot / Math.sqrt(variance * t.norm);
}

interface Level { capture: Integral; design: Gray }

/** A search of one template around predicted offsets, coarse first. */
class Search {
  private readonly levels = new Map<number, Level>();
  private readonly design: Gray;
  private readonly capture: Gray;
  private readonly scale: number;

  constructor(design: Gray, capture: Gray, scale: number) {
    this.design = design;
    this.capture = capture;
    this.scale = scale;
  }

  private level(factor: number): Level {
    let level = this.levels.get(factor);
    if (!level) {
      level = factor === 1 ? { design: this.design, capture: integral(this.capture) }
        : { design: shrink(this.design, factor), capture: integral(shrink(this.capture, factor)) };
      this.levels.set(factor, level);
    }
    return level;
  }

  /** The smallest reduction that keeps the template cheap, without losing its shape. */
  private factor({ width, height }: Rect): number {
    const wanted = Math.ceil(Math.sqrt(width * height / COARSE_PIXELS));
    return Math.max(1, Math.min(wanted, Math.floor(2 * this.scale), Math.floor(Math.min(width, height) / 6)));
  }

  /** Every place that fits within reach of the predictions, the best first. */
  places(template: Template, predictions: [number, number][]): Place[] {
    const { rect } = template;
    const factor = this.factor(rect);
    const { design, capture } = this.level(factor);
    const small = clip(design, Math.floor(rect.x / factor), Math.floor(rect.y / factor),
      Math.ceil((rect.x + rect.width) / factor), Math.ceil((rect.y + rect.height) / factor));
    const coarse = templateOf(design, small);
    if (!coarse) return [];
    const reach = Math.ceil(REACH * this.scale / factor);
    const stride = capture.image.width;
    // The windows of the predictions overlap: each place is correlated once.
    const seen = new Uint8Array(stride * capture.image.height);
    const good: Place[] = [];
    for (const [px, py] of predictions) {
      const x0 = small.x + Math.round(px / factor), y0 = small.y + Math.round(py / factor);
      for (let y = Math.max(0, y0 - reach); y <= Math.min(capture.image.height - small.height, y0 + reach); y++) {
        for (let x = Math.max(0, x0 - reach); x <= Math.min(stride - small.width, x0 + reach); x++) {
          if (seen[y * stride + x]) continue;
          seen[y * stride + x] = 1;
          const score = correlate(capture, coarse, x, y);
          if (score >= COARSE_MIN) good.push({ dx: (x - small.x) * factor, dy: (y - small.y) * factor, score });
        }
      }
    }
    const peaks: Place[] = [];
    for (const place of good.sort((a, b) => b.score - a.score)) {
      if (peaks.length >= CANDIDATES || (peaks.length && place.score < peaks[0]!.score - COARSE_GAP)) break;
      if (!peaks.some(p => Math.abs(p.dx - place.dx) <= 2 * factor && Math.abs(p.dy - place.dy) <= 2 * factor)) peaks.push(place);
    }
    return peaks.map(peak => this.refine(template, peak, factor)).sort((a, b) => b.score - a.score);
  }

  /** The best place at full size near a coarse one. */
  private refine(template: Template, peak: Place, factor: number): Place {
    const { capture } = this.level(1);
    const { rect } = template;
    let best: Place = { dx: peak.dx, dy: peak.dy, score: -1 };
    const at = (dx: number, dy: number): number => {
      const x = rect.x + dx, y = rect.y + dy;
      return x < 0 || y < 0 || x + rect.width > capture.image.width || y + rect.height > capture.image.height
        ? -1 : correlate(capture, template, x, y);
    };
    const around = ({ dx: x, dy: y }: Place, reach: number, step: number): void => {
      for (let dy = y - reach; dy <= y + reach; dy += step) {
        for (let dx = x - reach; dx <= x + reach; dx += step) {
          const score = at(dx, dy);
          if (score > best.score) best = { dx, dy, score };
        }
      }
    };
    // A drawing still fits 1 px away from its place, so every other px finds the area, and its neighbors the place.
    const step = factor > 2 ? 2 : 1;
    around(peak, step * Math.ceil(factor / step), step);
    if (step > 1) around(best, step - 1, 1);
    return best;
  }
}

/** True when two rectangles share more than half of the smaller one. */
function covers(a: Rect, b: Rect): boolean {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 && w * h > Math.min(a.width * a.height, b.width * b.height) / 2;
}

/**
 * The fit of one layer. With several places that fit alike, only the one at a predicted offset counts, and only when
 * the others are much farther from it.
 */
function choose(places: Place[], anchor: Anchor, predictions: [number, number][], scale: number): Place | undefined {
  const best = places[0];
  if (!best || best.score < (anchor.text ? MIN_TEXT_SCORE : MIN_SCORE)) return undefined;
  const along = (p: { dx: number; dy: number }): number => anchor.axis === 'x' ? p.dx : p.dy;
  const rivals = places.filter(p => p.score >= best.score - RIVAL);
  if (rivals.every(p => Math.abs(along(p) - along(best)) <= scale)) return best;
  const away = (p: Place): number => Math.min(...predictions.map(([dx, dy]) => Math.hypot(p.dx - dx, p.dy - dy)));
  const [near, next] = rivals.map(place => ({ place, away: away(place) })).sort((a, b) => a.away - b.away);
  return near!.away <= 8 * scale && near!.away * 4 <= next!.away ? near!.place : undefined;
}

/**
 * The vertical offset of a text whose letters do not fit, as with another font: how far the center of its ink is.
 * It is less exact than a fit, so it is marked as an estimate.
 */
function estimate(capture: Gray, layer: Rect, ink: Rect, [px, py]: [number, number], scale: number): Fit | undefined {
  const reach = Math.round(TEXT_REACH * scale);
  // Another font can make the text wider, so the area goes on to the right.
  const window = clip(capture, layer.x + px, layer.y + py - reach, layer.x + px + layer.width + 2 * reach, layer.y + py + layer.height + reach);
  const seen = inkOf(capture, window);
  // Ink that reaches the border of the window is cut, or is a neighbor: its center says nothing.
  const whole = seen && seen.y > window.y && seen.y + seen.height < window.y + window.height;
  if (!whole || Math.abs(seen.height - ink.height) > ink.height * TEXT_HEIGHT) return undefined;
  return { dx: 0, dy: (seen.y + seen.height / 2 - ink.y - ink.height / 2) / scale, estimate: true };
}

/**
 * True when another text with the same height is above or below, near: after a change of about one line, the ink
 * of one line is where the other one was, and an estimate would take it.
 */
function isStacked(anchors: Anchor[], index: number): boolean {
  const { box } = anchors[index]!;
  return anchors.some(({ box: other, text }) => text && Math.abs(other.x - box.x) < 1 && Math.abs(other.height - box.height) < 1
    && Math.abs(other.y - box.y) > 1 && Math.abs(other.y - box.y) <= REACH);
}

/** The offset of each anchor, or nothing for an anchor that the capture does not show clearly. */
export function locate(design: Gray, capture: Gray, anchors: Anchor[], scale: number): (Fit | undefined)[] {
  const search = new Search(design, capture, scale);
  const out: (Fit | undefined)[] = anchors.map(() => undefined);
  const found: { index: number; box: Box; place: Place; rect: Rect }[] = [];
  // In the order of the screen: a change of space moves what comes after it.
  const order = anchors.map((_, i) => i).sort((a, b) => anchors[a]!.box.y - anchors[b]!.box.y || anchors[a]!.box.x - anchors[b]!.box.x);
  for (const index of order) {
    const anchor = anchors[index]!;
    const layer = areaOf(design, anchor, scale);
    const rect = inkOf(design, layer);
    const template = rect && templateOf(design, rect);
    if (!template) continue;
    const gap = (box: Box): number => Math.hypot(box.x + box.width / 2 - anchor.box.x - anchor.box.width / 2,
      box.y + box.height / 2 - anchor.box.y - anchor.box.height / 2);
    // The offsets of the nearest layers already found, then no offset at all.
    const near = [...found].sort((a, b) => gap(a.box) - gap(b.box)).slice(0, 3);
    const predictions = [...new Map([...near.map(n => [n.place.dx, n.place.dy] as [number, number]), [0, 0] as [number, number]]
      .map(p => [p.join(), p])).values()];
    const place = choose(search.places(template, predictions), anchor, predictions, scale);
    if (place) found.push({ index, box: anchor.box, place, rect: template.rect });
    // Only the height of a line says where a text is: its width follows the font.
    else if (anchor.text && anchor.axis === 'y' && !isStacked(anchors, index)) out[index] = estimate(capture, layer, template.rect, predictions[0]!, scale);
  }
  // Two layers that are apart in the design cannot be in one place of the capture: the one that moved more is a guess.
  const moved = (p: Place): number => Math.hypot(p.dx, p.dy);
  const taken: { rect: Rect; design: Rect }[] = [];
  for (const { index, place, rect } of [...found].sort((a, b) => moved(a.place) - moved(b.place))) {
    const at = { ...rect, x: rect.x + place.dx, y: rect.y + place.dy };
    if (taken.some(t => covers(t.rect, at) && !covers(t.design, rect))) continue;
    taken.push({ rect: at, design: rect });
    out[index] = { dx: place.dx / scale, dy: place.dy / scale };
  }
  return out;
}
