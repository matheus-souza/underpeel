/**
 * Reads the tree that the test kit of Compose prints with `printToString`, as the tree of a page. It is pure.
 * Its boxes do not have the touch target, which the tree of `uiautomator` gives in their place.
 */
import { MAX_TEXT, type Item, type Page, type Rect } from './page.ts';

interface Node { depth: number; box: Rect; tag?: string | undefined; about: string }

const HOW = 'Save what `onRoot(useUnmergedTree = true).printToString(Int.MAX_VALUE)` gives in a test of the screen.';
const MAX_NODES = 5000;
const NODE = /^([ |-]*)Node #\d+ at \(l=([^,\n]*), t=([^,\n]*), r=([^,\n]*), b=([^)\n]*)\)px(?:, Tag: '(.*)')?\r?$/gm;
/** A large or a very small number comes as `1.2E-4`. */
const NUMBER = /^-?\d+(\.\d+)?(E-?\d+)?$/;
/** A value can have more than one line. */
const valueOf = (about: string, name: string): string | undefined =>
  new RegExp(`^[ |]*${name} = '([^]*?)'\\r?$`, 'm').exec(about)?.[1]?.replace(/\n[ |]*/g, ' ');
const listOf = (about: string, name: string): string => valueOf(about, name)?.replace(/^\[|\]$/g, '').trim() ?? '';
/** Where a list is, and how far it goes. */
const scrolled = (about: string, axis: 'Vertical' | 'Horizontal', what: 'value' | 'maxValue'): boolean =>
  Number(new RegExp(`\\b${what}=([^,)]*)`).exec(valueOf(about, `${axis}ScrollAxisRange`) ?? '')?.[1] ?? 0) !== 0;
const bottom = (box: Rect): number => box[1] + box[3];

function nodesOf(text: string, path: string): Node[] {
  const found = [...text.matchAll(NODE)];
  if (!found.length || found.some(match => match.slice(2, 6).some(value => !NUMBER.test(value)))) throw new Error(`${path} is not the tree of a Compose screen.\n${HOW}`);
  if (/^Printing with useUnmergedTree = 'false'/m.test(text)) throw new Error(`${path} has the texts of each button as one with it.\n${HOW}`);
  if (found.length > MAX_NODES) throw new Error(`${path} has more than ${MAX_NODES} nodes. Give a screen with fewer.`);
  return found.map((match, i) => {
    const [left, top, right, end] = match.slice(2, 6).map(Number) as [number, number, number, number];
    return { depth: match[1]!.length, box: [left, top, Math.max(0, right - left), Math.max(0, end - top)], tag: match[6],
      about: text.slice(match.index + match[0].length + 1, found[i + 1]?.index) };
  });
}

/** The screen in dp. `density` is the number of `adb shell wm density`. */
export function parseCompose(text: string, path: string, density: number, asked?: string): Page {
  const nodes = nodesOf(text, path), scale = 160 / density;
  const roots = asked === undefined ? [0] : nodes.flatMap((node, i) => node.tag === asked ? [i] : []);
  const [at] = roots;
  if (at === undefined || roots.length > 1) {
    throw new Error(`${path} has ${roots.length || 'no'} ${roots.length ? 'nodes' : 'node'} with the tag ${JSON.stringify(asked)}, and the node needs one.\n`
      + 'Give it `Modifier.testTag("name")`.');
  }
  const root = nodes[at]!, end = nodes.findIndex((node, i) => i > at && node.depth <= root.depth);
  const inside = nodes.slice(at + 1, end < 0 ? undefined : end);
  if ([root, ...inside].some(({ about }) => scrolled(about, 'Vertical', 'value'))) throw new Error(`${path}: the screen is not at its start. Scroll it there, and print the tree again.`);
  const dp = (box: Rect): Rect => box.map(value => value * scale) as Rect;
  /** The depth of the list that is not at its start on its side, while its nodes pass. */
  let sideways = scrolled(root.about, 'Horizontal', 'value') ? root.depth : Infinity;
  const items = inside.flatMap(({ box, about, depth, tag }, i): Item[] => {
    if (depth <= sideways) sideways = scrolled(about, 'Horizontal', 'value') ? depth : Infinity;
    const loose = depth > sideways && { loose: ['x' as const] };
    if (!box[2] || !box[3]) return [];
    const words = listOf(about, 'Text').replace(/\s+/g, ' ').slice(0, MAX_TEXT), typed = valueOf(about, 'EditableText')?.trim().slice(0, MAX_TEXT);
    if (words) return [{ kind: 'text', box: dp(box), text: words, ...loose, inset: true }];
    // The text of a field can have a label and icons around it, in the same box.
    if (typed) return [{ kind: 'text', box: dp(box), text: typed, loose: ['x', 'y'] }];
    const next = inside.slice(i + 1), last = next.findIndex(one => one.depth <= depth);
    const children = last < 0 ? next : next.slice(0, last);
    if (!children.length) return listOf(about, 'ContentDescription') ? [{ kind: 'image', box: dp(box), ...loose }] : [];
    // A list has no paint of its own, and a group as large as what it has inside says nothing about a padding.
    if (/ScrollAxisRange = /.test(about) || children.some(child => child.box.every((value, n) => value === box[n]))) return [];
    // A tag can come before a padding, which is then around the painted part and not inside it.
    if (tag !== undefined && !/^[ |]*MergeDescendants = 'true'/m.test(about)) return [];
    return [{ kind: 'box', box: dp(box), ...loose }];
  });
  // A lazy list, and what goes to the end of the screen, can end after their content. The window of a dialog can be as high as what it has.
  const filled = (valueOf(root.about, 'VerticalScrollAxisRange') !== undefined && /^[ |]*Actions = \[.*\bScrollToIndex\b/m.test(root.about))
    || (bottom(root.box) >= bottom(nodes[0]!.box) && !nodes.slice(0, at).some(({ about }) => /^[ |]*\[IsDialog\]/m.test(about)));
  // What goes on below the screen says that its end is not the one of the content.
  const open = [...(root.box[1] <= 0 ? ['top' as const] : []), ...(asked === undefined || filled || [root, ...inside].some(({ box, about }) => bottom(box) > bottom(root.box) || scrolled(about, 'Vertical', 'maxValue')) ? ['bottom' as const] : [])];
  return { root: dp(root.box), items, native: true, ...(open.length && { open }) };
}
