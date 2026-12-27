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
/** Node px that an estimate can be wrong by. */
const ESTIMATE_ERROR = 2;
/** A second place with a score this close to the best one makes the fit ambiguous. */
const RIVAL = 0.05;
/** Largest difference of the mean level between the drawing and its fit. */
const MAX_SHADE = 24;
const COARSE_MIN = 0.35;
const CANDIDATES = 8;
/** A coarse place this far below the best one is not worth a look at full size. */
const COARSE_GAP = 0.3;
const COARSE_PIXELS = 1500;
/**
 * Node px from its place in the design above which a fit needs another layer that agrees with it, unless it has the
 * offset of a neighbor. Only near that offset is not enough: a chain of such steps reaches a similar drawing.
 */
const JUMP = 16;
/** Node px along which a drawing must not fit its own design: otherwise it says nothing about the axis. */
const SLIDES = [2, 4];
/** Part of the length of a side along which its edge must show: rounded corners take the rest. */
const EDGE = 0.6;
/** Scores this close are the same fit. */
const TIE = 1e-6;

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

/** The band of one side of a box, or the whole box. */
export function bandOf({ x, y, width, height }: Box, side?: Side): Box {
  if (side === 'top') height = Math.min(height, BAND);
  if (side === 'left') width = Math.min(width, BAND);
  if (side === 'bottom') [y, height] = [y + height - Math.min(height, BAND), Math.min(height, BAND)];
  if (side === 'right') [x, width] = [x + width - Math.min(width, BAND), Math.min(width, BAND)];
  return { x, y, width, height };
}

/**
 * True when the design draws the side of a box: along most of it, what is there differs from what is just outside
 * in the same direction. Without a visible edge, the band shows what is behind or inside the box, and that does not
 * move with the side.
 */
function hasEdge(design: Gray, box: Box, side: Side, scale: number): boolean {
  const across = side === 'top' || side === 'bottom';
  const outward = side === 'top' || side === 'left' ? -1 : 1;
  const at = Math.round((side === 'top' ? box.y : side === 'left' ? box.x : side === 'bottom' ? box.y + box.height : box.x + box.width) * scale);
  const from = Math.round((across ? box.x : box.y) * scale), to = Math.round((across ? box.x + box.width : box.y + box.height) * scale);
  const [length, depth] = across ? [design.width, design.height] : [design.height, design.width];
  // Nothing is outside a side on the border of the image.
  if (at <= 0 || at >= depth) return false;
  const reach = Math.max(2, Math.round(1.5 * scale));
  const value = (along: number, step: number): number => {
    const inside = Math.min(depth - 1, Math.max(0, step));
    return design.data[across ? inside * design.width + along : along * design.width + inside]!;
  };
  let darker = 0, lighter = 0, total = 0;
  for (let along = Math.max(0, from); along < Math.min(length, to); along++, total++) {
    const outside = value(along, at + outward * reach);
    let change = 0;
    for (let step = at - reach + 1; step < at + reach; step++) {
      const difference = value(along, step) - outside;
      if (Math.abs(difference) > Math.abs(change)) change = difference;
    }
    if (change < -INK) darker++;
    if (change > INK) lighter++;
  }
  return Math.max(darker, lighter) > total * EDGE;
}

/** The part of the design that stands for an anchor, in capture px. */
function areaOf(design: Gray, { box, side }: Anchor, scale: number): Rect {
  const { x, y, width, height } = bandOf(box, side);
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
export function shrink(image: Gray, factor: number): Gray {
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

/** Capture px from a place to the nearest of the offsets. */
const away = (p: { dx: number; dy: number }, offsets: [number, number][]): number =>
  Math.min(...offsets.map(([dx, dy]) => Math.hypot(p.dx - dx, p.dy - dy)));

/** A search of one template around predicted offsets, coarse first. */
class Search {
  private readonly levels = new Map<number, Level>();
  private readonly design: Gray;
  private readonly capture: Gray;
  private readonly scale: number;
  private own?: Integral;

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

  /**
   * True when the drawing also fits the design itself moved along the axis, as a flat side or a plain rule does:
   * any place along it is as good as another.
   */
  slides(template: Template, axis: 'x' | 'y'): boolean {
    this.own ??= integral(this.design);
    const { rect } = template;
    return SLIDES.flatMap(d => [d, -d]).some(d => {
      const x = rect.x + (axis === 'x' ? Math.round(d * this.scale) : 0), y = rect.y + (axis === 'y' ? Math.round(d * this.scale) : 0);
      return x >= 0 && y >= 0 && x + rect.width <= this.design.width && y + rect.height <= this.design.height
        && correlate(this.own!, template, x, y) >= MIN_SCORE;
    });
  }

  /**
   * True when one drawing also shows in the design where the other one is, as in two rows alike: a wrong place of
   * one of them is then as likely for the other.
   */
  alike(a: Template, b: Template): boolean {
    this.own ??= integral(this.design);
    const slack = Math.round(2 * this.scale);
    return [[a, b], [b, a]].some(([drawing, other]) => {
      for (let y = other!.rect.y - slack; y <= other!.rect.y + slack; y++) {
        for (let x = other!.rect.x - slack; x <= other!.rect.x + slack; x++) {
          if (x >= 0 && y >= 0 && x + drawing!.rect.width <= this.design.width && y + drawing!.rect.height <= this.design.height
            && correlate(this.own!, drawing!, x, y) >= MIN_SCORE) return true;
        }
      }
      return false;
    });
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
    for (const place of good.sort((a, b) => b.score - a.score || away(a, predictions) - away(b, predictions))) {
      if (peaks.length >= CANDIDATES || (peaks.length && place.score < peaks[0]!.score - COARSE_GAP)) break;
      if (!peaks.some(p => Math.abs(p.dx - place.dx) <= 2 * factor && Math.abs(p.dy - place.dy) <= 2 * factor)) peaks.push(place);
    }
    return peaks.map(peak => this.refine(template, peak, factor, predictions)).sort((a, b) => b.score - a.score);
  }

  /** The best place at full size near a coarse one. */
  private refine(template: Template, peak: Place, factor: number, predictions: [number, number][]): Place {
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
          const tie = score > best.score - TIE && away({ dx, dy }, predictions) < away(best, predictions);
          if (score > best.score + TIE || tie) best = { dx, dy, score };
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
  const [near, next] = rivals.map(place => ({ place, away: away(place, predictions) })).sort((a, b) => a.away - b.away);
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
  // The center is off by half the difference of the heights, such as with a line less: that must fit the tolerance.
  const most = Math.min(ink.height * TEXT_HEIGHT, 2 * ESTIMATE_ERROR * scale);
  if (!whole || Math.abs(seen.height - ink.height) > most) return undefined;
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

/** A layer that fits a place of the capture. */
interface Found {
  index: number;
  box: Box;
  side?: Side;
  place: Place;
  template: Template;
  /** False while the place is far from every other one and no layer agrees with it: it can be a similar drawing. */
  sure: boolean;
}

const sameBox = (a: Box, b: Box): boolean => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/** Node px between two boxes, 0 when they touch. */
const between = (a: Box, b: Box): number => Math.hypot(Math.max(0, a.x - b.x - b.width, b.x - a.x - a.width),
  Math.max(0, a.y - b.y - b.height, b.y - a.y - a.height));

const OPPOSITE = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' } as const;

/**
 * Marks as sure a new place and every unsure one that agrees with it, having moved by the same offset: the other
 * side of the same box, or a layer near it with another drawing.
 */
function confirm(found: Found[], one: Found, search: Search, scale: number): void {
  for (const other of found) {
    if (other === one || covers(other.template.rect, one.template.rect) || between(other.box, one.box) > 2 * REACH) continue;
    if (Math.hypot(other.place.dx - one.place.dx, other.place.dy - one.place.dy) > scale + 1) continue;
    const opposite = one.side && other.side === OPPOSITE[one.side] && sameBox(one.box, other.box);
    if (opposite || !search.alike(one.template, other.template)) one.sure = other.sure = true;
  }
}

/** The offset of each anchor, or nothing for an anchor that the capture does not show clearly. */
export function locate(design: Gray, capture: Gray, anchors: Anchor[], scale: number): (Fit | undefined)[] {
  const search = new Search(design, capture, scale);
  const out: (Fit | undefined)[] = anchors.map(() => undefined);
  const found: Found[] = [];
  // In the order of the screen: a change of space moves what comes after it.
  const order = anchors.map((_, i) => i).sort((a, b) => anchors[a]!.box.y - anchors[b]!.box.y || anchors[a]!.box.x - anchors[b]!.box.x);
  for (const index of order) {
    const anchor = anchors[index]!;
    if (anchor.side && !hasEdge(design, anchor.box, anchor.side, scale)) continue;
    const layer = areaOf(design, anchor, scale);
    const rect = inkOf(design, layer);
    const template = rect && templateOf(design, rect);
    if (!template || search.slides(template, anchor.axis)) continue;
    const gap = (box: Box): number => Math.hypot(box.x + box.width / 2 - anchor.box.x - anchor.box.width / 2,
      box.y + box.height / 2 - anchor.box.y - anchor.box.height / 2);
    // The offsets of the nearest layers already found, then no offset at all.
    const offsets = (layers: Found[]): [number, number][] => [...new Map(
      [...[...layers].sort((a, b) => gap(a.box) - gap(b.box)).slice(0, 3).map(n => [n.place.dx, n.place.dy] as [number, number]), [0, 0] as [number, number]]
        .map(p => [p.join(), p])).values()];
    // An unsure place is searched around, but it does not choose between places that fit alike.
    const sure = offsets(found.filter(f => f.sure));
    const place = choose(search.places(template, offsets(found)), anchor, sure, scale);
    if (place) {
      const one: Found = {
        index, box: anchor.box, ...(anchor.side && { side: anchor.side }), place, template, sure: away(place, [[0, 0]]) <= JUMP * scale || away(place, sure) <= scale + 1,
      };
      found.push(one);
      confirm(found, one, search, scale);
    }
    // Only the height of a line says where a text is: its width follows the font.
    else if (anchor.text && anchor.axis === 'y' && !isStacked(anchors, index)) out[index] = estimate(capture, layer, template.rect, sure[0]!, scale);
  }
  // Two layers that are apart in the design cannot be in one place of the capture: the worse fit is a guess, and
  // between equal fits, the one that moved more.
  const moved = (p: Place): number => Math.hypot(p.dx, p.dy);
  const better = (a: Place, b: Place): number => Math.abs(a.score - b.score) > RIVAL / 2 ? b.score - a.score : moved(a) - moved(b);
  const taken: { rect: Rect; design: Rect }[] = [];
  for (const { index, place, template: { rect }, sure } of [...found].sort((a, b) => better(a.place, b.place))) {
    const at = { ...rect, x: rect.x + place.dx, y: rect.y + place.dy };
    if (taken.some(t => covers(t.rect, at) && !covers(t.design, rect))) continue;
    taken.push({ rect: at, design: rect });
    // Another renderer lowers the score of a text, and then its place is not exact.
    const rough = anchors[index]!.text && place.score < MIN_SCORE;
    if (sure) out[index] = { dx: place.dx / scale, dy: place.dy / scale, ...(rough && { estimate: true }) };
  }
  return out;
}
