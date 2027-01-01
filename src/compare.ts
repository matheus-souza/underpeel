/** What changes from a base screen to each variation. Pure. */
import { match, type Layer } from './match.ts';
import { isHidden, measure, withApply, type Spacing } from './measure.ts';
import type { Box, DesignNode, Paint } from './node.ts';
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
  /** Every layer that has this same line, when more than one. */
  ids?: string[];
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
  /** The layers that differ in what no line says. */
  unread?: string[];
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

/** The same number for the same content: a tree is written once, however deep it is. */
type Intern = (content: unknown[]) => string;

function interner(): Intern {
  const known = new Map<string, string>();
  return content => {
    const key = JSON.stringify(content);
    let id = known.get(key);
    if (id === undefined) known.set(key, id = String(known.size));
    return id;
  };
}

function tree(node: DesignNode, intern: Intern): Node {
  const along = node.layoutMode === 'HORIZONTAL' ? ['x', 'y'] as const : ['y', 'x'] as const;
  const children = (node.children ?? []).filter(c => !isHidden(c)).map(c => tree(c, intern))
    .sort((a, b) => a.box[along[0]] - b.box[along[0]] || a.box[along[1]] - b.box[along[1]]);
  return {
    node, id: node.id, type: node.type, box: node.absoluteBoundingBox ?? ORIGIN, children,
    ...(node.type === 'TEXT' ? { text: node.characters ?? '' } : {}),
    ...(node.componentKey === undefined ? {} : { component: node.componentKey }),
    ...(imagesOf(node) === undefined ? {} : { image: imagesOf(node)! }),
    // The name only tells apart layers of the same content, such as two icons whose drawing the engine does not give.
    look: intern([meaningful(node.name), paints(node.fills), paints(node.strokes), paints(node.effects), node.cornerRadius, node.rectangleCornerRadii,
      Object.values(node.componentProperties ?? {}).map(property => property.value), children.map(c => c.look)]),
  };
}

const paints = (list: Paint[] = []): unknown[] => list.filter(p => p.visible !== false)
  .map(({ type, color, opacity, imageRef, offset, radius, spread, gradientStops }) => [type, color, opacity, imageRef, offset, radius, spread, gradientStops]);

function imagesOf(node: DesignNode): string | undefined {
  const refs = (node.fills ?? []).flatMap(p => p.visible !== false && p.type === 'IMAGE' ? [p.imageRef ?? ''] : []);
  return refs.length ? refs.join() : undefined;
}

const subtree = (n: Node): Node[] => [n, ...n.children.flatMap(subtree)];
const textsOf = (n: Node): string[] => subtree(n).flatMap(c => c.text?.trim() ? [c.text.trim()] : []);

/** The longest name in a path, in characters. */
const MAX_NAME = 30;
const short = (text: string): string => {
  const line = oneLine(text);
  return quote(line.length > MAX_NAME ? `${line.slice(0, MAX_NAME)}…` : line);
};

const names = new WeakMap<Node, string>();

/** The name of a layer, made once: each of its siblings asks for it. */
function nameOf(n: Node): string {
  let found = names.get(n);
  if (found === undefined) names.set(n, found = chosenName(n));
  return found;
}

/** What the output calls a layer: its component, its content, its name or its first text. */
function chosenName(n: Node): string {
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
  /** The boxes without paint that held a layer alone, outermost first, by its id: they are not in the tree. */
  wrapped: Map<string, Node[]>;
}

function entries(list: NodeProps[], into: Map<string, NodeProps>): Map<string, NodeProps> {
  for (const l of list) {
    into.set(l.id, l);
    entries(l.children, into);
  }
  return into;
}

/**
 * A frame or a group that shows nothing and holds one layer only wraps it: the layer takes its place, also in the
 * spacings.
 */
function sideOf(root: Node, context: Context): Side {
  const open = entries(props(root.node, context, true, 0, true).nodes, new Map());
  const wrapped = new Map<string, Node[]>();
  const instead = new Map<string, string>();
  const unwrap = (n: Node): Node => {
    let at = n;
    const boxes: Node[] = [];
    while (at.component === undefined && meaningful(at.node.name) === undefined && !open.has(at.id) && at.children.length === 1) {
      boxes.push(at);
      at = at.children[0]!;
    }
    if (at !== n) {
      wrapped.set(at.id, boxes);
      instead.set(n.id, at.id);
    }
    return { ...at, children: at.children.map(unwrap) };
  };
  return {
    root: { ...root, children: root.children.map(unwrap) },
    open,
    closed: entries(props(root.node, context, false, 0, true).nodes, new Map()),
    spacings: measure(root.node).map(s => {
      const to = { ...s.to, id: instead.get(s.to.id) ?? s.to.id };
      return s.kind === 'edge' ? { ...s, to } : { ...s, to, from: { ...s.from, id: instead.get(s.from.id) ?? s.from.id } };
    }),
    wrapped,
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

/** True for a gradient that only follows the size of its layer: as CSS, its angle and its stops change with the box. */
function sameGradient(key: string, a: DesignNode, b: DesignNode): boolean {
  if (key !== 'fill' && key !== 'stroke') return false;
  const list = `${key}s` as const;
  // The engine gives the positions with noise in the last digits.
  const all = (n: DesignNode): string => JSON.stringify([n[list], n.styles?.[key] ?? n.styles?.[list],
    ...(key === 'stroke' ? [n.strokeWeight, n.individualStrokeWeights, n.strokeAlign, n.boundVariables?.['strokeWeight']] : [])],
  (_, value: unknown) => typeof value === 'number' ? Math.round(value * 1000) / 1000 : value);
  return !!a[list]?.some(p => p.type?.startsWith('GRADIENT_')) && all(a) === all(b);
}

const variantsOf = (n: DesignNode): string => JSON.stringify(Object.entries(n.componentProperties ?? {})
  .filter(([, p]) => p.type === 'VARIANT').map(([name, p]) => [name, p.value]).sort());

/**
 * Another component or another variant says it all: what is inside follows from it. A layer that is not a component on
 * one side, such as a detached copy, is still compared inside.
 */
const summarizes = (a: DesignNode, b: DesignNode): boolean =>
  a.component !== undefined && b.component !== undefined && (a.componentKey !== b.componentKey || variantsOf(a) !== variantsOf(b));

/** The colors, images and radius of what is inside a layer: what a variant can hide. */
const insideLook = (n: Node): string => JSON.stringify(subtree(n).slice(1)
  .map(c => JSON.stringify([paints(c.node.fills), paints(c.node.strokes), c.node.cornerRadius, c.node.rectangleCornerRadii])).sort());

const SIDES = ['top', 'right', 'bottom', 'left'] as const;
const PADDING = { top: 'paddingTop', right: 'paddingRight', bottom: 'paddingBottom', left: 'paddingLeft' } as const;
const isAuto = (n: DesignNode): boolean => ['HORIZONTAL', 'VERTICAL', 'GRID'].includes(n.layoutMode ?? '');
const typeOf = (n: Node): string => n.type.toLowerCase().replaceAll('_', ' ');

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
  private readonly matched = new Map<string, { a: Node; b: Node; path: string[]; holder?: { a: Node; b: Node } }>();
  private readonly moved = new Set<string>();
  /** The same layers, by their id in the base. */
  private readonly movedBefore = new Set<string>();
  /** The layers of the base that leave. */
  private readonly left = new Set<string>();
  /** The sides of a container of the variation that a space line says. */
  private readonly said = new Set<string>();
  /** Layers of the variation whose inside is summarized. */
  private readonly closed = new Set<string>();
  private readonly entered = new Map<string, Change>();
  /** The containers of the variation that lost a layer. */
  private readonly lost = new Set<string>();
  /** The layers that differ in what no line says. */
  unread: string[] = [];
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
    this.paddings();
    this.positions();
    this.sizes();
    this.clipping();
    this.unread = this.lock();
    const distinct = new Map<string, Change>();
    for (const one of this.changes) {
      const key = JSON.stringify([one.kind, one.path, one.details, one.props?.map(l => l.replace(/^ *\S+/, ''))]);
      const same = distinct.get(key);
      if (same) same.ids = [...same.ids ?? [same.id], one.id];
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
  private pair(a: Node, b: Node, path: string[], below: string[], follows: boolean, explained: string[], holder?: { a: Node; b: Node }): void {
    const x = this.a.open.get(a.id), y = this.b.open.get(b.id);
    this.matched.set(b.id, { a, b, path, ...(holder ? { holder } : {}) });
    const details: string[] = [];
    const summary = summarizes(a.node, b.node);
    if (a.node.componentKey !== b.node.componentKey) {
      const named = (n: Node): string => n.node.component ? quote(oneLine(n.node.component)) : 'none';
      details.push(`component ${named(a)} → ${named(b)}`);
    } else if (a.type !== b.type && ![a.type, b.type].every(t => t === 'INSTANCE' || t === 'COMPONENT')) {
      details.push(`type ${typeOf(a)} → ${typeOf(b)}`);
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
    // A weight, a family or a slant says its own line: another style name alone is another font, such as a condensed one.
    const [s, t] = [a.node.style, b.node.style];
    if (s && t && s.fontStyle !== t.fontStyle && s.fontWeight === t.fontWeight && s.fontFamily === t.fontFamily && s.italic === t.italic) {
      details.push(`font style ${oneLine(s.fontStyle ?? 'none')} → ${oneLine(t.fontStyle ?? 'none')}`);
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
    details.push(...attributeChanges(x?.attributes ?? [], y?.attributes ?? [],
      key => (key === 'w' && followsWidth) || still(key) || unsized(key) || sameGradient(key, a.node, b.node)));
    const spans = (l?: NodeProps): string => ((l?.spans as string[] | undefined) ?? []).join('; ');
    if (spans(x) !== spans(y)) details.push(`runs ${spans(x) || 'none'} → ${spans(y) || 'none'}`);
    if (a.image !== b.image && a.image !== undefined && b.image !== undefined) details.push('another image');
    const notes = (l?: NodeProps): string[] => l?.notes ?? [];
    details.push(...without(notes(y), notes(x)).map(n => `new ${n}`), ...without(notes(x), notes(y)).map(n => `no longer ${n}`));
    if (summary) {
      this.closed.add(b.id);
      // The properties said some of the texts already.
      const given = (l?: NodeProps): string[] => (l?.properties ?? []).flatMap(p => p.text ? [oneLine(p.value as string)] : []);
      const before = without(textsOf(a).map(oneLine), given(x)), after = without(textsOf(b).map(oneLine), given(y));
      const gone = without(before, after), come = without(after, before);
      if (gone.length || come.length) details.push(`texts inside ${listed(gone)} → ${listed(come)}`);
      if (insideLook(a) !== insideLook(b)) details.push('inside not compared: props');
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
      this.pair(x, y, own, isStep(y) ? own : path, follows, explained, { a, b });
    }
    this.stacking(a, b, path, found.pairs);
    const placeOf = (n: Node, parent: Node): string => `${Math.round(n.box.x - parent.box.x)} ${Math.round(n.box.y - parent.box.y)}`;
    for (const moved of found.moved) {
      // A layer in the same place only changed its stacking order.
      const before = found.pairs.find(([, y]) => y === moved)![0];
      if (placeOf(before, a) === placeOf(moved, b)) continue;
      this.moved.add(moved.id);
      this.movedBefore.add(before.id);
      const index = two.indexOf(moved);
      const place = index === 0 ? `now before ${among(two[1]!, two)}` : `now after ${among(two[index - 1]!, two)}`;
      this.add('change', moved.id, [...path, among(moved, two)], [`moved: ${place}`]);
    }
    for (const n of found.added) {
      const at = two.indexOf(n);
      const place = two.length === 1 ? [] : [at === 0 ? `before ${among(two[1]!, two)}` : `after ${among(two[at - 1]!, two)}`];
      const line = this.add('enters', n.id, [...path, among(n, two)], place);
      const entry = (c: Node): string[] => {
        // A layer inside an instance has no line of its own with the instances closed.
        const l = this.b.closed.get(c.id) ?? this.b.open.get(c.id);
        return l ? lines(l, '') : c.children.flatMap(entry);
      };
      line.props = entry(n);
      this.entered.set(n.id, line);
    }
    for (const n of found.removed) {
      this.left.add(n.id);
      this.lost.add(b.id);
      this.add('leaves', n.id, [...path, among(n, one)], []);
    }
  }

  /** Two layers that cover each other and are now the other way round. */
  private stacking(a: Node, b: Node, path: string[], pairs: [Node, Node][]): void {
    const order = (holder: Node): Map<DesignNode, number> => new Map(holder.node.children?.map((n, i) => [n, i]));
    const [inA, inB] = [order(a), order(b)];
    const covers = (one: Box, two: Box): boolean => Math.min(one.x + one.width, two.x + two.width) > Math.max(one.x, two.x)
      && Math.min(one.y + one.height, two.y + two.height) > Math.max(one.y, two.y);
    for (const [x, y] of pairs) {
      for (const [other, now] of pairs) {
        // Most siblings cover nothing: that is asked first.
        if (!covers(y.box, now.box)) continue;
        if (inA.get(x.node)! > inA.get(other.node)! && inB.get(y.node)! < inB.get(now.node)!) {
          this.add('change', y.id, [...path, among(y, b.children)], [`layer order: now below ${among(now, b.children)}`]);
        }
      }
    }
  }

  /** The value to write between the boxes. */
  private static space(s: Spacing): number {
    return Math.round((withApply(s).apply ?? s.visual) * 10) / 10 + 0;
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
          if (this.entered.has(id)) around.set(id, [...around.get(id) ?? [], `space ${side} ${Diff.space(s)}`]);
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
        // The place of the layer says it.
        if (s.position !== undefined && old.kind === 'edge' && old.to.id === to && old.toInset.total === s.toInset.total) continue;
        label = `space ${s.side}`;
      } else {
        const from = this.matched.get(s.from.id), to = this.matched.get(s.to.id);
        if (!from || !to) continue;
        label = `space ${this.nameIn(s.from.id)} → ${this.nameIn(s.to.id)}`;
        const pairs = before.filter(o => o.kind === 'pair' && o.lines === s.lines && o.from.id === from.a.id && o.to.id === to.a.id);
        old = pairs.find(o => o.kind === 'pair' && o.axis === s.axis) ?? pairs[0];
        // Two layers that are new neighbors are news only with a space that the container did not have.
        if (!old) {
          if (!before.some(o => o.kind === 'pair' && Diff.space(o) === now)) {
            report(s.container.id, container.path, label, `now ${now}`);
          }
          continue;
        }
        // Size or alignment sets these two: the layout says it.
        if (old.kind === 'pair' && old.gapSource === 'auto' && s.gapSource === 'auto') continue;
      }
      const then = Diff.space(old);
      if (then === now) continue;
      this.said.add(s.kind === 'edge' ? `${s.container.id} ${s.side}` : `${s.axis} ${s.to.id}`);
      report(s.container.id, container.path, label, `${then} → ${now}`);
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

  /** The declared padding of a container that is on both sides, when no space line says it. */
  private paddings(): void {
    for (const { a, b, path } of this.matched.values()) {
      if (this.closed.has(b.id) || !isAuto(a.node) || !isAuto(b.node)) continue;
      const details = SIDES.flatMap(side => {
        const then = Math.round((a.node[PADDING[side]] ?? 0) * 10) / 10, now = Math.round((b.node[PADDING[side]] ?? 0) * 10) / 10;
        return then === now || this.said.has(`${b.id} ${side}`) ? [] : [`padding ${side}: ${then} → ${now}`];
      });
      // A gap that no space line says, such as between layers that cover each other.
      const [then, now] = [a.node.itemSpacing ?? 0, b.node.itemSpacing ?? 0];
      const spaced = this.changes.some(c => c.id === b.id && c.details.some(d => d.startsWith('space ')));
      const spread = [a, b].some(n => n.node.primaryAxisAlignItems === 'SPACE_BETWEEN' || n.children.length < 2);
      if (then !== now && !spaced && !spread) details.push(`item spacing: ${Math.round(then * 10) / 10} → ${Math.round(now * 10) / 10}`);
      if (details.length) this.addTo(b.id, path, details);
    }
  }

  /** Adds to the line of a layer, or starts one. */
  private addTo(id: string, path: string[], details: string[]): void {
    const line = this.changes.find(c => c.kind === 'change' && c.id === id);
    if (line) line.details.push(...details);
    else this.add('change', id, path, details);
  }

  /**
   * A move that no space says. In Auto Layout, the padding, the alignment and the gaps say where a layer is. Without it,
   * placed by position, or wrapped in another box, the distance to the top left of the container can be the only sign.
   * A neighbor before the layer on the same axis explains it: its gap or its own move is said.
   */
  private positions(): void {
    const before = (side: Side): { real: Map<string, string>; previous: Map<string, string[]> } => {
      const previous = new Map<string, string[]>();
      for (const s of side.spacings) {
        if (s.kind === 'pair') previous.set(`${s.axis} ${s.to.id}`, [...previous.get(`${s.axis} ${s.to.id}`) ?? [], s.from.id]);
      }
      return { previous, real: new Map(subtree(side.root).flatMap(p => p.children.map(c => [c.id, p.id] as const))) };
    };
    const one = before(this.a), two = before(this.b);
    for (const { a: x, b: y, path, holder } of this.matched.values()) {
      if (!holder || this.closed.has(holder.b.id)) continue;
      // In Auto Layout, the line of the new order says where the layer is.
      if (this.moved.has(y.id) && isAuto(holder.b.node)) continue;
      const [boxA, boxB] = [this.a.wrapped.get(x.id)?.[0], this.b.wrapped.get(y.id)?.[0]];
      // A box that wraps the layer is what its container places.
      const absolute = (boxB ?? y).node.layoutPositioning === 'ABSOLUTE';
      const rewrapped = one.real.get(x.id) !== holder.a.id || two.real.get(y.id) !== holder.b.id || !boxA !== !boxB;
      // Or the layer moved inside its box.
      const shifted = !!boxA && !!boxB && (['x', 'y'] as const)
        .some(axis => Math.round(x.box[axis] - boxA.box[axis]) !== Math.round(y.box[axis] - boxB.box[axis]));
      if (isAuto(holder.b.node) && !absolute && !rewrapped && !shifted) continue;
      const details = (['x', 'y'] as const).flatMap(axis => {
        const length = axis === 'x' ? 'width' : 'height';
        const then = Math.round(x.box[axis] - holder.a.box[axis]), now = Math.round(y.box[axis] - holder.b.box[axis]);
        if (then === now) return [];
        // A layer at the same distance from the far edge follows a container that changed its size.
        const end = (n: Node, parent: Node): number => parent.box[axis] + parent.box[length] - n.box[axis] - n.box[length];
        if (Math.abs(holder.a.box[length] - holder.b.box[length]) > 1 && Math.abs(end(x, holder.a) - end(y, holder.b)) <= 1) return [];
        const was = one.previous.get(`${axis} ${x.id}`) ?? [];
        const is = two.previous.get(`${axis} ${y.id}`) ?? [];
        // What leaves, enters or changes its place moves what comes after it: its own line says so. A layer that was
        // already before this one explains it with the same distance between the two, or with the line of their space.
        const gap = (n: Node, previous: Node): number => Math.round(n.box[axis] - previous.box[axis] - previous.box[length]);
        const along = (id: string): boolean => {
          const found = this.matched.get(id);
          return !!found && was.includes(found.a.id) && (this.said.has(`${axis} ${y.id}`) || gap(y, found.b) === gap(x, found.a));
        };
        const explained = !absolute && (was.some(id => this.left.has(id) || this.movedBefore.has(id))
          || is.some(id => this.entered.has(id) || this.moved.has(id) || along(id)));
        return explained ? [] : [`${axis === 'x' ? 'left' : 'top'} ${then} → ${now}`];
      });
      if (details.length) this.addTo(y.id, path, details);
    }
  }

  /**
   * The size of a layer, when no line says it and nothing inside or around it explains it: a layer that hugs follows
   * what is inside, and one that fills follows its container and its siblings.
   */
  private sizes(): void {
    const shaping = new Set([...this.lost, ...this.changes
      .flatMap(c => c.kind === 'enters' || c.details.some(d => !PAINT_ONLY.test(d)) ? [c.id] : [])]);
    const own = new Map(this.changes.flatMap(c => c.kind === 'change' ? [[c.id, c] as const] : []));
    // Each layer is asked once for each of its siblings: its answer is kept.
    const known = new Map<Node, boolean>();
    const changed = (n: Node): boolean => {
      let found = known.get(n);
      if (found === undefined) known.set(n, found = shaping.has(n.id) || n.children.some(changed));
      return found;
    };
    const visit = (n: Node): boolean => {
      let inside = false;
      for (const child of n.children) inside = visit(child) || inside;
      return this.size(n.id, own.get(n.id), inside || shaping.has(n.id), shaping, changed) || inside || shaping.has(n.id);
    };
    visit(this.b.root);
  }

  /** Adds the size line of one layer, and says if it did. */
  private size(id: string, line: Change | undefined, inside: boolean, shaping: Set<string>, changed: (n: Node) => boolean): boolean {
    const found = this.matched.get(id);
    if (!found?.holder) return false;
    const { a, b, path, holder } = found;
    if (summarizes(a.node, b.node)) return this.boxSize(id, inside, changed);
    const said = line?.details ?? [];
    const declared = (n: DesignNode): string => JSON.stringify([n.layoutMode, n.itemSpacing, ...SIDES.map(side => n[PADDING[side]])]);
    const around = (): boolean => declared(holder.a.node) !== declared(holder.b.node) || holder.b.children.some(s => s !== b && changed(s));
    // In a screen of another width, a text wraps in other lines: its height follows the width.
    const wraps = this.otherWidth && b.type === 'TEXT' && Math.abs(b.box.width - a.box.width) > 0.5;
    const details = (['width', 'height'] as const).flatMap(length => {
      const key = length[0]!;
      const then = Math.round(a.box[length]), now = Math.round(b.box[length]);
      if (then === now || (wraps && length === 'height') || said.some(d => d.startsWith(`${key} `))) return [];
      const holds = holder.b.box[length] - holder.a.box[length];
      if (length === 'width' && this.otherWidth && Math.abs(b.box.width - a.box.width - holds) <= 1) return [];
      const sizing = length === 'width' ? b.node.layoutSizingHorizontal : b.node.layoutSizingVertical;
      if (inside && (sizing === 'HUG' || b.type === 'GROUP' || b.type === 'TEXT')) return [];
      if (sizing === 'FILL' && (Math.abs(holds) > 0.5 || around())) return [];
      return [`${key} ${then} → ${now}`];
    });
    if (details.length) this.addTo(id, path, details);
    const grew = details.length > 0 || (wraps && a.box.height !== b.box.height);
    return this.boxSize(id, inside || grew, changed) || grew;
  }

  /** The size of the boxes around a layer that show nothing: they are no layers, and they still move what is after them. */
  private boxSize(id: string, inside: boolean, changed: (n: Node) => boolean): boolean {
    const { a, b, path, holder } = this.matched.get(id)!;
    const boxesA = this.a.wrapped.get(a.id) ?? [], boxesB = this.b.wrapped.get(b.id) ?? [];
    // A box on one side only is said by the place of the layer.
    if (boxesA.length !== boxesB.length) return false;
    const details = boxesB.flatMap((box, i) => (['width', 'height'] as const).flatMap(length => {
      const then = Math.round(boxesA[i]!.box[length]), now = Math.round(box.box[length]);
      if (then === now) return [];
      const holds = (i ? boxesB[i - 1]! : holder!.b).box[length] - (i ? boxesA[i - 1]! : holder!.a).box[length];
      if (length === 'width' && this.otherWidth && Math.abs(box.box.width - boxesA[i]!.box.width - holds) <= 1) return [];
      const sizing = length === 'width' ? box.node.layoutSizingHorizontal : box.node.layoutSizingVertical;
      if (inside && (sizing === 'HUG' || box.type === 'GROUP')) return [];
      if (sizing === 'FILL' && (Math.abs(holds) > 0.5 || holder!.b.children.some(s => s !== b && changed(s)))) return [];
      return [`box ${length[0]!} ${then} → ${now}`];
    }));
    if (details.length) this.addTo(id, path, details);
    return details.length > 0;
  }

  /** A layer that now cuts something off, or no longer does, also without a line in `props`. */
  private clipping(): void {
    for (const [id, { a, b, path }] of this.matched) {
      if (cuts(a) === cuts(b) || this.changes.some(c => c.id === id && c.details.some(d => d.endsWith(' clips')))) continue;
      this.addTo(id, path, [cuts(b) ? 'now clips' : 'no longer clips']);
    }
  }

  /**
   * The matched layers that differ in what no line says. A layer with a line is checked only for what lines do not say
   * at all. Places and sizes are not here: the lines of the spaces, the places and the sizes say them.
   */
  private lock(): string[] {
    const lined = new Set(this.changes.flatMap(c => c.kind === 'change' ? [c.id] : []));
    return [...this.matched].flatMap(([id, { a, b, holder }]) => {
      if (summarizes(a.node, b.node)) return [];
      const [boxesA, boxesB] = [this.a.wrapped.get(a.id) ?? [], this.b.wrapped.get(b.id) ?? []];
      const sameType = [a.type, b.type].every(t => t === 'INSTANCE' || t === 'COMPONENT');
      const skip = (key: string): boolean => (!holder && OF_ROOT.has(key)) || (sameType && key === 'type') || (lined.has(id) && BY_LINES.has(key));
      // Boxes that are on one side only are said by the move of the layer.
      const all = (n: Node, boxes: Node[]): string =>
        JSON.stringify([n, ...(boxesA.length === boxesB.length ? boxes : [])].map(one => seenOf(one, skip)));
      return all(a, boxesA) === all(b, boxesB) ? [] : [id];
    });
  }
}

/** What a line says of a layer that does not change the size of what holds it. */
const PAINT_ONLY = /^(fill |stroke |radius |effect|opacity |blend |colors |another image|inside not compared|layer order|moved:|left |top |new |no longer |now clips)/;

/**
 * All that the engine gives of a layer and that a person sees, without ids, names, places and sizes.
 */
const UNSEEN = new Set(['id', 'name', 'children', 'absoluteBoundingBox', 'absoluteRenderBounds', 'componentId', 'componentKey', '_figlens',
  'constraints', 'componentPropertyDefinitions', 'boundVariables', 'styles', 'primaryAxisSizingMode', 'counterAxisSizingMode',
  'layoutAlign', 'layoutGrow', 'clipsContent']);

/** What says how the root sits in what holds it, and what it is called: the lines say what of it matters. */
const OF_ROOT = new Set(['type', 'component', 'componentProperties', 'layoutSizingHorizontal', 'layoutSizingVertical', 'layoutPositioning']);

/** What a line says when it differs. `style.` is each key of the typography. */
const BY_LINES = new Set(['type', 'component', 'componentProperties', 'characters', 'characterStyleOverrides', 'styleOverrideTable', 'lineTypes',
  'fills', 'strokes', 'strokeWeight', 'individualStrokeWeights', 'strokeAlign', 'effects', 'cornerRadius', 'rectangleCornerRadii', 'opacity',
  'blendMode', 'rotation', 'layoutMode', 'layoutWrap', 'layoutPositioning', 'layoutSizingHorizontal', 'layoutSizingVertical', 'itemSpacing',
  'primaryAxisAlignItems', 'counterAxisAlignItems', 'counterAxisAlignContent', 'counterAxisSpacing', 'paddingTop', 'paddingRight',
  'paddingBottom', 'paddingLeft', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight', 'gridColumnCount', 'gridRowCount', 'annotations', 'devStatus',
  ...['fontFamily', 'fontWeight', 'fontSize', 'italic', 'fontStyle', 'lineHeightPx', 'lineHeightUnit', 'letterSpacing', 'paragraphSpacing',
    'paragraphIndent', 'textDecoration', 'textCase', 'textAlignHorizontal', 'textAlignVertical', 'textTruncation', 'maxLines', 'hyperlink',
    'opentypeFlags', 'fills'].map(key => `style.${key}`)]);

/** A layer that clips cuts something only when something passes its box. */
const cuts = (n: Node): boolean => n.node.clipsContent === true && subtree(n).some(c => c.box.x < n.box.x - 0.5 || c.box.y < n.box.y - 0.5
  || c.box.x + c.box.width > n.box.x + n.box.width + 0.5 || c.box.y + c.box.height > n.box.y + n.box.height + 0.5);

/** The properties of one layer that show, but for those that `skip` names. */
function seenOf(n: Node, skip: (key: string) => boolean): unknown[] {
  const { style, ...node } = n.node;
  const stroked = !!node.strokes?.some(p => p.visible !== false);
  const seen = [...Object.entries(node), ...Object.entries(style ?? {}).map(([key, value]): [string, unknown] => [`style.${key}`, value])]
    .flatMap(([key, value]): [string, unknown][] => {
      if (UNSEEN.has(key) || skip(key) || (!stroked && ['strokeWeight', 'strokeAlign', 'individualStrokeWeights'].includes(key))) return [];
      if (key === 'fills' || key === 'strokes' || key === 'effects') {
        const shown = (value as Paint[]).filter(p => p.visible !== false);
        return shown.length ? [[key, shown]] : [];
      }
      // Component properties of the file end with `#` and an id.
      return [[key, key === 'componentProperties'
        ? Object.entries(value as object).map(([name, p]) => [name.replace(/#[\d:]+$/, ''), p]) : value]];
    });
  return seen.sort(([a], [b]) => a.localeCompare(b));
}

function ownOf(n: Node, root: Node, anyWidth: boolean): string {
  const place = [n.box.x - root.box.x, n.box.y - root.box.y, ...(anyWidth ? [] : [n.box.width]), n.box.height];
  return JSON.stringify([seenOf(n, key => n === root && OF_ROOT.has(key)), place.map(Math.round)], (key, value: unknown) => {
    if (key === 'boundVariables') return undefined;
    return typeof value === 'number' ? Math.round(value * 100) / 100 : value;
  });
}

/** The layers that make two trees differ, or none when they are equal. */
function differing(a: Node, b: Node, anyWidth: boolean, intern: Intern): string[] {
  // The children in the order of painting.
  const painted = (n: Node): Node[] => [...n.children].sort((x, y) => n.node.children!.indexOf(x.node) - n.node.children!.indexOf(y.node));
  const all = (n: Node, root: Node): string => intern([ownOf(n, root, anyWidth), painted(n).map(c => all(c, root))]);
  if (all(a, a) === all(b, b)) return [];
  const extra = (from: Node, to: Node): string[] => {
    const left = new Map<string, number>();
    for (const n of subtree(to)) {
      const key = ownOf(n, to, anyWidth);
      left.set(key, (left.get(key) ?? 0) + 1);
    }
    return subtree(from).flatMap(n => {
      const key = ownOf(n, from, anyWidth), times = left.get(key) ?? 0;
      left.set(key, times - 1);
      return times > 0 ? [] : [n.id];
    });
  };
  const found = extra(b, a).length ? extra(b, a) : extra(a, b);
  // Equal layers in another tree: the screen says it.
  return found.length ? found : [b.id];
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

/** `no difference` is only for two equal trees: else the answer says which layers it did not read. */
function unread(compared: Compared, diff: Diff, own: Change[], a: Node, b: Node, anyWidth: boolean, intern: Intern): void {
  const found = diff.unread.length || own.length ? diff.unread : differing(a, b, anyWidth, intern);
  if (found.length) compared.unread = found;
}

const size = (box: Box): { width: number; height: number } => ({ width: Math.round(box.width), height: Math.round(box.height) });

export function compare(base: Entry, others: Entry[], context: Context): Comparison {
  if (HOLDERS.has(base.document.type)) {
    throw new Error(`the base is one screen, not a ${base.document.type.toLowerCase().replaceAll('_', ' ')}: list its screens with \`underpeel screens\``);
  }
  const intern = interner();
  const root = tree(base.document, intern);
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
  const distinct = new Map(variations(others, base.document.id).map(v => [v.document.id, v]));
  for (const entry of distinct.values()) {
    // As the variant of its set that a layer of the base can use.
    const asVariant = tree(entry.set ? variant(entry.document, entry.set) : entry.document, intern);
    const isOne = isPart(asVariant.box, root.box) || (asVariant.component !== root.component && ofComponent(root, asVariant).length > 0);
    const other = isOne ? asVariant : tree(entry.document, intern);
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
      if (layers.length === 1) {
        const diff = new Diff(other.id, sideOf(layers[0]!, context), found, false);
        own = diff.run();
        unread(compared, diff, own, layers[0]!, other, false, intern);
      }
    } else {
      const otherWidth = Math.abs(other.box.width - root.box.width) > 0.5;
      if (otherWidth) compared.otherWidth = true;
      const diff = new Diff(other.id, side, found, otherWidth);
      own = diff.run();
      unread(compared, diff, own, root, other, otherWidth, intern);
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

/** The most ids on one line. */
const PER_LINE = 8;

function changeLines({ kind, id, path, details, props: entry, ids }: Change): string[] {
  const all = ids ?? [id];
  const groups = Array.from({ length: Math.ceil(all.length / PER_LINE) }, (_, i) => all.slice(i * PER_LINE, (i + 1) * PER_LINE).join(' '));
  return [
    `  ${MARKS[kind]} ${path} [${groups[0]}]${ids ? ` ×${ids.length}` : ''}${details.length ? `: ${details.join('; ')}` : ''}`,
    ...groups.slice(1).map(group => `      also [${group}]`),
    ...(entry ?? []).map(line => `      ${line}`),
  ];
}

/** What the lines of a variation do not say. */
function nothing({ unread: found }: Compared): string {
  if (!found) return 'no difference';
  return `differs in what compare does not read: ${found.slice(0, 3).join(' ')}${found.length > 3 ? ` +${found.length - 3}` : ''}`;
}

function block(s: Compared, changes: Change[]): string[] {
  const own = changes.filter(c => c.screen === s.id);
  const { part } = s;
  const written = own.length ? [...own.flatMap(changeLines), ...(s.unread ? [`  ${nothing(s)}`] : [])] : [];
  const head = `${titled(s)}:`;
  if (!part) return [`${head} ${own.length ? `${own.length} difference${own.length === 1 ? '' : 's'}` : nothing(s)}`, ...written];
  const layers = part.candidates.map(c => `  ${part.candidates.length > 1 ? 'candidate' : 'replaces'} ${c.path} [${c.id}]`
    + `${c.spaces.length ? `, spaces around it: ${c.spaces.join(', ')}` : ''}`);
  const why = `${part.reason}${part.guess ? ' (guess)' : ''}`;
  if (!layers.length) return [`${head} a part, ${why}`];
  if (layers.length > 1) return [`${head} a part with ${layers.length} candidates, ${why}: not chosen`, ...layers];
  return [`${head} a part, ${why}`, ...layers, ...(own.length ? written : [`  ${nothing(s)}`])];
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
