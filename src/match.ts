/**
 * Which layer of one tree is which layer of another. Pure. The input is neutral: a layer of a design or of a built
 * screen. The method follows GUIPilot: first the layers with the same content, then an alignment of the two sequences
 * by type, position, area and shape (see ACKNOWLEDGMENTS.md).
 */
import type { Box } from './node.ts';

export interface Layer {
  id: string;
  type: string;
  /** The content of a text. */
  text?: string;
  /** The identity of the component: equal for all its variants. */
  component?: string;
  /** Which images it shows: part of what the layer is. */
  image?: string;
  /** How it is painted and set: it only chooses between layers with the same content. */
  look?: string;
  box: Box;
  /** In reading order. */
  children: Layer[];
}

export interface Matching<L extends Layer> {
  /** In the order of the first list. */
  pairs: [L, L][];
  removed: L[];
  added: L[];
  /** The layers of the second list that changed their place among their siblings. */
  moved: L[];
}

/** A layer of one class is never a layer of another class. */
const classOf = ({ type }: Layer): string => type === 'TEXT' ? 'text'
  : ['FRAME', 'GROUP', 'INSTANCE', 'COMPONENT', 'SECTION', 'COMPONENT_SET'].includes(type) ? 'box' : 'shape';

const contents = new WeakMap<Layer, string[]>();

/** The texts and the components inside a layer, and its own text. Made once: every pair asks for it. */
function contentOf(layer: Layer): string[] {
  let found = contents.get(layer);
  if (!found) {
    found = [
      ...(layer.text === undefined ? [] : [`text ${layer.text}`]),
      ...(layer.image === undefined ? [] : [`image ${layer.image}`]),
      ...layer.children.flatMap(child => [...(child.component === undefined ? [] : [`component ${child.component}`]), ...contentOf(child)]),
    ];
    contents.set(layer, found);
  }
  return found;
}

/** The types and sizes inside a drawing, which has no text and no component to tell it apart. */
const drawingOf = (layer: Layer): unknown[] =>
  layer.children.map(c => [c.type, Math.round(c.box.width), Math.round(c.box.height), drawingOf(c)]);

/** Layers with the same key are the same content. A layer with nothing that tells it apart has no key. */
function keyOf(layer: Layer): string | undefined {
  const content = contentOf(layer);
  if (content.length || layer.component !== undefined) return JSON.stringify([classOf(layer), layer.component, [...content].sort()]);
  if (layer.children.length) return JSON.stringify([classOf(layer), drawingOf(layer)]);
  // A shape or an empty box is its type and size.
  return JSON.stringify([layer.type, Math.round(layer.box.width), Math.round(layer.box.height)]);
}

const ratio = (a: number, b: number): number => a === b ? 1 : Math.min(a, b) / Math.max(a, b) || 0;

/** How far the two layers are from the same place in their parents, from 0 to 1. The nearer edge counts. */
function distance(a: Box, parentA: Box, b: Box, parentB: Box): number {
  const axis = (at: 'x' | 'y', length: 'width' | 'height'): number => {
    const size = Math.max(parentA[length], parentB[length]) || 1;
    const start = (a[at] - parentA[at]) - (b[at] - parentB[at]);
    const end = (parentA[at] + parentA[length] - a[at] - a[length]) - (parentB[at] + parentB[length] - b[at] - b[length]);
    return Math.min(1, Math.min(Math.abs(start), Math.abs(end)) / size);
  };
  return Math.min(1, Math.hypot(axis('x', 'width'), axis('y', 'height')));
}

/** The lowest score of two layers that are one. */
const LEAST = 1.6;

/** How likely two layers are one, when their content does not say it. Zero: they are not. */
function score(a: Layer, parentA: Box, b: Layer, parentB: Box): number {
  if (classOf(a) !== classOf(b)) return 0;
  const near = 1 - distance(a.box, parentA, b.box, parentB);
  const area = ratio(a.box.width * a.box.height, b.box.width * b.box.height);
  const shape = ratio(a.box.width / (a.box.height || 1), b.box.width / (b.box.height || 1));
  const same = a.component !== undefined && a.component === b.component;
  // Another component is the same layer only in the same place with about the same box.
  if (!same && a.component !== undefined && b.component !== undefined && (near < 0.9 || area < 0.6 || shape < 0.6)) return 0;
  const one = new Set(contentOf(a)), two = contentOf(b);
  const shared = two.filter(word => one.has(word)).length;
  const content = shared / (one.size + two.length - shared || 1);
  const total = near + area / 2 + shape / 2 + (a.type === b.type ? 0.5 : 0) + (same ? 2 : 0) + content;
  return total >= LEAST ? total : 0;
}

/**
 * The pairs with the largest total score that keep the order of both lists. `best` is the score that no pair passes:
 * such pairs at both ends are taken at once, which leaves little of a long list with few changes to align.
 */
function align<L extends Layer>(a: L[], b: L[], scoreOf: (x: L, y: L) => number, most = Infinity): [L, L][] {
  const short = Math.min(a.length, b.length);
  let start = 0, end = 0;
  while (start < short && scoreOf(a[start]!, b[start]!) >= most) start++;
  while (end < short - start && scoreOf(a.at(-1 - end)!, b.at(-1 - end)!) >= most) end++;
  const ends = (from: number, length: number): [L, L][] => Array.from({ length }, (_, i) => [a[from + i]!, b[from + i]!]);
  const tail = Array.from({ length: end }, (_, i): [L, L] => [a[a.length - end + i]!, b[b.length - end + i]!]);
  return [...ends(0, start), ...between(a.slice(start, a.length - end), b.slice(start, b.length - end), scoreOf), ...tail];
}

function between<L extends Layer>(a: L[], b: L[], scoreOf: (x: L, y: L) => number): [L, L][] {
  const scores = a.map(x => b.map(y => scoreOf(x, y)));
  const best = Array.from({ length: a.length + 1 }, () => Array.from({ length: b.length + 1 }, () => 0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const paired = scores[i]![j]! ? scores[i]![j]! + best[i + 1]![j + 1]! : 0;
      best[i]![j] = Math.max(paired, best[i + 1]![j]!, best[i]![j + 1]!);
    }
  }
  const pairs: [L, L][] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (scores[i]![j]! && best[i]![j] === scores[i]![j]! + best[i + 1]![j + 1]!) pairs.push([a[i++]!, b[j++]!]);
    else if (best[i]![j] === best[i + 1]![j]!) i++;
    else j++;
  }
  return pairs;
}

/** The indexes of one longest increasing run of the numbers: what did not move. */
function inOrder(numbers: number[]): Set<number> {
  const length = numbers.map(() => 1), previous = numbers.map(() => -1);
  numbers.forEach((n, i) => {
    for (let j = 0; j < i; j++) {
      if (numbers[j]! < n && length[j]! >= length[i]!) { length[i] = length[j]! + 1; previous[i] = j; }
    }
  });
  const kept = new Set<number>();
  for (let at = length.indexOf(Math.max(0, ...length)); at >= 0; at = previous[at]!) kept.add(at);
  return kept;
}

/** Far above any other score: the most layers with equal content win, and then their look and place. */
const EQUAL = 1000;

/** Matches the children of two layers. `parentA` and `parentB` are their boxes. */
export function match<L extends Layer>(a: L[], parentA: Box, b: L[], parentB: Box): Matching<L> {
  const found = new Map<L, L>();
  const taken = new Set<L>();
  const keys = new Map([...a, ...b].map(layer => [layer, keyOf(layer)] as const));
  // With `painted`, the two have to look alike too: then equal items that changed their places are told apart.
  const equal = (x: L, y: L, painted: boolean): number =>
    keys.get(x) === undefined || keys.get(x) !== keys.get(y) || (painted && x.look !== y.look) ? 0
      : EQUAL + 1 - distance(x.box, parentA, y.box, parentB);
  const take = (pairs: [L, L][]): void => {
    for (const [x, y] of pairs) {
      found.set(x, y);
      taken.add(y);
    }
  };
  const left = (): [L[], L[]] => [a.filter(l => !found.has(l)), b.filter(l => !taken.has(l))];
  // Equal content in the order of both lists, and then what changed its place. First with the same look, then without.
  for (const painted of [true, false]) {
    // Equal content in the same place.
    take(align(...left(), (x, y) => equal(x, y, painted), EQUAL + 1));
    const [one, two] = left();
    for (const x of one) {
      let best: L | undefined;
      for (const y of two) if (!taken.has(y) && equal(x, y, painted) > (best ? equal(x, best, painted) : 0)) best = y;
      if (best) take([[x, best]]);
    }
  }
  take(align(...left(), (x, y) => score(x, parentA, y, parentB)));
  const pairs = a.flatMap((layer): [L, L][] => found.has(layer) ? [[layer, found.get(layer)!]] : []);
  const kept = inOrder(pairs.map(([, y]) => b.indexOf(y)));
  const [removed, added] = left();
  return { pairs, removed, added, moved: pairs.flatMap(([, y], i) => kept.has(i) ? [] : [y]) };
}
