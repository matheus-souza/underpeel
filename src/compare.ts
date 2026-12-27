/** What changes from a base screen to each variation. Pure. */
import { match, type Layer } from './match.ts';
import { componentPadding, isHidden, measure, withApply, type Spacing } from './measure.ts';
import type { Box, DesignNode } from './node.ts';
import { bare, lines, props, type Context, type NodeProps, type Property } from './props.ts';
import { HOLDERS, meaningful, type Entry } from './screens.ts';
import { oneLine, quote } from './text.ts';

export interface Change {
  /** The variation. */
  screen: string;
  kind: 'change' | 'enters' | 'leaves';
  /** The layer in the variation, or in the base when it leaves. */
  id: string;
  /** The names from the screen down to the layer. */
  path: string;
  details: string[];
  /** What `props` says about a layer that enters. */
  props?: string[];
  /** How many layers have this same line. */
  count?: number;
}

export interface Candidate { id: string; path: string; /** The spaces next to it in the base. */ spaces: string[] }

export interface Compared {
  id: string;
  title?: string;
  width: number;
  height: number;
  otherWidth?: true;
  /** A variation of one part of the base: what it can replace. */
  part?: { candidates: Candidate[]; /** Why they are candidates. */ reason: string; guess: boolean };
  changes: number;
}

export interface Comparison {
  base: { id: string; title?: string; width: number; height: number };
  screens: Compared[];
  changes: Change[];
  /** What the engine does not give of a layer: it is not compared. */
  notRead: string[];
}

interface Node extends Layer { node: DesignNode; children: Node[] }

const ORIGIN: Box = { x: 0, y: 0, width: 0, height: 0 };

function tree(node: DesignNode): Node {
  const along = node.layoutMode === 'HORIZONTAL' ? ['x', 'y'] as const : ['y', 'x'] as const;
  const children = (node.children ?? []).filter(c => !isHidden(c)).map(tree)
    .sort((a, b) => a.box[along[0]] - b.box[along[0]] || a.box[along[1]] - b.box[along[1]]);
  return {
    node, id: node.id, type: node.type, box: node.absoluteBoundingBox ?? ORIGIN, children,
    ...(node.type === 'TEXT' ? { text: node.characters ?? '' } : {}),
    ...(node.componentKey === undefined ? {} : { component: node.componentKey }),
  };
}

const subtree = (n: Node): Node[] => [n, ...n.children.flatMap(subtree)];
const textsOf = (n: Node): string[] => subtree(n).flatMap(c => c.text?.trim() ? [c.text.trim()] : []);

/** The longest name in a path, in characters. */
const MAX_NAME = 30;
const short = (text: string): string => {
  const line = oneLine(text);
  return quote(line.length > MAX_NAME ? `${line.slice(0, MAX_NAME)}…` : line);
};

/** What the output calls a layer: its component, its content, its name or its first text. */
function nameOf(n: Node): string {
  if (n.node.component) return short(n.node.component);
  if (n.text !== undefined) return `text ${short(n.text)}`;
  const own = meaningful(n.node.name);
  if (own !== undefined) return short(own);
  const [first] = textsOf(n);
  const type = n.type.toLowerCase().replaceAll('_', ' ');
  return first === undefined ? type : `${type} with ${short(first)}`;
}

/** The name, with the first text of the layer when a sibling has the same name. */
function among(n: Node, siblings: Node[]): string {
  const own = nameOf(n);
  const [first] = textsOf(n);
  return first === undefined || siblings.every(s => s === n || nameOf(s) !== own) ? own : `${own} with ${short(first)}`;
}

/** A layer without a component or a name of its own does not help to find what is inside it. */
const isStep = (n: Node): boolean => !!n.node.component || meaningful(n.node.name) !== undefined;

/** One screen: the entries of `props` of each node, open and closed, and its spacings. */
interface Side {
  root: Node;
  open: Map<string, NodeProps>;
  closed: Map<string, NodeProps>;
  spacings: Spacing[];
}

function entries(list: NodeProps[], into: Map<string, NodeProps>): Map<string, NodeProps> {
  for (const l of list) {
    into.set(l.id, l);
    entries(l.children, into);
  }
  return into;
}

function sideOf(root: Node, context: Context): Side {
  return {
    root,
    open: entries(props(root.node, context, true, 0, true).nodes, new Map()),
    closed: entries(props(root.node, context, false, 0, true).nodes, new Map()),
    spacings: measure(root.node),
  };
}

/** The attributes of `props` that have one value each: the value is what follows the key. */
const KEYS: [RegExp, string][] = [
  [/^(row|column|grid)\b/, 'layout'], [/^(left|center|right|justified)$/, 'text align'], [/^(shadow|inner-shadow|blur|bg-blur|effect style)\b/, 'effect'],
  [/^max \d+ lines$/, 'max lines'], [/^colors match /, 'colors'], [/^paragraph spacing /, 'paragraph spacing'],
  ...['justify', 'align', 'w', 'h', 'font', 'line', 'letter', 'fill', 'stroke', 'radius', 'valign', 'opacity', 'rotated', 'indent', 'link', 'blend']
    .map((key): [RegExp, string] => [new RegExp(`^${key}[ ,]`), key]),
];

function byKey(attributes: string[]): Map<string, string> {
  const found = new Map<string, string[]>();
  for (const attribute of attributes) {
    const key = KEYS.find(([pattern]) => pattern.test(attribute))?.[1] ?? attribute;
    const value = attribute.startsWith(`${key} `) ? attribute.slice(key.length + 1) : attribute;
    found.set(key, [...found.get(key) ?? [], value]);
  }
  return new Map([...found].map(([key, list]) => [key, list.join(' + ')]));
}

function attributeChanges(before: string[], after: string[], skip: (key: string) => boolean): string[] {
  const a = byKey(before), b = byKey(after);
  return [...new Set([...a.keys(), ...b.keys()])].flatMap(key => {
    const x = a.get(key), y = b.get(key);
    if (x === y || skip(key)) return [];
    // A flag, such as `italic` or `clips`, is its own value.
    if (x === key) return [`no longer ${key}`];
    if (y === key) return [`now ${key}`];
    return [`${key} ${x ?? 'none'} → ${y ?? 'none'}`];
  });
}

const variantsOf = (n: DesignNode): string => JSON.stringify(Object.entries(n.componentProperties ?? {})
  .filter(([, p]) => p.type === 'VARIANT').map(([name, p]) => [name, p.value]).sort());
const imagesOf = (n: DesignNode): string => (n.fills ?? []).flatMap(p => p.visible !== false && p.type === 'IMAGE' ? [p.imageRef ?? ''] : []).join();

/**
 * Another component or another variant says it all: what is inside follows from it. A layer that is not a component on
 * one side, such as a detached copy, is still compared inside.
 */
const summarizes = (a: DesignNode, b: DesignNode): boolean =>
  a.component !== undefined && b.component !== undefined && (a.componentKey !== b.componentKey || variantsOf(a) !== variantsOf(b));

const listed = (texts: string[]): string => texts.length ? texts.map(t => quote(t)).join(', ') : 'none';

/** What the first list has and the second does not, with each repetition. */
function without(a: string[], b: string[]): string[] {
  const left = [...b];
  return a.filter(item => {
    const at = left.indexOf(item);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
}

const PROPERTY = (name: string, value: string | undefined, text?: true): string =>
  value === undefined ? 'none' : text ? quote(value) : value;

/** Fills `changes` with what differs from one tree to the other. */
class Diff {
  private readonly changes: Change[] = [];
  /** The pairs of layers that were compared inside, by the id of the variation. */
  private readonly matched = new Map<string, { a: Node; b: Node; path: string[] }>();
  /** Layers of the variation whose inside is summarized. */
  private readonly closed = new Set<string>();
  private readonly entered = new Map<string, Change>();
  private readonly screen: string;
  private readonly a: Side;
  private readonly b: Side;
  private readonly otherWidth: boolean;

  constructor(screen: string, a: Side, b: Side, otherWidth: boolean) {
    this.screen = screen;
    this.a = a;
    this.b = b;
    this.otherWidth = otherWidth;
  }

  run(): Change[] {
    this.pair(this.a.root, this.b.root, [], [], this.otherWidth, []);
    this.spaces();
    this.positions();
    const distinct = new Map<string, Change>();
    for (const one of this.changes) {
      const key = JSON.stringify([one.kind, one.path, one.details, one.props?.map(l => l.replace(/^ *\S+/, ''))]);
      const same = distinct.get(key);
      if (same) same.count = (same.count ?? 1) + 1;
      else distinct.set(key, one);
    }
    return [...distinct.values()];
  }

  private add(kind: Change['kind'], id: string, path: string[], details: string[]): Change {
    const made = { screen: this.screen, kind, id, path: path.join(' > ') || 'the screen', details };
    this.changes.push(made);
    return made;
  }

  /**
   * `path` names the layer, and `below` is the path for what is inside it. `follows`: the width of the parent changed
   * only because the width of the screen did.
   */
  private pair(a: Node, b: Node, path: string[], below: string[], follows: boolean, explained: string[]): void {
    const x = this.a.open.get(a.id), y = this.b.open.get(b.id);
    this.matched.set(b.id, { a, b, path });
    const details: string[] = [];
    const summary = summarizes(a.node, b.node);
    if (a.node.componentKey !== b.node.componentKey) {
      const named = (n: Node): string => n.node.component ? quote(oneLine(n.node.component)) : 'none';
      details.push(`component ${named(a)} → ${named(b)}`);
    }
    // A variant of a set, given as the component itself, has only the values that its name says.
    const definition = b.node.type === 'COMPONENT' && b.node.component !== undefined;
    const variantProperties = (n: DesignNode): Property[] => Object.entries(n.componentProperties ?? {})
      .flatMap(([name, p]) => p.type === 'VARIANT' ? [{ name: bare(oneLine(name)), value: bare(oneLine(String(p.value))) }] : []);
    const own = new Map((definition ? variantProperties(a.node) : x?.properties ?? []).map(p => [p.name, p]));
    const other = new Map((definition ? variantProperties(b.node) : y?.properties ?? []).map(p => [p.name, p]));
    const inside = [...explained];
    for (const name of new Set([...own.keys(), ...other.keys()])) {
      const p = own.get(name), q = other.get(name);
      const before = p?.value as string | undefined, after = q?.value as string | undefined;
      if (before === after) continue;
      details.push(`${name}: ${PROPERTY(name, before, p?.text)} → ${PROPERTY(name, after, q?.text)}`);
      // The text inside the component changes with its property: it does not come twice.
      if (p?.text && q?.text) inside.push(JSON.stringify([before, after]));
    }
    if (a.text !== undefined && a.text !== b.text && !explained.includes(JSON.stringify([x?.text, y?.text]))) {
      details.push(`text ${quote((x?.text as string | undefined) ?? a.text)} → ${quote((y?.text as string | undefined) ?? b.text ?? '')}`);
    }
    const width = b.box.width - a.box.width;
    const parent = path.length ? this.parentWidths(b.id) : width;
    const followsWidth = follows && Math.abs(width - parent) <= 1;
    // The box of a screen or of a part is what counts, not how it sizes in what holds it.
    // A variant is not placed in anything: its size is on the first line of its block.
    const still = (key: string): boolean => !path.length && ((key === 'w' && (definition || Math.abs(width) <= 1))
      || (key === 'h' && (definition || Math.abs(b.box.height - a.box.height) <= 1)));
    // A side that shows nothing has no line in `props`, so it has no size to compare.
    const unsized = (key: string): boolean => (!x || !y) && (key === 'w' || key === 'h');
    details.push(...attributeChanges(x?.attributes ?? [], y?.attributes ?? [], key => (key === 'w' && followsWidth) || still(key) || unsized(key)));
    const spans = (l?: NodeProps): string => ((l?.spans as string[] | undefined) ?? []).join('; ');
    if (spans(x) !== spans(y)) details.push(`runs ${spans(x) || 'none'} → ${spans(y) || 'none'}`);
    if (imagesOf(a.node) !== imagesOf(b.node) && imagesOf(a.node) && imagesOf(b.node)) details.push('another image');
    const notes = (l?: NodeProps): string[] => l?.notes ?? [];
    details.push(...without(notes(y), notes(x)).map(n => `new ${n}`), ...without(notes(x), notes(y)).map(n => `no longer ${n}`));
    if (summary) {
      this.closed.add(b.id);
      // The properties said some of the texts already.
      const given = (l?: NodeProps): string[] => (l?.properties ?? []).flatMap(p => p.text ? [oneLine(p.value as string)] : []);
      const before = without(textsOf(a).map(oneLine), given(x)), after = without(textsOf(b).map(oneLine), given(y));
      const gone = without(before, after), come = without(after, before);
      if (gone.length || come.length) details.push(`texts inside ${listed(gone)} → ${listed(come)}`);
    }
    if (details.length) this.add('change', b.id, path, details);
    if (!summary) this.children(a, b, below, followsWidth, inside);
  }

  private parents?: Map<string, Node>;
  /** How much wider the parent of a matched layer is than in the base. */
  private parentWidths(id: string): number {
    this.parents ??= new Map(subtree(this.b.root).flatMap(p => p.children.map(c => [c.id, p] as const)));
    let parent = this.parents.get(id);
    while (parent && !this.matched.has(parent.id)) parent = this.parents.get(parent.id);
    const found = parent && this.matched.get(parent.id);
    return found ? found.b.box.width - found.a.box.width : 0;
  }

  private children(a: Node, b: Node, path: string[], follows: boolean, explained: string[]): void {
    let one = a.children, two = b.children;
    let found = match(one, a.box, two, b.box);
    // A wrapper that shows nothing and is on one side only does not hide what it holds.
    const open = (side: Side, lost: Node[], n: Node): Node[] => lost.includes(n) && n.children.length && !side.open.has(n.id) ? n.children : [n];
    for (;;) {
      const nextOne = one.flatMap(n => open(this.a, found.removed, n)), nextTwo = two.flatMap(n => open(this.b, found.added, n));
      const next = match(nextOne, a.box, nextTwo, b.box);
      if (next.pairs.length <= found.pairs.length) break;
      [one, two, found] = [nextOne, nextTwo, next];
    }
    for (const [x, y] of found.pairs) {
      // The path of a layer ends with its own name, also without a component or a name of its own.
      const own = [...path, among(y, two)];
      this.pair(x, y, own, isStep(y) ? own : path, follows, explained);
    }
    for (const moved of found.moved) {
      const at = two.indexOf(moved);
      const place = at === 0 ? `now before ${among(two[1]!, two)}` : `now after ${among(two[at - 1]!, two)}`;
      this.add('change', moved.id, [...path, among(moved, two)], [`moved: ${place}`]);
    }
    for (const n of found.added) {
      const at = two.indexOf(n);
      const place = two.length === 1 ? [] : [at === 0 ? `before ${among(two[1]!, two)}` : `after ${among(two[at - 1]!, two)}`];
      const line = this.add('enters', n.id, [...path, among(n, two)], place);
      const entry = (c: Node): string[] => {
        const l = this.b.closed.get(c.id);
        return l ? lines(l, '') : c.children.flatMap(entry);
      };
      line.props = entry(n);
      this.entered.set(n.id, line);
    }
    for (const n of found.removed) this.add('leaves', n.id, [...path, among(n, one)], []);
  }

  /** The value to write between the boxes, and the padding inside the components next to it. */
  private static space(s: Spacing): { between: number; inside: number } {
    const between = withApply(s).apply ?? s.visual;
    return { between: Math.round(between * 10) / 10 + 0, inside: Math.round(componentPadding(s) * 10) / 10 + 0 };
  }

  /** The spacings of each container that is on both sides. Equal changes of one container come as one line. */
  private spaces(): void {
    const ofContainer = new Map<string, Spacing[]>();
    for (const s of this.a.spacings) ofContainer.set(s.container.id, [...ofContainer.get(s.container.id) ?? [], s]);
    const around = new Map<string, string[]>();
    const found = new Map<string, { id: string; path: string[]; label: string; value: string; times: number }>();
    const report = (id: string, path: string[], label: string, value: string): void => {
      const key = JSON.stringify([id, value, label.startsWith('space ') && label.includes(' → ') ? 'pair' : label]);
      const same = found.get(key);
      if (same) same.times++;
      else found.set(key, { id, path, label, value, times: 1 });
    };
    for (const s of this.b.spacings) {
      // The spaces of a layer that enters go on its line.
      if (s.kind === 'pair') {
        const [end, start] = s.axis === 'y' ? ['below', 'above'] : ['right', 'left'];
        for (const [id, side] of [[s.from.id, end], [s.to.id, start]] as const) {
          if (this.entered.has(id)) around.set(id, [...around.get(id) ?? [], `space ${side} ${Diff.space(s).between}`]);
        }
      }
      const container = this.matched.get(s.container.id);
      if (!container || this.closed.has(s.container.id)) continue;
      const before = ofContainer.get(container.a.id) ?? [];
      const now = Diff.space(s);
      let old: Spacing | undefined;
      let label: string;
      if (s.kind === 'edge') {
        const to = this.matched.get(s.to.id)?.a.id;
        const edges = before.filter(o => o.kind === 'edge' && o.side === s.side && (o.position === undefined) === (s.position === undefined));
        old = edges.find(o => o.to.id === to) ?? edges[0];
        if (!old) continue;
        label = `space ${s.side}`;
      } else {
        const from = this.matched.get(s.from.id), to = this.matched.get(s.to.id);
        if (!from || !to) continue;
        label = `space ${this.nameIn(s.from.id)} → ${this.nameIn(s.to.id)}`;
        const pairs = before.filter(o => o.kind === 'pair' && o.lines === s.lines && o.from.id === from.a.id && o.to.id === to.a.id);
        old = pairs.find(o => o.kind === 'pair' && o.axis === s.axis) ?? pairs[0];
        // Two layers that are new neighbors are news only with a space that the container did not have.
        if (!old) {
          if (!before.some(o => o.kind === 'pair' && Diff.space(o).between === now.between)) {
            report(s.container.id, container.path, label, `now ${now.between}`);
          }
          continue;
        }
        // Size or alignment sets these two: the layout says it.
        if (old.kind === 'pair' && old.gapSource === 'auto' && s.gapSource === 'auto') continue;
      }
      const then = Diff.space(old);
      const sides = [s.kind === 'pair' ? s.from.id : s.to.id, s.to.id];
      if (then.between !== now.between) report(s.container.id, container.path, label, `${then.between} → ${now.between}`);
      else if (then.inside !== now.inside && !sides.some(id => this.closed.has(id))) {
        report(s.container.id, container.path, label, `padding in component ${then.inside} → ${now.inside}`);
      }
    }
    for (const { id, path, label, value, times } of found.values()) {
      this.add('change', id, path, [`${label}${times > 1 ? ` and ${times - 1} more` : ''}: ${value}`]);
    }
    for (const [id, spaces] of around) this.entered.get(id)!.details.push(...spaces);
  }

  private nameIn(id: string): string {
    const found = this.matched.get(id);
    const node = found?.b ?? subtree(this.b.root).find(n => n.id === id);
    return node ? nameOf(node) : id;
  }

  /**
   * Without Auto Layout, or placed by position, a layer can move and keep every gap. Then its distance to the top left
   * of its container says it: for the first layer of each side, and for a layer with no neighbor.
   */
  private positions(): void {
    const neighbors = (spacings: Spacing[]): Set<string> =>
      new Set(spacings.flatMap(s => s.kind === 'pair' ? [s.from.id, s.to.id] : []));
    const a = neighbors(this.a.spacings), b = neighbors(this.b.spacings);
    const offset = (n: Node, parent: Node): [number, number] =>
      [Math.round(n.box.x - parent.box.x), Math.round(n.box.y - parent.box.y)];
    const end = (n: Node, parent: Node, axis: 0 | 1): number => axis
      ? parent.box.y + parent.box.height - n.box.y - n.box.height : parent.box.x + parent.box.width - n.box.x - n.box.width;
    for (const { a: before, b: after, path } of this.matched.values()) {
      if (this.closed.has(after.id)) continue;
      const free = !['HORIZONTAL', 'VERTICAL', 'GRID'].includes(after.node.layoutMode ?? '');
      const pairs = after.children.flatMap(child => {
        const found = this.matched.get(child.id);
        return found && (free || child.node.layoutPositioning === 'ABSOLUTE') ? [found] : [];
      });
      const least = (list: Node[], parent: Node, axis: 0 | 1): number => Math.min(...list.map(n => offset(n, parent)[axis]));
      for (const { a: x, b: y } of pairs) {
        const then = offset(x, before), now = offset(y, after);
        const lonely = !a.has(x.id) && !b.has(y.id);
        // A layer at the same distance from the other edge follows the size of its container.
        const held = (i: 0 | 1): boolean => Math.abs(end(x, before, i) - end(y, after, i)) <= 1;
        const moved = ([0, 1] as const).filter(i => then[i] !== now[i] && !held(i) && (lonely
          || (then[i] === least(before.children, before, i) && now[i] === least(after.children, after, i))));
        if (!moved.length) continue;
        this.add('change', y.id, [...path, nameOf(y)], moved.map(i => `${i ? 'top' : 'left'} ${then[i]} → ${now[i]}`));
      }
    }
  }
}

/** A part is lower than the smallest phone or narrower than the narrowest screen, and at most half of the base. */
const isPart = (part: Box, base: Box): boolean =>
  (part.height < 480 || part.width < 320) && part.width * part.height <= base.width * base.height / 2;

/** The share of components and types that two layers have in common, from 0 to 1, and how many. */
function likeness(a: Node, b: Node): { share: number; shared: number } {
  const words = (n: Node): string[] => subtree(n).slice(1).map(c => c.component ?? c.type);
  const one = words(a), two = words(b);
  const shared = one.length - without(one, two).length;
  return { share: shared / Math.max(one.length, two.length, 1), shared };
}

/** The share of equal content that makes a layer a candidate, without a component to say it. */
const ALIKE = 0.6;

/** The layers of the base that have the component of the other: what the file says that it can replace. */
function ofComponent(base: Node, other: Node): Node[] {
  const key = other.component ?? (other.type === 'COMPONENT' ? other.id : undefined);
  return key === undefined ? [] : subtree(base).slice(1).filter(n => n.component === key);
}

/** The layers of the base that a part can replace. */
function candidates(base: Node, part: Node): { found: Node[]; reason: string; guess: boolean } {
  const all = subtree(base).slice(1);
  const same = ofComponent(base, part);
  if (same.length) return { found: same, reason: 'same component', guess: false };
  const name = meaningful(part.node.name)?.split('/')[0]!.trim().toLowerCase();
  const rated = all.flatMap(n => {
    if (classOfType(n.type) !== classOfType(part.type)) return [];
    const named = name !== undefined && meaningful(n.node.component ?? n.node.name)?.split('/')[0]!.trim().toLowerCase() === name;
    const { share, shared } = likeness(part, n);
    const alike = shared > 1 && share >= ALIKE;
    if (!named && !alike) return [];
    const rank = (named ? 2 : 0) + (alike ? share : 0) + (Math.abs(n.box.width - part.box.width) <= 1 ? 0.5 : 0);
    return [{ n, rank, why: [...(named ? ['name'] : []), ...(alike ? ['structure'] : [])] }];
  });
  const best = Math.max(0, ...rated.map(r => r.rank));
  const top = rated.filter(r => r.rank === best);
  return { found: top.map(r => r.n), reason: `same ${top[0]?.why.join(' and ') ?? ''}`, guess: true };
}

const classOfType = (type: string): string => type === 'TEXT' ? 'text' : 'box';

/** The spaces between a layer of the base and its neighbors. A wrapper of the same box has them for it. */
function spacesAround(side: Side, id: string): string[] {
  const parents = new Map(subtree(side.root).flatMap(p => p.children.map(c => [c.id, p] as const)));
  let node = subtree(side.root).find(n => n.id === id)!;
  for (;;) {
    const found = side.spacings.flatMap(s => {
      const value = Math.round((withApply(s).apply ?? s.visual) * 10) / 10 + 0;
      if (s.kind === 'edge') return s.to.id === node.id ? [`${s.side === 'top' ? 'above' : s.side === 'bottom' ? 'below' : s.side} ${value}`] : [];
      const [end, start] = s.axis === 'y' ? ['below', 'above'] : ['right', 'left'];
      return s.from.id === node.id ? [`${end} ${value}`] : s.to.id === node.id ? [`${start} ${value}`] : [];
    });
    const parent = parents.get(node.id);
    const alone = parent && parent !== side.root && Math.abs(parent.box.width - node.box.width) <= 1
      && Math.abs(parent.box.height - node.box.height) <= 1;
    if (found.length || !alone) return [...new Set(found)];
    node = parent;
  }
}

const reading = (a: DesignNode, b: DesignNode): number =>
  (a.absoluteBoundingBox?.y ?? 0) - (b.absoluteBoundingBox?.y ?? 0) || (a.absoluteBoundingBox?.x ?? 0) - (b.absoluteBoundingBox?.x ?? 0);

interface VariantSet { id: string; name: string }
type Variation = Entry & { set?: VariantSet };

/** A variant in a set, as a component of its set with the values that its name says. */
function variant(node: DesignNode, set: VariantSet): DesignNode {
  if (node.type !== 'COMPONENT') return node;
  const values = node.name.split(',').flatMap((pair): [string, { type: string; value: string }][] => {
    const [name, value] = pair.split('=').map(part => part.trim());
    return name && value !== undefined ? [[name, { type: 'VARIANT', value }]] : [];
  });
  return { ...node, component: set.name, componentKey: set.id, componentProperties: Object.fromEntries(values) };
}

/** The variations of the entries. A section, a page or a component set gives each of its layers. */
function variations(list: Entry[], base: string, set?: VariantSet): Variation[] {
  return list.flatMap(({ document, label }) => {
    if (!HOLDERS.has(document.type)) {
      return [{ document, ...(label === undefined ? {} : { label }), ...(set ? { set } : {}) }];
    }
    const children = (document.children ?? []).filter(c => !isHidden(c)).sort(reading);
    const inner = children.map(child => ({ document: child, ...(label === undefined ? {} : { label: `${label}: ${child.name}` }) }));
    const own = document.type === 'COMPONENT_SET' ? { id: document.id, name: document.name } : undefined;
    return variations(inner, base, own).filter(v => v.document.id !== base);
  });
}

const titleOf = ({ document, label }: Entry): { title?: string } => {
  const title = label ?? meaningful(document.name);
  return title === undefined ? {} : { title };
};

const size = (box: Box): { width: number; height: number } => ({ width: Math.round(box.width), height: Math.round(box.height) });

export function compare(base: Entry, others: Entry[], context: Context): Comparison {
  if (HOLDERS.has(base.document.type)) {
    throw new Error(`the base is one screen, not a ${base.document.type.toLowerCase().replaceAll('_', ' ')}: list its screens with \`underpeel screens\``);
  }
  const root = tree(base.document);
  const side = sideOf(root, context);
  const changes: Change[] = [];
  const screens: Compared[] = [];
  const notRead = new Set<string>();
  const read = (s: Side): void => {
    for (const attribute of [...s.open.values()].flatMap(l => l.attributes)) {
      if (attribute.endsWith(' not read')) notRead.add(attribute.slice(0, -' not read'.length));
    }
  };
  read(side);
  for (const entry of variations(others, base.document.id)) {
    // As the variant of its set that a layer of the base can use.
    const asVariant = tree(entry.set ? variant(entry.document, entry.set) : entry.document);
    const isOne = isPart(asVariant.box, root.box) || (asVariant.component !== root.component && ofComponent(root, asVariant).length > 0);
    const other = isOne ? asVariant : tree(entry.document);
    const found = sideOf(other, context);
    read(found);
    const compared: Compared = { id: other.id, ...titleOf(entry), ...size(other.box), changes: 0 };
    screens.push(compared);
    let own: Change[] = [];
    // A layer with the component of a layer of the base is a part of it, also when it is as large as a screen.
    if (isOne) {
      const { found: layers, reason, guess } = candidates(root, other);
      const parents = new Map(subtree(root).flatMap(p => p.children.map(c => [c.id, p] as const)));
      const path = (n: Node): string => {
        const steps = [nameOf(n)];
        for (let at = parents.get(n.id); at && at !== root; at = parents.get(at.id)) if (isStep(at)) steps.unshift(nameOf(at));
        return steps.join(' > ');
      };
      compared.part = {
        candidates: layers.map(n => ({ id: n.id, path: path(n), spaces: spacesAround(side, n.id) })),
        reason: layers.length ? reason : 'no layer of the base has its component, its name or its structure', guess: layers.length > 0 && guess,
      };
      // With one candidate, the part is compared with the layer that it replaces.
      if (layers.length === 1) own = new Diff(other.id, sideOf(layers[0]!, context), found, false).run();
    } else {
      const otherWidth = Math.abs(other.box.width - root.box.width) > 0.5;
      if (otherWidth) compared.otherWidth = true;
      own = new Diff(other.id, side, found, otherWidth).run();
    }
    compared.changes = own.length;
    changes.push(...own);
  }
  if (!screens.length) throw new Error('nothing to compare with the base');
  return { base: { id: root.id, ...titleOf(base), ...size(root.box) }, screens, changes, notRead: [...notRead] };
}

const said = (text: string): string => quote(oneLine(text));
const titled = ({ id, title, width, height }: Comparison['base']): string =>
  `${id}${title === undefined ? '' : ` ${said(title)}`} ${width}x${height}`;

const MARKS = { change: '~', enters: '+', leaves: '-' } as const;

function changeLines({ kind, id, path, details, props: entry, count }: Change): string[] {
  return [
    `  ${MARKS[kind]} ${path} [${id}]${count ? ` ×${count}` : ''}${details.length ? `: ${details.join('; ')}` : ''}`,
    ...(entry ?? []).map(line => `      ${line}`),
  ];
}

function block(s: Compared, changes: Change[]): string[] {
  const own = changes.filter(c => c.screen === s.id);
  const { part } = s;
  const head = `${titled(s)}:`;
  if (!part) return [`${head} ${own.length ? `${own.length} difference${own.length === 1 ? '' : 's'}` : 'no difference'}`, ...own.flatMap(changeLines)];
  const layers = part.candidates.map(c => `  ${part.candidates.length > 1 ? 'candidate' : 'replaces'} ${c.path} [${c.id}]`
    + `${c.spaces.length ? `, spaces around it: ${c.spaces.join(', ')}` : ''}`);
  const why = `${part.reason}${part.guess ? ' (guess)' : ''}`;
  if (!layers.length) return [`${head} a part, ${why}`];
  if (layers.length > 1) return [`${head} a part with ${layers.length} candidates, ${why}: not chosen`, ...layers];
  return [`${head} a part, ${why}`, ...layers, ...(own.length ? own.flatMap(changeLines) : ['  no difference'])];
}

/** The first line, `+` enters, `-` leaves, `~` changes from the base to the variation. */
export function formatComparison({ base, screens, changes, notRead }: Comparison): string {
  const wider = screens.filter(s => s.otherWidth);
  return [
    `base ${titled(base)}: ${screens.length} compared; base → screen, + enters, - leaves`,
    ...(wider.length ? [`other width: ${wider.length > 3 ? `${wider.length} screens` : wider.map(s => `${s.id} is ${s.width}`).join(', ')}, the base ${base.width}; a size that only follows the width is left out`] : []),
    ...screens.flatMap(s => block(s, changes)),
    ...(notRead.length ? [`not compared, the engine does not read it: ${notRead.map(bare).join(', ')}`] : []),
  ].join('\n');
}
