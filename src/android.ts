/** Reads the tree that `uiautomator dump` gives of an Android screen, as the tree of a page. It is pure. */
import { MAX_TEXT, type Item, type Page, type Rect } from './page.ts';

interface View { about: Record<string, string>; box: Rect; children: View[] }

const HOW = 'Save the tree of the screen: `adb exec-out uiautomator dump /dev/tty > screen.xml`.';
const MAX_VIEWS = 5000;
const MAX_DEPTH = 500;
const TAG = /<(\/?)node\b((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>/g;
const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const plain = (value: string): string => value.replace(/&(?:#(x?)([\da-f]{1,6})|(\w+));/gi, (all, hex: string, code: string | undefined, name: string) => {
  const point = code ? parseInt(code, hex ? 16 : 10) : -1;
  return code ? (point <= 0x10ffff ? String.fromCodePoint(point) : '') : ENTITY[name] ?? all;
});

function boxOf(bounds = ''): Rect | undefined {
  const found = /^\[(-?\d{1,6}),(-?\d{1,6})\]\[(-?\d{1,6}),(-?\d{1,6})\]$/.exec(bounds);
  if (!found) return undefined;
  const [left, top, right, bottom] = found.slice(1).map(Number) as [number, number, number, number];
  return [left, top, Math.max(0, right - left), Math.max(0, bottom - top)];
}

function treeOf(xml: string, path: string): View {
  const top: View = { about: {}, box: [0, 0, 0, 0], children: [] }, open = [top];
  let count = 0;
  for (const [, closes, text = '', alone] of xml.matchAll(TAG)) {
    if (closes) {
      if (open.length > 1) open.pop();
      continue;
    }
    if (++count > MAX_VIEWS) throw new Error(`${path} has more than ${MAX_VIEWS} views. Give a screen with fewer.`);
    const about = Object.fromEntries([...text.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, key, value]) => [key, plain(value!)]));
    const view: View = { about, box: boxOf(about.bounds) ?? [0, 0, 0, 0], children: [] };
    open.at(-1)!.children.push(view);
    if (!alone) open.push(view);
    if (open.length > MAX_DEPTH) throw new Error(`${path} has more than ${MAX_DEPTH} views one inside the other. Give a screen with fewer.`);
  }
  if (!/<hierarchy\b/.test(xml) || !count) throw new Error(`${path} is not the tree of an Android screen.\n${HOW}`);
  return top;
}

/** Compose gives a smaller element that reacts to touch this size, in dp, and cuts it where the next one starts. */
const TOUCH = 48;
/** In Compose, a group is a plain `View`. In Views, that class has nothing inside. A dialog has no `ComposeView` around. */
const isCompose = ({ about, children }: View): boolean => about.class === 'android.view.View' && children.length > 0;
const isOn = (view: View, name: string): boolean => view.about[name] === 'true';
const same = (a: Rect, b: Rect): boolean => a.every((value, i) => value === b[i]);
const end = (box: Rect, axis: 0 | 1): number => box[axis] + box[axis + 2]!;

/** The smallest box with all the views inside. */
function content(views: View[]): Rect {
  const boxes = views.map(view => view.box);
  const [x, y] = ([0, 1] as const).map(axis => Math.min(...boxes.map(box => box[axis]))) as [number, number];
  const [right, bottom] = ([0, 1] as const).map(axis => Math.max(...boxes.map(box => end(box, axis)))) as [number, number];
  return [x, y, right - x, bottom - y];
}

/** A screen without a given root is the content of the app, without the bar on top when the app leaves it out. */
function rootOf(top: View, asked: string | undefined, path: string): { root: View; above: View[] } {
  const found: { root: View; above: View[] }[] = [];
  const visit = (view: View, above: View[]): void => {
    const id = view.about['resource-id'] ?? '';
    if (asked === undefined ? id === 'android:id/content' : id === asked || id.endsWith(`:id/${asked}`)) found.push({ root: view, above });
    view.children.forEach(child => visit(child, [...above, view]));
  };
  visit(top, []);
  if (asked !== undefined && found.length !== 1) {
    throw new Error(`${path} has ${found.length || 'no'} ${found.length ? 'views' : 'view'} with the resource-id ${JSON.stringify(asked)}, and the node needs one.\n`
      + 'In Compose, give it `Modifier.semantics { testTagsAsResourceId = true }.testTag("name")`.');
  }
  return found[0] ?? { root: top.children[0]!, above: [top] };
}

/** The screen in dp. `density` is the number of `adb shell wm density`. */
export function parseScreen(xml: string, path: string, density: number, asked?: string): Page {
  const { root, above } = rootOf(treeOf(xml, path), asked, path);
  const scale = 160 / density, items: Item[] = [];
  const dp = (box: Rect): Rect => box.map(value => value * scale) as Rect;
  const visit = (view: View, windows: Rect[], compose: boolean): void => {
    const { about, box, children } = view, name = about.class ?? '';
    const inCompose = compose || isCompose(view);
    const touch = inCompose && (isOn(view, 'clickable') || isOn(view, 'long-clickable') || isOn(view, 'checkable') || isOn(view, 'selected'));
    const unknown = ([0, 1] as const).filter(axis => (touch && box[axis + 2]! * scale <= TOUCH + 1)
      // What reaches the end of a list or of the screen can go on after it, and so can what starts where a list does.
      || windows.some((window, i) => {
        const starts = box[axis] <= window[axis], ends = end(box, axis) >= end(window, axis);
        // What is as wide as the list is a row of it.
        return axis === 0 && starts && ends ? false : ends || (i > 0 && starts);
      }));
    const loose = { ...(unknown.length && { loose: unknown.map(axis => axis ? 'y' as const : 'x' as const) }) };
    const text = (about.text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
    if (box[2] && box[3] && view !== root) {
      if (text && name.endsWith('TextView')) items.push({ kind: 'text', box: dp(box), text, ...loose, inset: true });
      else if (text) {
        // The text of a button or a field is somewhere inside it. Compose gives the place of a field without its padding.
        if (!inCompose) items.push({ kind: 'box', box: dp(box), ...loose, inset: true });
        items.push({ kind: 'text', box: dp(box), text, loose: ['x', 'y'] });
      } else if (/Image(View|Button)$/.test(name)) items.push({ kind: 'image', box: dp(box), ...loose });
      // A list has no paint of its own, and a group as large as what it has inside says nothing about a padding: another one can have it.
      else if (children.length && !isOn(view, 'scrollable') && !same(box, content(children))) items.push({ kind: 'box', box: dp(box), ...loose });
    }
    const inside = isOn(view, 'scrollable') ? [...windows, box] : windows;
    children.forEach(child => visit(child, inside, inCompose));
  };
  const screen = above[1]?.box ?? root.box;
  visit(root, [screen], above.some(isCompose));
  // The app can draw under the bar on top, and then it adds the height of the bar to the first space.
  const open = [...(root.box[1] <= screen[1] ? ['top' as const] : []),
    ...(asked === undefined || end(root.box, 1) >= end(screen, 1) ? ['bottom' as const] : [])];
  return { root: dp(root.box), items, native: true, ...(open.length && { open }) };
}
