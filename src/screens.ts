/** Which screens some nodes have, which of them are variations of one screen and what is not a screen. Pure. */
import { isHidden } from './measure.ts';
import type { DesignNode } from './node.ts';
import { bare } from './props.ts';
import { idArgument, nodeArguments, oneLine, quote } from './text.ts';
import type { Saved } from './saved.ts';

export interface Entry { document: DesignNode; /** The name that the person gave to this node. */ label?: string }

export interface Screen {
  id: string;
  type: string;
  label?: string;
  /** The layer name, when it says something. */
  name?: string;
  /** The first visible text, for a screen without a label or a name. */
  text?: string;
  width?: number;
  height?: number;
  ready: boolean;
  annotations: number;
  /** Its width differs from the width of the base of its group. */
  otherWidth?: true;
  /** The parts that it has in common with the base of its group, and the parts of the two together. */
  equal?: [number, number];
  /** What is not equal to the base: the names of the pieces. */
  differs?: Differences;
  warnings: string[];
}

/** A component with another content or variant, also inside it, and what one of the two screens does not have. */
export interface Differences { other: string[]; extra: string[]; missing: string[] }

export type Reason = 'variants of one set' | 'same name base' | 'same structure';

export interface Group {
  reason: Reason;
  /** A deduction: the file does not say it. */
  guess: boolean;
  base: string;
  /** Why this screen is the base. */
  why: 'given first' | 'top left';
  /** The set name or the name base. */
  name?: string;
  /** The base comes first. */
  screens: string[];
}

export interface Other { id: string; type: string; name?: string; texts: string[] }

export interface Component {
  name: string;
  count: number;
  /** How many different components have this name, when more than one. */
  different?: number;
  /** The values of each variant property. */
  variants: [string, string[]][];
}

export interface Screens {
  nodes: { id: string; name?: string; label?: string }[];
  /** Frames and groups whose children were listed as screens: a deduction. */
  boards: { id: string; name?: string }[];
  hidden: number;
  groups: Group[];
  screens: Screen[];
  /** What is narrower than a screen and has a text or a component: the header of a section of header variations. */
  parts: Screen[];
  other: Other[];
  components: Component[];
}

/** The narrowest screen that the web guidelines ask to support, in px (WCAG 1.4.10). Narrower is a part. */
const MIN_WIDTH = 320;

/**
 * The share of equal parts that makes two screens `same structure`. Measured on large pairs, from Simple Design System
 * and Material 3, and on phone screens of 5 to 10 elements (`test/small-screens.ts`). Different screens stay at 0.52 or
 * less. A screen with one layer or one state changed stays at 0.63 or more, and above 0.8 in 95% of the large pairs.
 */
const SAME_STRUCTURE = 0.65;
/**
 * The same share for two screens with one name base, where the name is evidence too. Different screens of one folder
 * of Material 3, as `Examples/Home-Mobile` and `Examples/Library-Mobile`, stay at 0.26 or less.
 */
const SAME_NAME = 0.5;
/** The weight of a part of a header or a footer that most screens have. It says little about which screen it is. */
const BAR_WEIGHT = 0.1;

/** Nodes that only hold screens. */
export const HOLDERS = new Set(['DOCUMENT', 'CANVAS', 'SECTION', 'COMPONENT_SET']);
/** A name that Figma gives by itself. */
const GENERIC = /^(frame|group|rectangle|component|instance|section|vector|ellipse|line|polygon|star|union|subtract|intersect|exclude)( \d+)?$/i;
/** The name of a new frame of a device, such as `iPhone 14 - 1`, `Android Compact - 2` or `Desktop - 1`. */
const DEVICE = /^(iphone|ipad|android|desktop|macbook|surface|apple watch|tv)( [\w.&+"]+)*( - [\d.]+")? - \d+$/i;

export const meaningful = (name: string): string | undefined => {
  const own = name.trim();
  return own && !GENERIC.test(own) && !DEVICE.test(own) ? own : undefined;
};
const visible = (node: DesignNode): DesignNode[] => (node.children ?? []).filter(c => !isHidden(c));
const subtree = (node: DesignNode): DesignNode[] => [node, ...visible(node).flatMap(subtree)];
const textsOf = (node: DesignNode): string[] =>
  subtree(node).flatMap(n => n.type === 'TEXT' && n.characters?.trim() ? [n.characters.trim()] : []);
const hasImage = (node: DesignNode): boolean => node.fills?.some(p => p.visible !== false && p.type === 'IMAGE') ?? false;
const widthOf = (node: DesignNode): number => Math.round(node.absoluteBoundingBox?.width ?? 0);
const ready = (node: DesignNode): boolean => node.devStatus?.type === 'READY_FOR_DEV';
const autoLayout = (node: DesignNode): boolean => ['HORIZONTAL', 'VERTICAL', 'GRID'].includes(node.layoutMode ?? '');
const filled = (node: DesignNode): boolean => node.fills?.some(p => p.visible !== false) ?? false;

/** Nothing but images: there is no layer to measure. */
const pasted = (node: DesignNode): boolean => subtree(node).every(n => visible(n).length > 0 || hasImage(n));

/** A group of shapes, such as an arrow or a sticker. */
const drawing = (node: DesignNode): boolean =>
  node.type === 'GROUP' && subtree(node).every(n => n.type !== 'TEXT' && n.type !== 'INSTANCE' && !hasImage(n));

const CONTAINERS = new Set(['FRAME', 'COMPONENT', 'INSTANCE', 'GROUP']);

/** A layer that a section or a page holds, and that can be a screen. */
const isScreen = (node: DesignNode): boolean =>
  (CONTAINERS.has(node.type) || (node.type === 'RECTANGLE' && hasImage(node))) && widthOf(node) >= MIN_WIDTH && !drawing(node);

/** A narrow layer with something that a person builds: a text or a component. */
const isPart = (node: DesignNode): boolean => CONTAINERS.has(node.type) && widthOf(node) < MIN_WIDTH
  && visible(node).flatMap(subtree).some(n => n.type === 'TEXT' || n.type === 'INSTANCE' || n.type === 'COMPONENT');

/** The widest common desktop viewport. A wider frame is a board, also with a fill. */
const MAX_WIDTH = 1920;
/** The smallest phone viewport is 320x480: a lower block is a part of a screen. */
const MIN_HEIGHT = 480;
/** What a board can have around its screens: notes and arrows. */
const LOOSE = new Set(['TEXT', 'VECTOR', 'LINE', 'CONNECTOR', 'STICKY', 'SHAPE_WITH_TEXT']);

/** The children that are as large as a screen, when two or more of them do not cover each other. */
function possibleScreens(node: DesignNode): DesignNode[] {
  if (node.type !== 'FRAME' && node.type !== 'GROUP') return [];
  const large = visible(node).filter(c => isScreen(c) && c.type !== 'RECTANGLE' && (c.absoluteBoundingBox?.height ?? 0) >= MIN_HEIGHT);
  return large.length > 1 && large.every((a, i) => large.slice(i + 1).every(b => apart(a, b) >= 0)) ? large : [];
}

/** The space between two boxes, on the axis that separates them. Negative when they overlap. */
function apart(a: DesignNode, b: DesignNode): number {
  const one = a.absoluteBoundingBox!, two = b.absoluteBoundingBox!;
  return Math.max(two.x - one.x - one.width, one.x - two.x - two.width, two.y - one.y - one.height, one.y - two.y - two.height);
}

/** A phone is at least 1.5 times as tall as it is wide, and a desktop 1.25 times as wide as it is tall. */
function shapedAsScreen(node: DesignNode): boolean {
  const { width, height } = node.absoluteBoundingBox!;
  return height / width >= 1.5 || width / height >= 1.25;
}

/**
 * A frame or a group that only puts screens side by side, as a section does. Every sign has to be there: a split of one
 * screen with two panels is worse than a warning. A frame of the size of a screen with a fill of its own is a screen.
 */
function isBoard(node: DesignNode): boolean {
  const large = possibleScreens(node);
  return large.length > 1 && !autoLayout(node) && !(node.type === 'FRAME' && filled(node) && widthOf(node) <= MAX_WIDTH)
    && visible(node).every(c => large.includes(c) || LOOSE.has(c.type) || drawing(c))
    && large.every((a, i) => shapedAsScreen(a) && (meaningful(a.name) !== undefined || DEVICE.test(a.name.trim()) || filled(a))
      && large.slice(i + 1).every(b => apart(a, b) > 0));
}

const holds = (node: DesignNode): boolean => HOLDERS.has(node.type) || isBoard(node);

/**
 * The screen that holds the last node of `chain`, which goes down from a child of a page: the first one that holds
 * more than screens, when it is a screen.
 */
export function screenOf(chain: DesignNode[]): DesignNode | undefined {
  const node = chain.find(n => !holds(n));
  return node && isScreen(node) ? node : undefined;
}

/** A node that can be a board: only its whole content, with the places and the fills, says it. */
export function mayBeBoard(chain: DesignNode[]): DesignNode | undefined {
  const node = chain.find(n => !HOLDERS.has(n.type));
  if (!node || autoLayout(node) || (node.type !== 'FRAME' && node.type !== 'GROUP')) return undefined;
  const large = visible(node).filter(c => isScreen(c) && (c.absoluteBoundingBox?.height ?? 0) >= MIN_HEIGHT);
  const box = node.absoluteBoundingBox;
  // Without places, the sizes tell: two screens side by side, or one above the other, fit in the box of the board.
  const fit = box !== undefined && box !== null && large.every((a, i) => large.slice(i + 1).every(b => {
    const one = a.absoluteBoundingBox!, two = b.absoluteBoundingBox!;
    return one.width + two.width <= box.width || one.height + two.height <= box.height;
  }));
  const only = visible(node).every(c => large.includes(c) || LOOSE.has(c.type) || c.type === 'GROUP');
  return large.length > 1 && fit && only ? node : undefined;
}

/**
 * The header and the footer of a screen: the instances at its top or bottom edge, lower than half of it. A frame that
 * only wraps the screen does not count.
 */
function bars(screen: DesignNode): DesignNode[] {
  let holder = screen;
  for (let only = visible(holder); only.length === 1 && only[0]!.type !== 'INSTANCE'; only = visible(holder)) holder = only[0]!;
  const box = screen.absoluteBoundingBox;
  return visible(holder).filter(child => {
    const own = child.absoluteBoundingBox;
    return child.type === 'INSTANCE' && box && own && own.height < box.height / 2
      && (own.y - box.y <= 1 || box.y + box.height - own.y - own.height <= 1);
  });
}

/** A component with all that it holds, a text or an image: what two screens have in common, or not. */
interface Piece {
  /** Which component, text or image. */
  what: string;
  /** What the output calls it. */
  name: string;
  /** The component and those inside it, each with its variant, sorted. They tell if two are equal, not if they are alike. */
  uses: string[];
  /** The texts and the images inside a component, sorted. */
  content: string[];
}

const imagesOf = (node: DesignNode): string[] =>
  (node.fills ?? []).flatMap(p => p.visible !== false && p.type === 'IMAGE' ? [`image ${p.imageRef ?? ''}`] : []);

const componentOf = (node: DesignNode): string => node.componentKey ?? node.component ?? node.name;

const variantOf = (node: DesignNode): string[] => Object.entries(node.componentProperties ?? {})
  .flatMap(([property, { type, value }]) => type === 'VARIANT' ? [`${property}=${String(value)}`] : []).sort();

/** The pieces of a screen. A component is one, with all that it holds: its size says nothing about the screen. */
function piecesOf(node: DesignNode): Piece[] {
  return visible(node).flatMap(child => {
    if (child.type === 'INSTANCE') {
      const uses = subtree(child).filter(n => n.type === 'INSTANCE').map(n => JSON.stringify([componentOf(n), ...variantOf(n)]));
      const content = subtree(child).flatMap(n => [...n.type === 'TEXT' ? [`text ${n.characters?.trim() ?? ''}`] : [], ...imagesOf(n)]);
      return [{ what: `component ${componentOf(child)}`, name: child.component ?? child.name, uses: uses.sort(), content: content.sort() }];
    }
    const own = child.type === 'TEXT'
      ? [{ what: `text ${child.characters?.trim() ?? ''}`, name: child.characters?.trim() ?? '', uses: [], content: [] }]
      : imagesOf(child).map(what => ({ what, name: 'image', uses: [], content: [] }));
    return [...own, ...piecesOf(child)];
  });
}

/** The pieces of one component, text or image on a screen. */
interface Kind {
  name: string;
  items: { key: string; content: string[] }[];
  /** All that its items hold. */
  words: Set<string>;
}

/** The pieces of a screen by what they are, made once for all the comparisons. */
interface Tally { size: number; kinds: Map<string, Kind> }

function tally(screen: DesignNode): Tally {
  const pieces = piecesOf(screen);
  const kinds = new Map<string, Kind>();
  for (const { what, name, uses, content } of pieces) {
    const kind = kinds.get(what) ?? { name, items: [], words: new Set<string>() };
    kinds.set(what, kind);
    kind.items.push({ key: JSON.stringify([uses, content]), content });
    for (const word of content) kind.words.add(word);
  }
  return { size: pieces.length, kinds };
}

/** The items of one kind that are equal on two screens, and those of each side that are left. */
function match(a: Kind['items'], b: Kind['items']): { exact: number; left: Kind['items']; right: Kind['items'] } {
  const keys = new Map<string, number>();
  for (const { key } of b) keys.set(key, (keys.get(key) ?? 0) + 1);
  const left = a.filter(({ key }) => {
    const times = keys.get(key) ?? 0;
    keys.set(key, times - 1);
    return times <= 0;
  });
  const right = b.filter(({ key }) => {
    const times = keys.get(key) ?? 0;
    keys.set(key, times - 1);
    return times > 0;
  });
  return { exact: a.length - left.length, left, right };
}

/** How many entries two sorted lists have in common, with each repetition. */
function inBoth(a: string[], b: string[]): number {
  let i = 0, j = 0, found = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { found++; i++; j++; }
    else if (a[i]! < b[j]!) i++;
    else j++;
  }
  return found;
}

/**
 * How alike the items that are not equal are: each pair is worth the share of texts and images that the two have in
 * common. The variant is worth nothing: most components of a design system have the same one.
 */
function score(left: Kind['items'], right: Kind['items']): number {
  const free = [...right];
  let total = 0;
  for (const { content } of left) {
    let best = 0, at = -1;
    for (let i = 0; i < free.length; i++) {
      const found = inBoth(content, free[i]!.content);
      const share = found ? found / (content.length + free[i]!.content.length - found) : 0;
      if (share > best) { best = share; at = i; }
    }
    if (at >= 0) free.splice(at, 1);
    total += best;
  }
  return total;
}

interface Likeness {
  /** From 0 to 1. Exact when it is `least` or more. */
  share: number;
  /** The pieces that are equal in all, and the pieces of the two together. */
  equal: number;
  total: number;
  /** The pieces that both screens have, also with another content. */
  shared: number;
  /** One screen has every piece of the other, half of its own or more, and two of them are not of a common bar. */
  contains: boolean;
}

/** What two screens have in common over what the two have together, with each repetition. */
function likeness(a: Tally, b: Tally, common: Set<string>, least: number): Likeness {
  let equal = 0, shared = 0, ownEqual = 0, both = 0, most = 0, all = 0, atMost = 0;
  const unequal: [number, Kind['items'], Kind['items']][] = [];
  for (const [what, x] of a.kinds) {
    const y = b.kinds.get(what);
    const weight = common.has(what) ? BAR_WEIGHT : 1;
    if (!y) continue;
    const { exact, left, right } = match(x.items, y.items);
    equal += exact;
    shared += Math.min(x.items.length, y.items.length);
    most += Math.max(x.items.length, y.items.length);
    all += weight * Math.max(x.items.length, y.items.length);
    if (!common.has(what)) ownEqual += exact;
    both += weight * exact;
    // A cheap ceiling for what the items that are not equal can add: the pairing is the slow step.
    if (left.length && right.length) {
      const ceiling = summed(left.map(({ content }) => content.length ? content.filter(w => y.words.has(w)).length / content.length : 0));
      if (ceiling) {
        atMost += weight * Math.min(ceiling, right.length);
        unequal.push([weight, left, right]);
      }
    }
  }
  // What only one of the two has.
  for (const [one, two] of [[a, b], [b, a]] as const) {
    for (const [what, { items }] of one.kinds) {
      if (two.kinds.has(what)) continue;
      most += items.length;
      all += (common.has(what) ? BAR_WEIGHT : 1) * items.length;
    }
  }
  if (all && (both + atMost) / all >= least) {
    for (const [weight, left, right] of unequal) both += weight * score(left, right);
  }
  const contains = equal === Math.min(a.size, b.size) && equal * 2 >= Math.max(a.size, b.size) && ownEqual > 1;
  return { share: all ? both / all : 0, equal, total: most, shared, contains };
}

const summed = (numbers: number[]): number => numbers.reduce((a, b) => a + b, 0);

/** The names of what a screen and the base of its group do not have alike. */
function differences(base: Tally, screen: Tally): Differences {
  const found = { other: new Set<string>(), extra: new Set<string>(), missing: new Set<string>() };
  for (const what of new Set([...base.kinds.keys(), ...screen.kinds.keys()])) {
    const x = base.kinds.get(what), y = screen.kinds.get(what);
    const name = (y ?? x)!.name;
    const one = x?.items ?? [], two = y?.items ?? [];
    if (Math.min(one.length, two.length) > match(one, two).exact) found.other.add(name);
    if (two.length > one.length) found.extra.add(name);
    if (one.length > two.length) found.missing.add(name);
  }
  return { other: [...found.other], extra: [...found.extra], missing: [...found.missing] };
}

/** The components of the bars that more than half of the screens have. */
function commonBars(all: DesignNode[]): Set<string> {
  const uses = new Map<string, number>();
  for (const screen of all) {
    for (const what of new Set(bars(screen).map(b => `component ${componentOf(b)}`))) uses.set(what, (uses.get(what) ?? 0) + 1);
  }
  return new Set([...uses].filter(([, times]) => all.length > 1 && times > all.length / 2).map(([what]) => what));
}

/** All that a person sees, without ids, names and the place of the node: equal for two copies of a screen. */
function look(node: DesignNode, origin = node.absoluteBoundingBox): unknown[] {
  const box = node.absoluteBoundingBox;
  const place = box && origin ? [box.x - origin.x, box.y - origin.y, box.width, box.height].map(Math.round) : null;
  return [node.type === 'TEXT' ? 'TEXT' : '', place, node.characters, node.componentKey, node.componentProperties,
    node.fills, node.strokes, node.effects, visible(node).map(c => look(c, origin))];
}

interface Found {
  node: DesignNode;
  screen: Screen;
  /** The component set that the file says this screen is a variant of. */
  set?: { id: string; name: string };
  /** Made when the screen is first compared. */
  tally?: Tally;
  look?: string;
}

const lookOf = (f: Found): string => f.look ??= JSON.stringify(look(f.node));

/** The part of a name before its last `/`, or the whole name. */
const baseName = (name: string): string => name.includes('/') ? name.slice(0, name.lastIndexOf('/')).trim() : name;

/** Screens that `key` puts together, of two or more. */
function bucket(found: Found[], key: (f: Found) => string | undefined): Found[][] {
  const all = new Map<string, Found[]>();
  for (const f of found) {
    const at = key(f);
    if (at !== undefined) all.set(at, [...all.get(at) ?? [], f]);
  }
  return [...all.values()].filter(members => members.length > 1);
}

/**
 * Each screen joins the group whose first screen is most like it, or starts one. It is like it when the share of equal
 * pieces is `least` or more, or when one of the two has every piece of the other. One piece in common is no evidence.
 */
function alike(found: Found[], common: Set<string>, least: number): Found[][] {
  const groups: { base: Tally; members: Found[] }[] = [];
  for (const f of found) {
    const own = f.tally ??= tally(f.node);
    let best: { group: (typeof groups)[number]; like: Likeness } | undefined;
    for (const group of groups) {
      const like = likeness(group.base, own, common, least);
      if (like.shared > 1 && (like.share >= least || like.contains) && like.share > (best?.like.share ?? 0)) best = { group, like };
    }
    if (best) {
      best.group.members.push(f);
      f.screen.equal = [best.like.equal, best.like.total];
      f.screen.differs = differences(best.group.base, own);
    } else groups.push({ base: own, members: [f] });
  }
  return groups.map(g => g.members).filter(members => members.length > 1);
}

/** A copy without a name goes with its original, also when it has too little to be compared. */
function addCopies(found: Found[], groups: Group[], given: Set<string>): void {
  const originals = new Map<string, Found>();
  for (const f of found) {
    const key = lookOf(f);
    const original = originals.get(key);
    if (!original) originals.set(key, f);
    if (!original || f.screen.name !== undefined || groups.some(g => g.screens.includes(f.screen.id))) continue;
    const group = groups.find(g => g.screens.includes(original.screen.id));
    if (group) group.screens.push(f.screen.id);
    else groups.push(groupOf('same structure', [original, f], given));
    if (f.screen.width !== original.screen.width) f.screen.otherWidth = true;
  }
}

function groupOf(reason: Reason, members: Found[], given: Set<string>, name?: string): Group {
  const [base] = members as [Found];
  return {
    reason, guess: reason !== 'variants of one set', base: base.screen.id,
    why: given.has(base.screen.id) ? 'given first' : 'top left',
    ...(name === undefined ? {} : { name }), screens: members.map(m => m.screen.id),
  };
}

/** Groups by the strongest evidence first: a screen is in one group. */
function grouped(found: Found[], given: Set<string>): Group[] {
  const common = commonBars(found.map(f => f.node));
  const taken = new Set<Found>();
  const groups: Group[] = [];
  const add = (reason: Reason, members: Found[], name?: string): void => {
    members.forEach(m => taken.add(m));
    const [base] = members as [Found];
    for (const m of members) if (m.screen.width !== base.screen.width) m.screen.otherWidth = true;
    groups.push(groupOf(reason, members, given, name));
  };
  // The first of a group is its base: a node that the person gave, in their order, before the screens of a holder.
  const ordered = [...found].sort((a, b) => Number(given.has(b.screen.id)) - Number(given.has(a.screen.id)));
  const rest = (): Found[] => ordered.filter(f => !taken.has(f));
  for (const members of bucket(ordered, f => f.set?.id)) add('variants of one set', members, members[0]!.set!.name);
  const named = (f: Found): string | undefined => {
    const name = meaningful(f.node.name);
    return name === undefined ? undefined : baseName(name);
  };
  // A name with `/` can be a folder: the content has to be alike too.
  for (const members of bucket(rest(), named)) {
    for (const close of alike(members, common, SAME_NAME)) add('same name base', close, named(close[0]!));
  }
  for (const members of alike(rest(), common, SAME_STRUCTURE)) add('same structure', members);
  addCopies(ordered, groups, given);
  const order = found.map(f => f.screen.id);
  return groups.sort((a, b) => order.indexOf(a.base) - order.indexOf(b.base));
}

/**
 * A first text that several screens have does not tell them apart: each one gets its first text that none of those has,
 * when there is one. A screen with the same texts, as a copy or another width, is not another one.
 */
function distinguish(found: Found[]): void {
  const sharing = new Map<string, { screen: Screen; own: string[]; all: Set<string>; key: string }[]>();
  for (const { node, screen } of found) {
    if (screen.text === undefined) continue;
    const own = textsOf(node);
    sharing.set(screen.text, [...sharing.get(screen.text) ?? [], { screen, own, all: new Set(own), key: JSON.stringify(own) }]);
  }
  for (const same of sharing.values()) {
    for (const { screen, own, key } of same) {
      const others = same.filter(other => other.key !== key);
      const alone = own.find(text => others.every(other => !other.all.has(text)));
      if (others.length && alone !== undefined) screen.text = alone;
    }
  }
}

function components(found: Found[]): Component[] {
  const all = new Map<string, { count: number; keys: Set<string>; variants: Map<string, Set<string>> }>();
  for (const node of found.flatMap(f => subtree(f.node))) {
    if (node.type !== 'INSTANCE' || !node.component) continue;
    const entry = all.get(node.component) ?? { count: 0, keys: new Set<string>(), variants: new Map<string, Set<string>>() };
    all.set(node.component, entry);
    entry.count++;
    entry.keys.add(node.componentKey ?? '');
    for (const [property, { type, value }] of Object.entries(node.componentProperties ?? {})) {
      if (type !== 'VARIANT') continue;
      entry.variants.set(property, (entry.variants.get(property) ?? new Set()).add(String(value)));
    }
  }
  return [...all].map(([name, { count, keys, variants }]) => ({
    name, count, ...(keys.size > 1 ? { different: keys.size } : {}),
    variants: [...variants].map(([property, values]): [string, string[]] => [property, [...values]]),
  }));
}

/** From the top, then from the left. The order of the layers in the file is the order of painting. */
const reading = (a: DesignNode, b: DesignNode): number =>
  (a.absoluteBoundingBox?.y ?? 0) - (b.absoluteBoundingBox?.y ?? 0) || (a.absoluteBoundingBox?.x ?? 0) - (b.absoluteBoundingBox?.x ?? 0);

/** The screens of the nodes. Each layer that a holder has is a screen, part of `other` or counted as hidden. */
export function screens(entries: Entry[]): Screens {
  const labels = new Map(entries.flatMap(e => e.label === undefined ? [] : [[e.document.id, e.label] as const]));
  const given = new Set(entries.filter(e => !holds(e.document)).map(e => e.document.id));
  const seen = new Set<string>();
  const found: Found[] = [];
  const small: Found[] = [];
  const other: Other[] = [];
  let hidden = 0;
  const boards: Screens['boards'] = [];

  const addOther = (node: DesignNode): void => {
    const name = meaningful(node.name);
    other.push({ id: node.id, type: node.type, ...(name === undefined ? {} : { name }), texts: textsOf(node) });
  };
  const addScreen = (list: Found[], node: DesignNode, inherited: boolean, set: Found['set']): void => {
    const label = labels.get(node.id);
    const name = meaningful(node.name);
    const [text] = label === undefined && name === undefined ? textsOf(node) : [];
    const box = node.absoluteBoundingBox;
    const image = pasted(node);
    // A column in Auto Layout is how a screen stacks its blocks: it holds no screens.
    const possible = node.layoutMode === 'VERTICAL' ? [] : possibleScreens(node);
    const screen: Screen = {
      id: node.id, type: node.type,
      ...(label === undefined ? {} : { label }),
      ...(label === undefined && name !== undefined ? { name } : {}),
      ...(text === undefined ? {} : { text }),
      ...(box ? { width: Math.round(box.width), height: Math.round(box.height) } : {}),
      ready: inherited || ready(node),
      annotations: subtree(node).reduce((sum, n) => sum + (n.annotations?.length ?? 0), 0),
      warnings: [
        ...(isHidden(node) ? ['hidden layer'] : []),
        ...(possible.length ? [`holds ${possible.length} possible screens: ${possible.map(c => c.id).join(' ')}`] : []),
        ...(node.type === 'GROUP' ? ['is a group'] : []),
        ...(image ? ['pasted image: nothing to measure'] : []),
        ...(!image && node.type !== 'GROUP' && !autoLayout(node) ? ['no Auto Layout'] : []),
      ],
    };
    list.push({ node, screen, ...(set ? { set } : {}) });
  };
  const walk = (node: DesignNode, asked: boolean, inherited: boolean, set?: Found['set']): void => {
    if (seen.has(node.id)) return;
    seen.add(node.id);
    if (holds(node)) {
      if (!HOLDERS.has(node.type)) {
        const name = meaningful(node.name);
        boards.push({ id: node.id, ...(name === undefined ? {} : { name }) });
      }
      const children = node.children ?? [];
      // An empty holder must not vanish from the answer.
      if (!children.length) addOther(node);
      const own = node.type === 'COMPONENT_SET' ? { id: node.id, name: labels.get(node.id) ?? node.name } : undefined;
      // A given node comes in its own turn, also a hidden one: it counts once.
      hidden += children.filter(c => isHidden(c) && !given.has(c.id)).length;
      // A node that the person gave comes in its own turn, with its label.
      for (const child of children.filter(c => !isHidden(c) && !given.has(c.id)).sort(reading)) {
        walk(child, false, inherited || ready(node), own);
      }
    } else if (asked || isScreen(node)) addScreen(found, node, inherited, set);
    else if (set || isPart(node)) addScreen(small, node, inherited, set);
    else addOther(node);
  };
  // A given node that a given holder has keeps what the holder says about it: its set and its status.
  const inHolder = new Map<string, { inherited: boolean; set?: Found['set'] }>();
  const index = (node: DesignNode, inherited: boolean): void => {
    if (!holds(node)) return;
    const set = node.type === 'COMPONENT_SET' ? { id: node.id, name: node.name } : undefined;
    const status = inherited || ready(node);
    for (const child of node.children ?? []) {
      inHolder.set(child.id, { inherited: status, ...(set ? { set } : {}) });
      index(child, status);
    }
  };
  for (const { document } of entries) index(document, false);
  for (const { document } of entries) {
    const held = inHolder.get(document.id);
    walk(document, true, held?.inherited ?? false, held?.set);
  }

  // A part is compared with parts, and a screen with screens.
  const groups = [found, small].flatMap(list => {
    distinguish(list);
    return grouped(list, given);
  });
  const copies = new Map<string, string>();
  for (const f of [...found, ...small]) {
    const { screen } = f;
    const key = lookOf(f);
    const first = copies.get(key);
    if (first === undefined) copies.set(key, screen.id);
    else screen.warnings.push(`same as ${first}`);
  }
  return {
    nodes: entries.map(({ document, label }) => {
      const name = meaningful(document.name);
      return { id: document.id, ...(name === undefined ? {} : { name }), ...(label === undefined ? {} : { label }) };
    }),
    boards, hidden, groups, screens: found.map(f => f.screen), parts: small.map(f => f.screen), other,
    components: components([...found, ...small]),
  };
}

const said = (text: string): string => quote(oneLine(text));
const count = (n: number, thing: string): string => `${n} ${thing}${n === 1 ? '' : 's'}`;

/** The longest name of a difference on a line, in characters. */
const MAX_NAME = 40;

/** Two names, and how many more there are. */
function listOfNames(title: string, names: string[]): string[] {
  if (!names.length) return [];
  const two = names.slice(0, 2).map(name => said(name.length > MAX_NAME ? `${name.slice(0, MAX_NAME)}…` : name));
  return [`${title}: ${two.join(', ')}${names.length > 2 ? ` +${names.length - 2}` : ''}`];
}

function line(s: Screen): string {
  const title = s.label !== undefined ? said(s.label) : s.name !== undefined ? said(s.name)
    : s.text !== undefined ? `text ${said(s.text)}` : 'no name, no text';
  return `${[
    `  ${s.id} ${title}${s.width === undefined ? '' : ` ${s.width}x${s.height}`}`,
    ...(s.otherWidth ? ['other width'] : []),
    ...(s.equal ? [`${s.equal[0]} of ${s.equal[1]} parts equal`] : []),
    ...(s.differs ? [...listOfNames('not equal', s.differs.other), ...listOfNames('extra', s.differs.extra), ...listOfNames('missing', s.differs.missing)] : []),
    ...(s.ready ? ['ready for dev'] : []),
    ...(s.annotations ? [count(s.annotations, 'annotation')] : []),
    ...s.warnings,
  ].join(', ')}`;
}

function component({ name, count: times, different, variants }: Component): string {
  const own = variants.map(([property, values]) => `${bare(oneLine(property))}=${values.map(v => bare(oneLine(v))).join('|')}`);
  return `  ${said(name)}${times > 1 ? ` ×${times}` : ''}${different ? ` (${different} components with this name)` : ''}${own.length ? ` [${own.join(', ')}]` : ''}`;
}

/** The groups of a list, and then what is in no group. `kind` goes before each title of the parts. */
function listed(list: Screen[], groups: Group[], kind: string): string[] {
  const byId = new Map(list.map(s => [s.id, s]));
  const own = groups.filter(g => byId.has(g.base));
  const taken = new Set(own.flatMap(g => g.screens));
  const single = list.filter(s => !taken.has(s.id));
  const title = own.length ? `${kind ? 'parts, ' : ''}no group:` : kind ? 'parts:' : 'screens:';
  return [
    ...own.flatMap(g => [
      `${kind}${g.reason}${g.name === undefined ? '' : ` ${said(g.name)}`}${g.guess ? ' (guess)' : ''}, base ${g.base} (${g.why}):`,
      ...g.screens.map(id => line(byId.get(id)!)),
    ]),
    ...(single.length ? [title, ...single.map(line)] : []),
  ];
}

/**
 * `file`, or else `link`, goes into the next commands. `copy` says how old the local .fig is: the link shows the cloud
 * version.
 */
export function formatScreens(answer: Screens, file: string, copy?: Saved, link?: string): string {
  const asked = answer.nodes.map(({ id, name, label }) => {
    const title = label ?? name;
    return `${id}${title === undefined ? '' : ` ${said(title)}`}`;
  });
  const [group] = answer.groups;
  const next = group?.base ?? answer.screens[0]?.id ?? answer.parts[0]?.id;
  // The base comes first in its group: a few screens are enough to show the command.
  const compared = group ? `underpeel compare ${[
    nodeArguments(file, group.base, link), ...group.screens.slice(1, 4).map(idArgument),
  ].join(' ')}; ` : '';
  return [
    `${asked.join(', ')}: ${count(answer.screens.length, 'screen')}, ${count(answer.parts.length, 'part')}, `
      + `${answer.other.length} other, ${answer.hidden} hidden`
      + (copy ? `, ${copy.source === 'file date' ? 'file date' : 'copy saved'} ${copy.date}` : ''),
    ...answer.boards.map(b => `${b.id}${b.name === undefined ? '' : ` ${said(b.name)}`} read as a section (guess)`),
    ...listed(answer.screens, answer.groups, ''),
    ...listed(answer.parts, answer.groups, 'parts, '),
    ...(answer.other.length ? ['other:', ...answer.other.map(o => `  ${o.id} ${o.type}`
      + `${o.name === undefined ? '' : ` ${said(o.name)}`}${o.texts.length ? `: ${o.texts.map(said).join(' | ')}` : ''}`)] : []),
    ...(answer.components.length ? ['components used:', ...answer.components.map(component)] : []),
    ...(next === undefined ? [] : [
      `next: ${compared}underpeel props ${nodeArguments(file, next, link)}; underpeel measure ${nodeArguments(file, next, link)} --all`,
    ]),
  ].join('\n');
}
