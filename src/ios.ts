/** Reads the tree that `debugDescription` gives of an app in XCUITest, as the tree of a page. It is pure. */
import type { Side } from './measure.ts';
import { MAX_TEXT, type Item, type Page, type Rect } from './page.ts';

interface View { kind: string; main: boolean; depth: number; box: Rect; about: string; above: View | undefined; children: View[] }

const HOW = 'Save what `XCUIApplication().debugDescription` gives in a UI test of the screen.';
const MAX_VIEWS = 5000;
const LINE = /^( *)(\w+)( \(Main\))?, (?:0x[\da-f]+, )?\{\{([^,\n]*), ([^}\n]*)\}, \{([^,\n]*), ([^}\n]*)\}\}/gm;
const SCROLLS = new Set(['ScrollView', 'Table', 'CollectionView', 'WebView']);
const FIELDS = new Set(['TextField', 'SecureTextField', 'TextView', 'SearchField']);
/** A drawing is not much wider than high. A button with only a name can show a text or an icon. */
const ICON = 1.5;
/** The places are rounded to a pixel of the screen. */
const ROUNDING = 0.5;

/** True for a text that `printToString` of Compose did not give. */
export const isIos = (text: string): boolean => /^Element subtree:/m.test(text);

const partOf = (about: string, name: string): string =>
  (new RegExp(`, ${name}: '([^]*?)'(?=, \\w[\\w ]*(?:: |,|$)|$)`, 'm').exec(about)?.[1] ?? '').replace(/\s+/g, ' ').trim();
/** What comes after the value of a field. */
const AFTER = /, (?:placeholderValue: |Keyboard Focused|Selected|Disabled).*$/;
const right = (box: Rect): number => box[0] + box[2];
const bottom = (box: Rect): number => box[1] + box[3];
const near = (a: number, b: number): boolean => Math.abs(a - b) <= ROUNDING;

/** True when the view ends where its content does, on each side. */
function hugs({ box, children }: View): boolean {
  const boxes = children.map(child => child.box).filter(one => one[2] && one[3]);
  return boxes.length > 0 && near(box[0], Math.min(...boxes.map(one => one[0]))) && near(box[1], Math.min(...boxes.map(one => one[1])))
    && near(right(box), Math.max(...boxes.map(right))) && near(bottom(box), Math.max(...boxes.map(bottom)));
}

function viewsOf(text: string, path: string): View[] {
  const start = text.search(/^Element subtree:/m), stop = text.search(/^Path to element:/m);
  const tree = text.slice(Math.max(0, start), stop < start ? undefined : stop), found = [...tree.matchAll(LINE)];
  if (start < 0 || !found.length) throw new Error(`${path} is not the tree of an iOS screen.\n${HOW}`);
  if (found.length > MAX_VIEWS) throw new Error(`${path} has more than ${MAX_VIEWS} elements. Give a screen with fewer.`);
  const open: View[] = [];
  return found.map((match, i) => {
    const depth = match[1]!.length, numbers = match.slice(4, 8).map(Number);
    while (open.length && open.at(-1)!.depth >= depth) open.pop();
    const view: View = { kind: match[2]!, main: match[3] !== undefined, depth, above: open.at(-1), children: [],
      // What is not on the screen can have an endless place.
      box: numbers.every(Number.isFinite) ? numbers as Rect : [0, 0, 0, 0],
      about: tree.slice(match.index + match[0].length, found[i + 1]?.index).trimEnd() };
    view.above?.children.push(view);
    open.push(view);
    return view;
  });
}

/** A bar that shows how far a list went. It is over the content, and not a part of it. */
const isBar = ({ kind, about, above }: View): boolean => kind === 'Other' && SCROLLS.has(above?.kind ?? '') && /, value: (?=.*%)[\d\s%]+$/.test(about);
const SIDE = { x: 0, y: 1 } as const;
/** A SwiftUI list has an empty view behind its rows, which starts before the list and ends after it. */
const isBehind = ({ kind, box, children }: View, list: Rect, at: 0 | 1): boolean => kind === 'Other' && !children.length && box[at] + box[at + 2]! > list[at] + list[at + 2]!;
/** True when a list is not at its start: its bar says so, or its content starts before it. The bar can be hidden. */
function moved({ kind, box, children }: View, axis: 'x' | 'y'): boolean {
  const at = SIDE[axis], across = axis === 'x' ? 1 : 0;
  return SCROLLS.has(kind) && children.some(child => isBar(child)
    ? child.box[at + 2]! > child.box[across + 2]! && !/ %?0\s?%?$/.test(child.about)
    : !isBehind(child, box, at) && child.box[2] > 0 && child.box[3] > 0 && child.box[at] < box[at] - ROUNDING);
}

/** The screen, in points. `width` is the one of the node. */
export function parseIos(text: string, path: string, width: number, asked?: string): Page {
  const views = viewsOf(text, path), main = views.find(view => view.main) ?? views.find(view => view.kind === 'Window') ?? views[0]!;
  const found = asked === undefined ? [main] : views.filter(view => partOf(view.about, 'identifier') === asked);
  if (found.length !== 1) {
    throw new Error(`${path} has ${found.length || 'no'} ${found.length ? 'elements' : 'element'} with the identifier ${JSON.stringify(asked)}, and the node needs one.\n`
      + 'In SwiftUI, give it `.accessibilityElement(children: .contain).accessibilityIdentifier("name")`.');
  }
  const named = found[0]!;
  let root = named.box;
  const open = new Set<Side>();
  // SwiftUI leaves the padding of an element out of its box. The view around as wide as the node has its two sides. It
  // can have other things above and below, so the top and the end stay unknown.
  if (asked !== undefined && hugs(named) && Math.abs(named.box[2] - width) > 1) {
    let outer = named.above;
    // The sides of a list that moved are not the ones of its page.
    while (outer && Math.abs(outer.box[2] - width) > 1 && !moved(outer, 'x')) outer = outer.above;
    if (outer && moved(outer, 'x')) outer = undefined;
    if (outer) root = [outer.box[0], root[1], outer.box[2], root[3]];
    for (const side of outer ? ['top', 'bottom'] as const : ['top', 'right', 'bottom', 'left'] as const) open.add(side);
  }
  if (root[1] <= main.box[1]) open.add('top');
  // A list ends where its place does, and not where its content does.
  if (near(bottom(root), bottom(main.box)) || SCROLLS.has(named.kind)) open.add('bottom');
  const items: Item[] = [];
  const visit = (view: View, sideways = false): void => {
    const { kind, box, about, children } = view;
    if (kind === 'Keyboard' || isBar(view)) return;
    if (moved(view, 'y')) throw new Error(`${path}: the screen is not at its start. Scroll it there, and print the tree again.`);
    if (box[3] && bottom(box) > bottom(root) + ROUNDING) open.add('bottom');
    const loose = sideways && { loose: ['x' as const] };
    const label = partOf(about, 'label').slice(0, MAX_TEXT);
    if (box[2] && box[3] && view !== named) {
      if (kind === 'StaticText') {
        if (label) items.push({ kind: 'text', box, ...loose, text: label, inset: true });
      } else if (FIELDS.has(kind)) {
        const typed = (/, value: (.*)/.exec(about)?.[1] ?? '').replace(AFTER, '').trim() || partOf(about, 'placeholderValue');
        if (typed) items.push({ kind: 'text', box, ...loose, text: typed.slice(0, MAX_TEXT), inset: true });
      } else if (kind === 'Image' || kind === 'Icon') items.push({ kind: 'image', box, ...loose });
      else if (kind === 'Button' || kind === 'Link') {
        items.push({ kind: 'box', box, ...loose, inset: true });
        // SwiftUI gives a button as one element, with its text as the name.
        if (!children.length && label) {
          if (Math.max(box[2], box[3]) <= ICON * Math.min(box[2], box[3])) items.push({ kind: 'image', box, ...loose });
          items.push({ kind: 'text', box, ...loose, text: label, inset: true });
        }
      } else if (children.length && !SCROLLS.has(kind) && !hugs(view)) items.push({ kind: 'box', box, ...loose });
    }
    // A list that went to a side says nothing about the left and the right of its items.
    const goes = sideways || moved(view, 'x');
    children.forEach(child => visit(child, goes));
  };
  visit(named);
  return { root, items, native: true, ...(open.size && { open: [...open] }) };
}
