/**
 * Finds the layers of a design among the elements of a page. The two trees have other names and other levels, so only
 * what a person sees counts: texts, images and painted boxes, in the order of the page. It is pure.
 *
 * As in GUIPilot, the order aligns the two lists, and the text, the place and the size decide between neighbors.
 */
import { isHidden, isPainted } from './measure.ts';
import type { Box, DesignNode } from './node.ts';
import { MAX_TEXT, type Item, type Page, type Rect } from './page.ts';

export interface Leaf { kind: Item['kind']; node: DesignNode; box: Rect; /** The node and, in a drawing, all inside it. */ ids: string[] }
export interface Fit {
  /** The elements of the layer: the code can cut one text in pieces. */
  items: number[];
  /** True when the text is as wide in the two, so both its sides say where it is. */
  whole: boolean;
  /** True when the text is as high in the two. */
  high: boolean;
  /** False when another element fits the layer almost as well: with an item more or less in a list, it can be the next one. */
  sure: boolean;
}

const SHAPES = new Set(['VECTOR', 'ELLIPSE', 'RECTANGLE', 'LINE', 'STAR', 'REGULAR_POLYGON', 'BOOLEAN_OPERATION']);
const rectOf = ({ x, y, width, height }: Box): Rect => [x, y, width, height];
const isOut = (node: DesignNode): boolean => isHidden(node) || !node.absoluteBoundingBox;

/** An icon: only shapes, and no layout that puts two things side by side. */
function isDrawing(node: DesignNode): boolean {
  if (isOut(node) || SHAPES.has(node.type)) return true;
  const inside = node.children ?? [];
  const arranges = !!node.layoutMode && node.layoutMode !== 'NONE' && inside.filter(child => !isOut(child)).length > 1;
  return node.type !== 'TEXT' && inside.length > 0 && !isPainted(node) && !arranges && inside.every(isDrawing);
}

export const idsOf = (node: DesignNode): string[] => [node.id, ...(node.children ?? []).flatMap(idsOf)];

/** What a person sees of the design, in the order of the layers. */
export function leavesOf(root: DesignNode): Leaf[] {
  const out: Leaf[] = [];
  const visit = (node: DesignNode): void => {
    if (isOut(node)) return;
    const box = rectOf(node.absoluteBoundingBox!);
    if (node.type === 'TEXT') out.push({ kind: 'text', node, box, ids: [node.id] });
    // A painted layer with nothing inside is a shape too, such as a photo or a divider.
    else if (isDrawing(node) || (isPainted(node) && !node.children?.some(child => !isOut(child)))) out.push({ kind: 'image', node, box, ids: idsOf(node) });
    else {
      if (isPainted(node)) out.push({ kind: 'box', node, box, ids: [node.id] });
      node.children?.forEach(visit);
    }
  };
  visit(root);
  return out;
}

const right = (b: Rect): number => b[0] + b[2];
const bottom = (b: Rect): number => b[1] + b[3];

/** The smallest box with all of them inside. */
export function around(boxes: Rect[]): Rect {
  const x = Math.min(...boxes.map(b => b[0])), y = Math.min(...boxes.map(b => b[1]));
  return [x, y, Math.max(...boxes.map(right)) - x, Math.max(...boxes.map(bottom)) - y];
}

const holds = (a: Rect, b: Rect, slack: number): boolean =>
  b[0] >= a[0] - slack && b[1] >= a[1] - slack && right(b) <= right(a) + slack && bottom(b) <= bottom(a) + slack;

/** The height of the smallest box around each one, or a large one. The width follows the text, so it says less. */
function holders(of: Rect[], boxes: Rect[]): number[] {
  const area = (b: Rect): number => b[2] * b[3];
  const sorted = boxes.toSorted((a, b) => area(a) - area(b));
  return of.map(one => Math.min(sorted.find(box => area(box) > area(one) && holds(box, one, 1))?.[3] ?? FAR, FAR));
}

const FAR = 1e4;
/** The most pieces of one text, side by side, such as a price with its currency. */
const PIECES = 5;
/** The part of the height that two pieces of one line share. */
const SAME_LINE = 0.3;
/** Below this, a pair says nothing. An equal text says more than any place. */
const MIN_SCORE = 0.5, EQUAL_TEXT = 10;
/** The least that the chosen way is better than any other, for its pair to be sure. */
const MARGIN = 0.5;
/** Above this many pairs to try, the lists are too long to align. */
const MAX_PAIRS = 4e6;
/** A text as wide in the two says where its two sides are. With another font, a wider limit gives false lines. */
const SAME_WIDTH = 0.5;
/** The same for its height, which only the number of its lines changes. */
const SAME_HEIGHT = 2;
/** Px that a text can reach out of its box. */
const SLACK = 1.5;
/** The most dp that one space of a painted box of an app can be off. With more, it is another group. */
const MOST_OFF = 32;

/** Case, spaces and marks between pieces do not tell two texts apart. */
const plain = (text: string): string => text.toLowerCase().replace(/\s+/g, '');

interface Option { last: number; text: string; box: Rect; /** True when the screen can have more text than this. */ cut: boolean }

/** The text that starts at an element: alone, or with the next ones on its line. */
function options(items: Item[], start: number): Option[] {
  const { box, text } = items[start]!;
  const isCut = (value = ''): boolean => value.length >= MAX_TEXT;
  const out: Option[] = [{ last: start, text: plain(text ?? ''), box, cut: isCut(text) }];
  for (let i = start + 1; i < Math.min(items.length, start + PIECES) && items[start]!.kind === 'text' && items[i]!.kind === 'text'; i++) {
    const before = out.at(-1)!, next = items[i]!.box;
    const shared = Math.min(bottom(before.box), bottom(next)) - Math.max(before.box[1], next[1]);
    if (shared < SAME_LINE * Math.min(before.box[3], next[3])) break;
    out.push({ last: i, text: before.text + plain(items[i]!.text!), box: around([before.box, next]), cut: isCut(items[i]!.text) });
  }
  return out;
}

/** Finds the element of each layer. A layer without a good one is left out. */
export function pairPage(root: DesignNode, leaves: Leaf[], { root: page, items, native }: Page): Map<Leaf, Fit> {
  const wanted = leaves.filter(leaf => leaf.kind !== 'box');
  const index = items.flatMap((item, i) => item.kind === 'box' ? [] : [i]), seen = index.map(i => items[i]!);
  const rows = wanted.length, columns = seen.length;
  if (rows * columns > MAX_PAIRS) throw new Error(`the node has ${rows} texts and images and the page has ${columns}: too many to compare.\nGive a smaller node, and ${native ? 'its view with --root' : "the CSS selector of its element: `underpeel review --page-script '<selector>'`"}.`);
  const origin = root.absoluteBoundingBox!.x, scale = page[2] / root.absoluteBoundingBox!.width || 1;
  const boxes = leaves.filter(leaf => leaf.kind === 'box');
  const height = holders(wanted.map(leaf => leaf.box), boxes.map(leaf => leaf.box));
  const heightSeen = holders(seen.map(item => item.box), items.filter(item => item.kind === 'box').map(item => item.box));
  const texts = wanted.map(leaf => plain(leaf.node.characters ?? ''));
  const choices = seen.map((_, j) => options(seen, j));

  const score = (i: number, j: number, { text, box, cut }: Option): number => {
    const { kind, box: own, node } = wanted[i]!;
    if (kind !== seen[j]!.kind) return 0;
    // Another text has another width, so its left side, its center or its right side stays in place.
    const left = (own[0] - origin) * scale - (box[0] - page[0]), wider = own[2] * scale - box[2];
    const apart = Math.min(Math.abs(left), Math.abs(left + wider / 2), Math.abs(left + wider)) / (page[2] || 1);
    if (kind === 'text' && (cut ? texts[i]!.startsWith(text) : texts[i] === text)) return EQUAL_TEXT - apart;
    // The box around tells the text of a button from an item of a list.
    const other = 2 * (1 - Math.min(height[i]!, heightSeen[j]!) / Math.max(height[i]!, heightSeen[j]!));
    if (kind === 'image') {
      // An icon can sit in a wider element, so what it draws also tells its size.
      const { ink = box } = seen[j]!;
      const size = [2, 3].reduce((sum, side) => sum + 2 * Math.min(...[box, ink].map(b => Math.abs(own[side]! * scale - b[side]!))) / Math.max(own[side]!, 24), 0);
      return 3 - size - 6 * apart - other;
    }
    const line = (h: number): number => Math.min(h, 60);
    return 3 - 12 * apart - Math.abs(line(node.style?.lineHeightPx ?? own[3]) * scale - line(box[3])) / 12 - other;
  };

  // The best way to align the rest of the two lists, from each pair of positions.
  const best = Array.from({ length: rows + 1 }, () => new Float64Array(columns + 1));
  const chosen = Array.from({ length: rows }, () => new Int8Array(columns));
  const SKIP_LAYER = -1, SKIP_ITEM = -2;
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = columns - 1; j >= 0; j--) {
      let value = best[i + 1]![j]!, choice = SKIP_LAYER;
      if (best[i]![j + 1]! > value) [value, choice] = [best[i]![j + 1]!, SKIP_ITEM];
      choices[j]!.forEach((option, n) => {
        const own = score(i, j, option), sum = own + best[i + 1]![option.last + 1]!;
        if (own > MIN_SCORE && sum >= value) [value, choice] = [sum, n];
      });
      best[i]![j] = value;
      chosen[i]![j] = choice;
    }
  }
  // The same from the start, to know the best way that goes through any pair.
  const before = Array.from({ length: rows + 1 }, () => new Float64Array(columns + 1));
  const raise = (i: number, j: number, value: number): void => { if (value > before[i]![j]!) before[i]![j] = value; };
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j <= columns; j++) {
      const value = before[i]![j]!;
      raise(i + 1, j, value);
      if (j === columns) continue;
      raise(i, j + 1, value);
      for (const option of choices[j]!) {
        const own = score(i, j, option);
        if (own > MIN_SCORE) raise(i + 1, option.last + 1, value + own);
      }
    }
  }
  /** The best way to align the lists with another element for the layer, or with none. */
  const rival = (i: number, at: number, choice: number): number => {
    let value = 0;
    for (let j = 0; j <= columns; j++) {
      value = Math.max(value, before[i]![j]! + best[i + 1]![j]!);
      choices[j]?.forEach((option, n) => {
        if (j === at && n === choice) return;
        const own = score(i, j, option);
        if (own > MIN_SCORE) value = Math.max(value, before[i]![j]! + own + best[i + 1]![option.last + 1]!);
      });
    }
    return value;
  };
  const out = new Map<Leaf, Fit>(), places = new Map<Leaf, Rect>();

  for (let i = 0, j = 0; i < rows && j < columns;) {
    const choice = chosen[i]![j]!;
    if (choice === SKIP_ITEM) j++;
    else if (choice === SKIP_LAYER) i++;
    else {
      const { last, box } = choices[j]![choice]!, leaf = wanted[i]!;
      out.set(leaf, { items: index.slice(j, last + 1), sure: rival(i, j, choice) < best[0]![0]! - MARGIN,
        whole: Math.abs(leaf.box[2] - box[2]) <= SAME_WIDTH, high: Math.abs(leaf.box[3] - box[3]) <= SAME_HEIGHT });
      i++;
      places.set(leaf, box);
      j = last + 1;
    }
  }

  // A painted box is the one with the same things inside, and nothing else that was found.
  const found = [...places], used = new Set<number>();
  const area = (b: Rect): number => b[2] * b[3];
  // The node itself is the page. A box of the page with all of it inside can be another one.
  for (const leaf of boxes.filter(one => one.node.id !== root.id).toSorted((a, b) => area(b.box) - area(a.box))) {
    const under = new Set(idsOf(leaf.node));
    const inside = found.filter(([one]) => under.has(one.node.id));
    if (!inside.length) continue;
    const content = around(inside.map(([, box]) => box));
    const outside = found.filter(([one]) => !under.has(one.node.id)).map(([, box]) => box);
    const own = around(inside.map(([one]) => one.box));
    /**
     * The tree of an app has groups that paint nothing, and can miss the one that does. So two of the spaces inside
     * must be the ones of the design, or the group is the view of the text itself.
     */
    const fits = (box: Rect): boolean => {
      if (!native || inside.some(([, one]) => one.every((value, i) => value === box[i]))) return true;
      const off = [content[0] - box[0] - (own[0] - leaf.box[0]), content[1] - box[1] - (own[1] - leaf.box[1]),
        bottom(box) - bottom(content) - (bottom(leaf.box) - bottom(own))].map(Math.abs);
      return off.filter(value => value <= SLACK).length > 1 && Math.max(...off) <= MOST_OFF;
    };
    const near = items.flatMap((item, i) => item.kind === 'box' && !used.has(i) && fits(item.box)
      && holds(item.box, content, SLACK) && !outside.some(box => holds(item.box, box, 0)) ? [i] : []);
    const off = (i: number): number => Math.abs(area(items[i]!.box) - area(leaf.box));
    const [first] = near.toSorted((a, b) => off(a) - off(b));
    if (first === undefined) continue;
    used.add(first);
    out.set(leaf, { items: [first], whole: true, high: true, sure: inside.some(([one]) => out.get(one)!.sure) });
  }
  return out;
}
