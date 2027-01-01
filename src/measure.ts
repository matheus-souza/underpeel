import type { Box, DesignNode, Paint } from './node.ts';

export type Side = 'top' | 'right' | 'bottom' | 'left';

/** Space between a node's box and the first thing a person sees inside it, on one side. */
export interface Inset {
  total: number;
  /**
   * The padding that the design declares and that fits in its box. The rest of `total` is free space: negative when
   * content overflows.
   */
  padding: number;
  /** The part of `padding` inside the box of the outermost component on this side. `name` is its layer. */
  component?: { name: string; padding: number };
  /** Set when a declared padding does not fit: the size of a box sets the distance, not the padding. */
  squeezed?: true;
  /** Set when the box of the component on this side is not just its padding around the content: its size counts. */
  sized?: true;
}

export interface PairSpacing {
  kind: 'pair';
  container: { id: string; name: string };
  axis: 'x' | 'y';
  from: { id: string; name: string };
  to: { id: string; name: string };
  visual: number;
  gap: number;
  fromInset: Inset;
  toInset: Inset;
  /**
   * `declared`: the boxes are apart by the spacing the container declares. `auto`: size or alignment sets the
   * distance. `derived`: there is no auto layout, so the design declares nothing.
   */
  gapSource: 'declared' | 'auto' | 'derived';
  /** Set when `gap` separates two lines of a wrapped container. `from` and `to` are the nodes that reach closest. */
  lines?: true;
}

export interface EdgeSpacing {
  kind: 'edge';
  container: { id: string; name: string };
  side: Side;
  to: { id: string; name: string };
  visual: number;
  /** Space between the container's box and the child's box. */
  outer: number;
  /** Padding the container declares on this side that fits in `outer`. The rest of `outer` is free space. */
  outerPadding: number;
  /** As `Inset.squeezed`, for the padding of the container. */
  outerSqueezed?: true;
  /**
   * Set when the child is placed by position (`layoutPositioning: ABSOLUTE`): the distance between the two boxes,
   * which the design declares. It is all of `outer`, so `outerPadding` is 0.
   */
  position?: number;
  toInset: Inset;
}

export type Spacing = PairSpacing | EdgeSpacing;

/**
 * A spacing without a profile. It can have `apply`, but never the fields that only a profile gives. With padding
 * inside a component, `apply` goes between the boxes, and `applyWithoutBoxes` is for code that has no such box.
 */
export type Unprofiled = Spacing & { apply?: number; applyWithoutBoxes?: number; discounts?: never; conflict?: never };

/** The part of `outer` that the design does not declare. */
export const outerFree = (s: EdgeSpacing): number => s.outer - s.outerPadding - (s.position ?? 0);

/** A component on the way to a painted node. `name` is null when the file does not identify it. */
export interface Step {
  name: string | null;
  layer: string;
  /** Set when the box of this component is squeezed on the side: the padding that fits, the most a discount takes. */
  limit?: number;
}
/**
 * One side of a spacing that touches a child. Each path has the components from that child to a first painted
 * node, from the outside in. There is more than one path when several nodes are equally close.
 */
export interface Neighbor { side: Side; paths: Step[][] }
/** The neighbors of each spacing: two for a pair, one for an edge. */
export type Chains = Map<Spacing, Neighbor[]>;
/** The painted nodes that limit each spacing: the two sides of a pair, or the child of an edge. */
export type Ends = Map<Spacing, DesignNode[][]>;

const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left'];
const PADDING = { top: 'paddingTop', right: 'paddingRight', bottom: 'paddingBottom', left: 'paddingLeft' } as const;
const SHAPES = new Set(['TEXT', 'VECTOR', 'ELLIPSE', 'RECTANGLE', 'LINE', 'STAR', 'REGULAR_POLYGON', 'BOOLEAN_OPERATION']);
/** Shapes that only draw. A rectangle is not here: it also works as a tile, a card or a placeholder. */
const ARTWORK = new Set(['VECTOR', 'BOOLEAN_OPERATION', 'ELLIPSE', 'LINE', 'STAR', 'REGULAR_POLYGON']);
/** Artwork of its own form: an ellipse or a line alone is a dot or a divider. */
const DRAWN = new Set(['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'REGULAR_POLYGON']);
/** Nodes without auto layout whose children are interface. Boards of the editor and shape operands are not. */
const FREE_CONTAINERS = new Set(['FRAME', 'GROUP', 'INSTANCE', 'COMPONENT']);
const TOLERANCE = 0.5;
/** The longest side of the box of an icon. In a larger box, shapes are a picture or a screen, and the box is no news. */
const MAX_ICON = 96;

const round = (n: number): number => Math.round(n * 100) / 100 + 0;
const ref = (n: DesignNode) => ({ id: n.id, name: n.name });
const shows = (paints?: Paint[]): boolean => (paints ?? []).some(p => p.visible !== false && (p.opacity ?? 1) > 0);
export const isHidden = (n: DesignNode): boolean => n.visible === false || n.opacity === 0;

/** A painted node has something a person sees at its own box: a fill, a stroke, an effect or content. */
export function isPainted(n: DesignNode): boolean {
  return SHAPES.has(n.type) || shows(n.fills) || (shows(n.strokes) && (n.strokeWeight ?? 0) > 0) || shows(n.effects);
}

/**
 * True for a shape that paints nothing. A style without its values, or a shape without the two lists, is not known: it
 * counts as painted.
 */
function isBlank(n: DesignNode): boolean {
  if (!SHAPES.has(n.type) || n.type === 'TEXT' || !n.fills || !n.strokes) return false;
  return ![n.fills, n.strokes, n.effects].some(shows) && !Object.keys(n.styles ?? {}).some(kind => /^(fill|stroke|effect)s?$/.test(kind));
}

/** Distance from the outer box to the inner box on one side. Positive means the inner box is inside. */
function distance(outer: Box, inner: Box, side: Side): number {
  switch (side) {
    case 'top': return inner.y - outer.y;
    case 'left': return inner.x - outer.x;
    case 'bottom': return outer.y + outer.height - inner.y - inner.height;
    case 'right': return outer.x + outer.width - inner.x - inner.width;
  }
}

type Axis = 'x' | 'y';
const across = (axis: Axis): Axis => axis === 'x' ? 'y' : 'x';
const sidesOf = (axis: Axis): [end: Side, start: Side] => axis === 'y' ? ['bottom', 'top'] : ['right', 'left'];
const boxOf = (n: DesignNode): Box => n.absoluteBoundingBox!;
const startOf = (b: Box, axis: Axis): number => b[axis];
const endOf = (b: Box, axis: Axis): number => b[axis] + (axis === 'x' ? b.width : b.height);
const overlap = (a: Box, b: Box, axis: Axis): number =>
  Math.min(endOf(a, axis), endOf(b, axis)) - Math.max(startOf(a, axis), startOf(b, axis));
const byStart = (axis: Axis) => (a: DesignNode, b: DesignNode): number => startOf(boxOf(a), axis) - startOf(boxOf(b), axis);

function union(boxes: Box[]): Box {
  const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y));
  return { x, y, width: Math.max(...boxes.map(b => endOf(b, 'x'))) - x, height: Math.max(...boxes.map(b => endOf(b, 'y'))) - y };
}

/** The lines of a wrapped container: children that overlap across the main axis. Found by position, not by stored order. */
function linesOf(children: DesignNode[], main: Axis): { box: Box; nodes: DesignNode[] }[] {
  const cross = across(main);
  const lines: { box: Box; nodes: DesignNode[] }[] = [];
  for (const child of [...children].sort(byStart(cross))) {
    const line = lines.at(-1);
    if (line && startOf(boxOf(child), cross) < endOf(line.box, cross) - TOLERANCE) {
      line.nodes.push(child);
      line.box = union([line.box, boxOf(child)]);
    } else lines.push({ box: boxOf(child), nodes: [child] });
  }
  for (const line of lines) line.nodes.sort(byStart(main));
  return lines;
}

const contains = (outer: Box, inner: Box): boolean => SIDES.every(s => distance(outer, inner, s) >= -TOLERANCE);

/**
 * Neighbors along one axis: they overlap on the other axis, not on this one, and no sibling is in the space
 * between them. A sibling that covers both is a background, not something in between.
 */
function neighbors(children: DesignNode[], axis: Axis): [DesignNode, DesignNode][] {
  const cross = across(axis);
  const sorted = [...children].sort(byStart(axis));
  const out: [DesignNode, DesignNode][] = [];
  sorted.forEach((from, i) => {
    for (const to of sorted.slice(i + 1)) {
      const a = boxOf(from), b = boxOf(to);
      if (overlap(a, b, cross) <= TOLERANCE || startOf(b, axis) - endOf(a, axis) < -TOLERANCE) continue;
      const blocked = sorted.some(other => {
        if (other === from || other === to) return false;
        const c = boxOf(other);
        return Math.min(endOf(c, axis), startOf(b, axis)) - Math.max(startOf(c, axis), endOf(a, axis)) > TOLERANCE
          && Math.min(endOf(c, cross), endOf(a, cross), endOf(b, cross))
            - Math.max(startOf(c, cross), startOf(a, cross), startOf(b, cross)) > TOLERANCE
          && !(contains(c, a) && contains(c, b));
      });
      if (!blocked) out.push([from, to]);
    }
  });
  return out;
}

/** A drawing (icon, logo, illustration) is made of shapes only. The distances inside it are artwork, not spacing. */
function isDrawing(n: DesignNode): boolean {
  let artwork = false;
  const onlyShapes = (node: DesignNode): boolean => {
    if (isHidden(node)) return true;
    if (ARTWORK.has(node.type)) return artwork = true;
    if (node.type === 'RECTANGLE') return true;
    // Only a group belongs to the drawing. A frame or an instance inside is an item with its own spacing.
    return node.type === 'GROUP' && !!node.children?.length && node.children.every(onlyShapes);
  };
  if (!n.children?.length || !n.children.every(onlyShapes) || !artwork) return false;
  // An icon with a box of its own, beside a picture or another icon, is one of several things.
  const shown = n.children.filter(c => !isHidden(c) && !isBlank(c));
  return shown.length < 2 || !shown.some(isWhole);
}

/** The shapes inside a node that show. */
const shapesIn = (n: DesignNode): DesignNode[] => (n.children ?? []).flatMap(c =>
  isHidden(c) || !c.absoluteBoundingBox ? [] : SHAPES.has(c.type) ? [c] : shapesIn(c));

/** A shape that paints nothing, or a hidden layer, with the box of the node: it only gives the node its size. */
const hasBounds = (n: DesignNode): boolean => (n.children ?? []).some(c => (isHidden(c) || isBlank(c))
  && !!c.absoluteBoundingBox && contains(boxOf(c), boxOf(n)));

/** An icon is a small drawing, or some rectangles, such as a menu icon, with an empty shape that gives them their box. */
function isIcon(n: DesignNode): boolean {
  const box = n.absoluteBoundingBox;
  if (!box || Math.max(box.width, box.height) > MAX_ICON) return false;
  const bars = (c: DesignNode): boolean => isHidden(c) || c.type === 'RECTANGLE' || (c.type === 'GROUP' && !!c.children?.length && c.children.every(bars));
  return isDrawing(n) || (FREE_CONTAINERS.has(n.type) && !!n.children?.length && n.children.every(bars) && hasBounds(n));
}

/** An icon, or a larger drawing such as a logo or an illustration, and not a line or a dot of the interface. */
export function isArtwork(n: DesignNode): boolean {
  if (!n.absoluteBoundingBox || isHidden(n)) return false;
  if (!n.children?.length) return DRAWN.has(n.type) && !isBlank(n);
  const shapes = shapesIn(n).filter(c => !isBlank(c));
  return (isIcon(n) || isDrawing(n)) && (shapes.length > 1 || shapes.some(c => DRAWN.has(c.type)));
}

/** An icon with a box of its own inside a larger drawing. A rotated group has a larger box too, but it is a part of a logo. */
const isWhole = (n: DesignNode): boolean => !n.rotation && hasBounds(n) && drawingIn(n) !== undefined;

const arranges = (n: DesignNode): boolean => !!n.layoutMode && n.layoutMode !== 'NONE';

/**
 * The shapes that only give an icon its box, in all the icons under a node. Anywhere else, a shape that paints nothing
 * takes its place as any other: a spacer in an auto layout, or an empty cell of a calendar.
 */
function boundsIn(root: DesignNode): Set<DesignNode> {
  const found = new Set<DesignNode>();
  const visit = (n: DesignNode): void => {
    if (isHidden(n)) return;
    if (!arranges(n) && isIcon(n)) {
      const shapes = shapesIn(n), blank = shapes.filter(isBlank);
      // An icon that shows nothing keeps its place.
      if (blank.length < shapes.length) blank.forEach(c => found.add(c));
    } else n.children?.forEach(visit);
  };
  visit(root);
  return found;
}

/**
 * What an icon paints, when its box is larger: a drawing of 14x12 in a box of 16x16. Code gives the icon the size of the
 * box. Undefined when the box adds nothing, or when the node is not one icon or paints a box of its own. The strokes do not
 * count: the engine gives the boxes without them.
 */
export function drawingIn(n: DesignNode): Box | undefined {
  // Each level asks about the ones below it.
  if (!drawings.has(n)) drawings.set(n, findDrawing(n));
  return drawings.get(n);
}

const drawings = new WeakMap<DesignNode, Box | undefined>();

function findDrawing(n: DesignNode): Box | undefined {
  const box = n.absoluteBoundingBox;
  if (!box || isHidden(n) || isPainted(n) || !isIcon(n)) return undefined;
  // Two things side by side are not one icon.
  if (arranges(n) && n.children!.filter(c => !isHidden(c)).length > 1) return undefined;
  const boxes = shapesIn(n).filter(c => !isBlank(c)).map(boxOf);
  if (!boxes.length) return undefined;
  const drawing = union(boxes);
  return drawing.width && drawing.height && contains(box, drawing) && !contains(drawing, box) ? drawing : undefined;
}

/** True when the design gives each child its place: there is no auto layout, and it is not a drawing. */
export const placesChildren = (n: DesignNode): boolean =>
  (!n.layoutMode || n.layoutMode === 'NONE') && FREE_CONTAINERS.has(n.type) && !isDrawing(n);

type Insets = Record<Side, Inset>;

/**
 * The padding a node declares on one side of a child. It cannot pass the distance between the two boxes: with a fixed
 * size or an overflow, the declared value does not fit.
 */
function paddingOf(n: DesignNode, side: Side, child: DesignNode): { padding: number; squeezed: boolean } {
  const inFlow = child.layoutPositioning !== 'ABSOLUTE';
  const declared = inFlow && n.layoutMode && n.layoutMode !== 'NONE' ? n[PADDING[side]] ?? 0 : 0;
  const real = Math.max(0, distance(boxOf(n), boxOf(child), side));
  // Within the tolerance, the difference is noise of the boxes: the declared value stays.
  // Boxes have float noise, so a difference of exactly the tolerance is inside it.
  const squeezed = declared - real > TOLERANCE + 0.001;
  return { padding: squeezed ? real : declared, squeezed };
}

class Measurer {
  private readonly cache = new Map<DesignNode, Insets | null>();
  private readonly known = new Map<DesignNode, Map<string, Step[][]>>();
  private readonly bounds: Set<DesignNode>;

  constructor(root: DesignNode) {
    this.bounds = boundsIn(root);
  }

  /** Insets of a node, or null when the node shows nothing. */
  insets(n: DesignNode): Insets | null {
    const known = this.cache.get(n);
    if (known !== undefined) return known;
    const result = this.compute(n);
    this.cache.set(n, result);
    return result;
  }

  private compute(n: DesignNode): Insets | null {
    const box = n.absoluteBoundingBox;
    if (isHidden(n) || !box || this.bounds.has(n)) return null;
    if (isPainted(n)) return Object.fromEntries(SIDES.map(s => [s, { total: 0, padding: 0 }])) as Insets;
    const result: Partial<Insets> = {};
    for (const side of SIDES) {
      const first = this.nearest(n, side);
      if (!first) return null;
      const own = paddingOf(n, side, first.child);
      const padding = own.padding + first.inset.padding;
      // A component holds all that is inside its box, so it replaces the components inside it.
      const component = n.component === undefined ? first.inset.component
        : padding > 0 ? { name: n.name, padding } : undefined;
      const total = first.outer + first.inset.total;
      const sized = n.component === undefined ? first.inset.sized : Math.abs(total - padding) > TOLERANCE;
      result[side] = {
        total, padding,
        ...(sized ? { sized: true as const } : {}),
        ...(component ? { component } : {}),
        ...(own.squeezed || first.inset.squeezed ? { squeezed: true as const } : {}),
      };
    }
    return result as Insets;
  }

  /**
   * The child whose visible content is closest to one side of the node. Between equally close children, the layer
   * order does not count: the one with more declared padding wins, then the one with the larger inset.
   */
  nearest(n: DesignNode, side: Side): { child: DesignNode; outer: number; inset: Inset } | null {
    const box = n.absoluteBoundingBox;
    let best: { child: DesignNode; outer: number; inset: Inset } | null = null;
    let bestRank: number[] = [];
    if (!box) return null;
    for (const child of n.children ?? []) {
      const insets = this.insets(child);
      if (!insets || !child.absoluteBoundingBox) continue;
      const outer = distance(box, child.absoluteBoundingBox, side);
      const inset = insets[side];
      // Higher is better, from the first value to the last.
      const distanceTo = outer + inset.total;
      // The last values only keep the measure stable between layers that the others do not tell apart.
      const rank = [
        -round(distanceTo), round(paddingOf(n, side, child).padding + inset.padding), round(inset.total), -distanceTo,
        // Less padding in a component wins: the mark shows only what all of these layers have.
        -(inset.component?.padding ?? 0),
        // A mark that says that the size counts stays.
        +!!inset.squeezed, +!!inset.sized,
        // The first in reading order, so that the order of the layers never counts.
        -child.absoluteBoundingBox.y, -child.absoluteBoundingBox.x,
      ];
      const first = rank.findIndex((value, i) => value !== bestRank[i]);
      const wins = first < 0 ? best && child.id < best.child.id : rank[first]! > bestRank[first]!;
      if (!best || wins) [best, bestRank] = [{ child, outer, inset }, rank];
    }
    return best;
  }

  /**
   * The components from a node to its first painted nodes on one side. `slack` is how much farther than the
   * nearest a node can be and still count as equally close.
   */
  paths(n: DesignNode, side: Side, slack = TOLERANCE): Step[][] {
    const key = `${side} ${slack}`;
    const known = this.known.get(n)?.get(key);
    if (known) return known;
    const inner = isPainted(n) ? [[]] : this.pathsInside(n, side, slack);
    let result = inner;
    if (n.component !== undefined) {
      const inset = this.insets(n)?.[side];
      const step = { name: n.component, layer: n.name, ...(inset?.squeezed ? { limit: round(inset.padding) } : {}) };
      result = inner.map(path => [step, ...path]);
    }
    this.known.set(n, (this.known.get(n) ?? new Map()).set(key, result));
    return result;
  }

  /** The paths through every child that is as close to the side as the nearest one. The layer order does not count. */
  pathsInside(n: DesignNode, side: Side, slack = TOLERANCE): Step[][] {
    if (!this.nearest(n, side)) return [[]];
    const found = this.closest(n, side, slack).flatMap(({ child, rest }) => this.paths(child, side, rest));
    return [...new Map(found.map(path => [JSON.stringify(path), path])).values()];
  }

  /** The first painted nodes on one side: the node itself, or those inside it. */
  painted(n: DesignNode, side: Side, slack = TOLERANCE): DesignNode[] {
    return isPainted(n) ? [n] : this.paintedInside(n, side, slack);
  }

  paintedInside(n: DesignNode, side: Side, slack = TOLERANCE): DesignNode[] {
    return this.closest(n, side, slack).flatMap(({ child, rest }) => this.painted(child, side, rest));
  }

  /** Every child as close to the side as the nearest one, with what is left of the tolerance for the levels inside. */
  private closest(n: DesignNode, side: Side, slack: number): { child: DesignNode; rest: number }[] {
    const first = this.nearest(n, side);
    if (!first) return [];
    const least = first.outer + first.inset.total;
    return (n.children ?? []).flatMap(child => {
      const insets = this.insets(child);
      if (!insets) return [];
      const excess = distance(boxOf(n), boxOf(child), side) + insets[side].total - least;
      return excess <= slack ? [{ child, rest: Math.max(0, slack - Math.max(0, excess)) }] : [];
    });
  }
}

const tidy = ({ component, ...i }: Inset): Inset => ({
  ...i, total: round(i.total), padding: round(i.padding),
  ...(component ? { component: { name: component.name, padding: round(component.padding) } } : {}),
});

/**
 * Measures the visual spacing in every container under `root`, with or without auto layout.
 * A `chains` map receives the components next to each spacing, and `ends` receives the painted nodes. With `part`,
 * `root` is measured as a part of a larger node: its edges count only when it is painted, as in the measure of the whole.
 */
export function measure(root: DesignNode, chains?: Chains, part = false, ends?: Ends): Spacing[] {
  const measurer = new Measurer(root);
  const out: Spacing[] = [];
  const add = (spacing: Spacing, sides: () => Neighbor[], nodes: () => DesignNode[][]): void => {
    out.push(spacing);
    chains?.set(spacing, sides());
    ends?.set(spacing, nodes());
  };
  const both = (from: DesignNode, end: Side, to: DesignNode, start: Side) => (): Neighbor[] =>
    [{ side: end, paths: measurer.paths(from, end) }, { side: start, paths: measurer.paths(to, start) }];
  const painted = (from: DesignNode, end: Side, to: DesignNode, start: Side) => (): DesignNode[][] =>
    [measurer.painted(from, end), measurer.painted(to, start)];

  const pair = (
    container: DesignNode, axis: Axis, from: DesignNode, to: DesignNode, gap: number,
    fromInset: Inset, toInset: Inset, gapSource: PairSpacing['gapSource'],
  ): PairSpacing => ({
    kind: 'pair', container: ref(container), axis, from: ref(from), to: ref(to),
    visual: round(gap + fromInset.total + toInset.total), gap: round(gap),
    fromInset: tidy(fromInset), toInset: tidy(toInset), gapSource,
  });

  const between = (n: DesignNode, axis: Axis, from: DesignNode, to: DesignNode, source: PairSpacing['gapSource']) => {
    const [end, start] = sidesOf(axis);
    const gap = startOf(boxOf(to), axis) - endOf(boxOf(from), axis);
    return pair(n, axis, from, to, gap, measurer.insets(from)![end], measurer.insets(to)![start], source);
  };

  const visible = (n: DesignNode): DesignNode[] => (n.children ?? []).filter(c => measurer.insets(c));

  const pairs = (n: DesignNode): void => {
    const main: Axis = n.layoutMode === 'VERTICAL' ? 'y' : 'x';
    const flow = visible(n).filter(c => c.layoutPositioning !== 'ABSOLUTE');
    const drawing = isDrawing(n);
    const spread = n.primaryAxisAlignItems === 'SPACE_BETWEEN';
    const [end, start] = sidesOf(main);
    // The engine leaves a spacing of zero out.
    const sourceOf = (gap: number, declared = 0): PairSpacing['gapSource'] =>
      Math.abs(gap - declared) <= TOLERANCE ? 'declared' : 'auto';
    // The engine lists children in stacking order, which auto layout can reverse.
    const lines = n.layoutWrap === 'WRAP' ? linesOf(flow, main) : [{ box: boxOf(n), nodes: flow.sort(byStart(main)) }];
    for (const { nodes } of lines) {
      for (let i = 0; i + 1 < nodes.length; i++) {
        const from = nodes[i]!, to = nodes[i + 1]!;
        // The engine gives the final boxes, but not the rotation: these two run along the other axis.
        if (overlap(boxOf(from), boxOf(to), main) > TOLERANCE && overlap(boxOf(from), boxOf(to), across(main)) <= TOLERANCE) continue;
        const spacing = between(n, main, from, to, 'auto');
        if (!spread) spacing.gapSource = sourceOf(spacing.gap, n.itemSpacing);
        if (!drawing || spacing.gapSource === 'declared') add(spacing, both(from, end, to, start), painted(from, end, to, start));
      }
    }
    const cross = across(main);
    const [crossEnd, crossStart] = sidesOf(cross);
    for (let i = 0; i + 1 < lines.length; i++) {
      const a = lines[i]!, b = lines[i + 1]!;
      // A line acts as one box: the offset of a child inside it is free space of that side.
      const [above, below] = [a, b].map(line => ({ ...n, absoluteBoundingBox: line.box, children: line.nodes })) as [DesignNode, DesignNode];
      const from = measurer.nearest(above, crossEnd)!;
      const to = measurer.nearest(below, crossStart)!;
      const inset = (side: typeof from): Inset => ({ ...side.inset, total: side.outer + side.inset.total });
      const gap = startOf(b.box, cross) - endOf(a.box, cross);
      // Without a counter axis spacing, lines are apart by the item spacing.
      const source = n.counterAxisAlignContent === 'SPACE_BETWEEN' ? 'auto' : sourceOf(gap, n.counterAxisSpacing ?? n.itemSpacing);
      const spacing: PairSpacing = { ...pair(n, cross, from.child, to.child, gap, inset(from), inset(to), source), lines: true };
      add(spacing, () => [
        { side: crossEnd, paths: measurer.pathsInside(above, crossEnd) },
        { side: crossStart, paths: measurer.pathsInside(below, crossStart) },
      ], () => [measurer.paintedInside(above, crossEnd), measurer.paintedInside(below, crossStart)]);
    }
  };

  const freePairs = (n: DesignNode): void => {
    const children = visible(n);
    for (const axis of ['x', 'y'] as const) {
      const [end, start] = sidesOf(axis);
      for (const [from, to] of neighbors(children, axis)) add(between(n, axis, from, to, 'derived'), both(from, end, to, start), painted(from, end, to, start));
    }
  };

  /**
   * On each side, one line for the closest child of the flow. A child placed by position gets its own line when it is
   * closer than that one: it does not take the padding of the container away. With `onlyHidden`, only the sides where
   * such a child hides a padding have lines: a container without paint has no others.
   */
  const edges = (n: DesignNode, onlyHidden = false): void => {
    const only = (absolute: boolean): DesignNode =>
      ({ ...n, children: (n.children ?? []).filter(c => (c.layoutPositioning === 'ABSOLUTE') === absolute) });
    const flow = only(false), placed = only(true);
    const distanceOf = (c: { outer: number; inset: Inset }): number => c.outer + c.inset.total;
    for (const side of SIDES) {
      const inFlow = measurer.nearest(flow, side), absolute = measurer.nearest(placed, side);
      const edge = (group: DesignNode, first: NonNullable<typeof inFlow>): void => {
        const own = paddingOf(n, side, first.child);
        add({
          kind: 'edge', container: ref(n), side, to: ref(first.child),
          visual: round(distanceOf(first)), outer: round(first.outer),
          outerPadding: round(own.padding), ...(own.squeezed ? { outerSqueezed: true as const } : {}),
          ...(group === placed ? { position: round(first.outer) } : {}), toInset: tidy(first.inset),
        }, () => [{ side, paths: measurer.pathsInside(group, side) }], () => [measurer.paintedInside(group, side)]);
      };
      const closer = absolute && (!inFlow || distanceOf(absolute) < distanceOf(inFlow) - TOLERANCE);
      if (onlyHidden && !(inFlow && closer && paddingOf(n, side, inFlow.child).padding + inFlow.inset.padding > TOLERANCE)) continue;
      if (inFlow) edge(flow, inFlow);
      if (closer) edge(placed, absolute);
    }
  };

  const walk = (n: DesignNode): void => {
    if (isHidden(n)) return;
    if (n.layoutMode === 'VERTICAL' || n.layoutMode === 'HORIZONTAL') {
      // An unpainted container has no visible edge: its insets count in the container that shows one.
      edges(n, !((n === root && !part) || isPainted(n)));
      pairs(n);
    } else if (placesChildren(n)) {
      freePairs(n);
    }
    n.children?.forEach(walk);
  };
  walk(root);
  return out;
}

/** The inset that holds the side `side` of a spacing. */
function insetOn(s: Spacing, side: Side): Inset {
  if (s.kind === 'edge') return s.toInset;
  return side === sidesOf(s.axis)[0] ? s.fromInset : s.toInset;
}

const freeOf = (i: Inset): number => i.total - i.padding;
const insetsOf = (s: Spacing): Inset[] => s.kind === 'pair' ? [s.fromInset, s.toInset] : [s.toInset];

/** The padding inside the boxes of the components next to a spacing. */
export const componentPadding = (s: Spacing): number =>
  insetsOf(s).reduce((sum, i) => sum + (i.component?.padding ?? 0), 0);

/** True when padding alone does not make the boxes next to a spacing: the code needs their size too. */
const needsSize = (s: Spacing): boolean => insetsOf(s).some(i => i.sized || i.squeezed);

/**
 * The number to write in code: the padding, the gap and the position, without the free space. The code keeps the sizes and the
 * alignment of the design, so they make that space again. A discount is what the component of one side already has in
 * code. Its free space absorbs the discount first. The free space of the container is outside the component. A
 * `limit` is set when the box of that component is squeezed: the discount takes no more than it.
 */
export function codeValue(s: Spacing, discounts: { side: Side; value: number; limit?: number }[] = []): number {
  const free = insetsOf(s).reduce((sum, i) => sum + freeOf(i), s.kind === 'edge' ? outerFree(s) : 0);
  const taken = discounts.reduce((sum, d) => {
    const rest = Math.max(0, d.value - Math.max(0, freeOf(insetOn(s, d.side))));
    return sum + Math.min(rest, d.limit ?? rest);
  }, 0);
  return round(s.visual - free - taken);
}

/**
 * Without a platform, `apply` is news when it prints as a number other than the visual spacing, or when there is padding
 * inside a component. Then the value between the boxes is right for any code that reproduces them, by padding or size.
 */
export function withApply(s: Spacing): Unprofiled {
  const apply = codeValue(s);
  const inside = componentPadding(s);
  if (inside >= 0.05) {
    return { ...s, apply: round(apply - inside), ...(needsSize(s) ? {} : { applyWithoutBoxes: apply }) };
  }
  return Math.round(apply * 10) === Math.round(s.visual * 10) ? s : { ...s, apply };
}

/** True when padding and gap declared by the design make all of the visual spacing: the part a scale can judge. */
export function isDeclared(s: Spacing): boolean {
  // A position is neither padding nor gap, so a scale of spacings does not judge it.
  if (s.kind === 'edge' && s.position !== undefined) return false;
  const insets = insetsOf(s);
  // A padding that does not fit is not a decision either: the size of the box sets the space.
  if (s.kind === 'edge' && s.outerSqueezed) return false;
  if (insets.some(i => i.squeezed || Math.abs(i.total - i.padding) > TOLERANCE)) return false;
  return s.kind === 'pair'
    ? s.gapSource === 'declared' && s.gap >= -TOLERANCE
    : Math.abs(s.outer - s.outerPadding) <= TOLERANCE;
}

/** True when a child adds space of its own to the visual spacing. */
export function hasInset(s: Spacing): boolean {
  return insetsOf(s).some(i => Math.abs(i.total) > TOLERANCE);
}

/** True when the visual spacing is not what the container alone declares. */
export function isComposed(s: Spacing): boolean {
  return hasInset(s) || (s.kind === 'pair' && s.gapSource !== 'declared');
}
