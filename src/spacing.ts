/**
 * Turns the offsets of the layers that the capture shows into differences of the spacings of `measure`. It is pure:
 * no file, process or network.
 */
import { bandOf, type Anchor, type Fit } from './locate.ts';
import { isPainted, measure, outerFree, type Ends, type Side, type Spacing } from './measure.ts';
import type { Box, DesignNode } from './node.ts';

export interface Plan {
  root: DesignNode;
  /** The spacings to check: all of `measure`, without those of ignored layers. */
  spacings: Spacing[];
  anchors: Anchor[];
  /** The node of each anchor. */
  layers: string[];
  /** The anchors of each side of a spacing. An edge of the node has no anchor on its own side: the capture starts there. */
  sides: number[][][];
}

export interface Difference { spacing: Spacing; design: number; screen: number; change: number; estimate?: true; /** A padding inside the view can make the space look smaller. */ inset?: true }
export interface Check {
  total: number;
  checked: number;
  /** Part of `checked` that rests on an estimate, with a wider tolerance. */
  estimated: number;
  /** Flexible spacings that differ and are left out, because a fixed one on the same axis differs. */
  hidden: number;
  /** Px that almost every layer found moved down: the capture starts above the node, as with a status bar. */
  shifted?: number;
  /** Layers that limit a spacing and that the capture does not show clearly. */
  notFound: number;
  differences: Difference[];
}

/** Difference, in node px, that the rounding of a capture can make on a spacing that is 1 px off. */
const ROUNDING = 0.25;
const TOLERANCE = 1;
/** The center of the ink of a text in another font is up to 1.5 px off, so an estimate only reports more than this. */
const ESTIMATE_TOLERANCE = 2;
/** Part of the layers found that must move alike for the whole capture to count as moved. */
const UNIFORM = 0.8;
/** The side of a text that each horizontal alignment keeps in place. */
const ALIGNED: Record<string, Side> = { LEFT: 'left', RIGHT: 'right', JUSTIFIED: 'left' };
export const AXIS: Record<Side, 'x' | 'y'> = { top: 'y', bottom: 'y', left: 'x', right: 'x' };

/** The ids of the ignored nodes and of everything inside them. */
function idsUnder(root: DesignNode, ignore: string[]): Set<string> {
  const out = new Set<string>();
  const walk = (node: DesignNode, inside: boolean): void => {
    const ignored = inside || ignore.includes(node.id);
    if (ignored) out.add(node.id);
    node.children?.forEach(child => walk(child, ignored));
  };
  walk(root, false);
  return out;
}

/** Node types whose fill hides all of their box. */
const BOXES = new Set(['FRAME', 'INSTANCE', 'COMPONENT', 'RECTANGLE']);
/** Part of the area of a layer that a later one must hide for the layer to count as covered. */
const COVERED = 0.1;

const isOpaque = (node: DesignNode): boolean => BOXES.has(node.type) && node.visible !== false && (node.opacity ?? 1) >= 0.9
  && (node.fills ?? []).some(p => p.visible !== false && (p.opacity ?? 1) >= 0.9 && (p.color?.a ?? 1) >= 0.9);

const overlap = (a: Box, b: Box): Box => {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  return { x, y, width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x), height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y) };
};

/**
 * True when a layer drawn later hides part of the box. The image of the design shows that one there, so what is cut
 * from it says nothing about this layer.
 */
function coverage(root: DesignNode): (node: DesignNode, side?: Side) => boolean {
  const drawn: DesignNode[] = [];
  /** The layers drawn after each one, which leaves out what is inside it. */
  const after = new Map<DesignNode, number>();
  const walk = (node: DesignNode): void => {
    if (node.visible === false || node.opacity === 0) return;
    drawn.push(node);
    node.children?.forEach(walk);
    after.set(node, drawn.length);
  };
  walk(root);
  return (node, side) => {
    // Only the part inside the node is in the image, so only that part counts.
    const area = overlap(bandOf(node.absoluteBoundingBox!, side), root.absoluteBoundingBox!);
    return drawn.slice(after.get(node) ?? drawn.length).some(other => {
      const box = other.absoluteBoundingBox;
      if (!box || !isOpaque(other)) return false;
      const hidden = overlap(area, box);
      return hidden.width * hidden.height > COVERED * area.width * area.height;
    });
  };
}

/** The layers that limit the two sides of a spacing. The edge of the node itself has none on its own side. */
export interface Limits { spacing: Spacing; sides: [[DesignNode[], Side], [DesignNode[], Side]] }

/** The spacings that a screen can show, without those of ignored layers. */
export function limitsOf(root: DesignNode, ignore: string[] = []): { limits: Limits[]; ignored: Set<string> } {
  const ends: Ends = new Map();
  const all = measure(root, undefined, false, ends);
  const ignored = idsUnder(root, ignore);
  const nodes = new Map<string, DesignNode>();
  const index = (node: DesignNode): void => {
    nodes.set(node.id, node);
    node.children?.forEach(index);
  };
  index(root);
  const limits = all.flatMap((spacing): Limits[] => {
    const [first = [], second = []] = ends.get(spacing)!;
    const named = spacing.kind === 'pair' ? [spacing.from.id, spacing.to.id] : [spacing.to.id];
    // A container without paint has no edge on a screen. Nothing there can check its padding.
    if (spacing.kind === 'edge' && spacing.container.id !== root.id && !isPainted(nodes.get(spacing.container.id)!)) return [];
    if ([spacing.container.id, ...named, ...first.map(n => n.id), ...second.map(n => n.id)].some(id => ignored.has(id))) return [];
    if (spacing.kind === 'pair') {
      const [end, start] = spacing.axis === 'y' ? ['bottom', 'top'] as const : ['right', 'left'] as const;
      return [{ spacing, sides: [[first, end], [second, start]] }];
    }
    const container = spacing.container.id === root.id ? [] : [nodes.get(spacing.container.id)!];
    return [{ spacing, sides: [[container, spacing.side], [first, spacing.side]] }];
  });
  return { limits, ignored };
}

export function plan(root: DesignNode, ignore: string[] = []): Plan {
  const { limits: all } = limitsOf(root, ignore);
  const origin = root.absoluteBoundingBox!;
  const boxOf = (node: DesignNode): Box => {
    const box = node.absoluteBoundingBox!;
    return { x: box.x - origin.x, y: box.y - origin.y, width: box.width, height: box.height };
  };
  const anchors: Anchor[] = [], layers: string[] = [];
  const known = new Map<string, number>();
  const covered = coverage(root);
  // A container or a rectangle can grow on one side only, so each side is found on its own.
  const bandSide = (node: DesignNode, side: Side): Side | undefined => node.children?.length || BOXES.has(node.type) ? side : undefined;
  /**
   * The width of a text follows its renderer and its box can be stretched, so on the horizontal axis only the
   * side that the text is aligned to says where it is. A centered text has none.
   */
  const locatable = (node: DesignNode, side: Side): boolean => !covered(node, bandSide(node, side))
    && (node.type !== 'TEXT' || AXIS[side] === 'y' || side === ALIGNED[node.style?.textAlignHorizontal ?? 'LEFT']);
  const anchor = (node: DesignNode, side: Side): number => {
    const band = bandSide(node, side);
    const key = `${node.id} ${band ?? AXIS[side]}`;
    let at = known.get(key);
    if (at === undefined) {
      at = anchors.push({ box: boxOf(node), axis: AXIS[side], ...(band && { side: band }), ...(node.type === 'TEXT' && { text: true }) }) - 1;
      layers.push(node.id);
      known.set(key, at);
    }
    return at;
  };

  const spacings: Spacing[] = [], sides: number[][][] = [];
  for (const { spacing, sides: limits } of all) {
    spacings.push(spacing);
    // A side without anchors that is not the edge of the node stays unchecked: one layer that cannot be located is enough.
    sides.push(limits.map(([list, side]) => list.every(node => locatable(node, side)) ? list.map(node => anchor(node, side)) : []));
  }
  return { root, spacings, anchors, layers, sides };
}

/**
 * The offset of one side of a spacing, from the layers that limit it. Layers that are equally close must all be
 * found and agree, or the side is not certain: the one that is missing can be the one that changed. `outermost` picks the one that reaches farthest into the space.
 */
function offset(group: number[], fits: (Fit | undefined)[], axis: 'x' | 'y', outermost: (...values: number[]) => number): Fit | undefined {
  const found = group.flatMap(i => fits[i] ? [fits[i]] : []);
  const values = found.map(f => axis === 'x' ? f.dx : f.dy);
  if (!values.length || values.length < group.length || Math.max(...values) - Math.min(...values) > TOLERANCE + ROUNDING) return undefined;
  const value = outermost(...values);
  return { dx: value, dy: value, ...(found.some(f => f.estimate) && { estimate: true }) };
}

/** True for a spacing that a size or an alignment sets: it changes when something else does. */
export function isFlexible(s: Spacing, root: DesignNode): boolean {
  if (s.kind === 'pair') return s.gapSource === 'auto';
  return Math.abs(outerFree(s)) > 0.5 || (s.container.id === root.id && (s.side === 'bottom' || s.side === 'right'));
}

/** One cause, one line: a flexible space takes what a fixed one gained or lost. */
export function summary(root: DesignNode, differences: Difference[]): Pick<Check, 'differences' | 'hidden'> {
  const fixed = new Set(differences.filter(d => !isFlexible(d.spacing, root)).map(d => axisOf(d.spacing)));
  const shown = differences.filter(d => !isFlexible(d.spacing, root) || !fixed.has(axisOf(d.spacing)));
  return { differences: shown, hidden: differences.length - shown.length };
}

export function check({ root, spacings, anchors, layers, sides }: Plan, fits: (Fit | undefined)[]): Check {
  const differences: Difference[] = [];
  let checked = 0, estimated = 0;
  spacings.forEach((spacing, i) => {
    const axis = spacing.kind === 'pair' ? spacing.axis : AXIS[spacing.side];
    const [first, second] = sides[i]!;
    // The trailing side of a pair or of an edge grows when its start moves back.
    const trailing = spacing.kind === 'edge' && (spacing.side === 'bottom' || spacing.side === 'right');
    const from = spacing.kind === 'edge' && spacing.container.id === root.id ? { dx: 0, dy: 0 }
      : offset(first!, fits, axis, spacing.kind === 'pair' ? Math.max : trailing ? Math.max : Math.min);
    const to = offset(second!, fits, axis, trailing ? Math.max : Math.min);
    if (!from || !to) return;
    checked++;
    const guess = from.estimate || to.estimate;
    if (guess) estimated++;
    const moved = axis === 'x' ? to.dx - from.dx : to.dy - from.dy;
    // Half px steps hide the rounding of a fractional density.
    const change = Math.round((trailing ? -moved : moved) * 2) / 2 + 0;
    if (Math.abs(change) <= (guess ? ESTIMATE_TOLERANCE : TOLERANCE)) return;
    const design = spacing.visual;
    differences.push({ spacing, design, screen: Math.round((design + change) * 100) / 100, change,
      ...(guess && { estimate: true as const }) });
  });
  const missing = new Set(anchors.flatMap((_, i) => fits[i] ? [] : [layers[i]!]));
  const down = fits.flatMap((f, i) => f && anchors[i]!.axis === 'y' ? [f.dy] : []);
  const middle = [...down].sort((a, b) => a - b)[down.length >> 1] ?? 0;
  const together = (dy: number): boolean => Math.abs(dy - middle) <= TOLERANCE;
  // A bar above moves the first layer too. In its place, it shows that what moved below is a change of the screen.
  const top = Math.min(...anchors.filter(a => a.axis === 'y').map(a => a.box.y));
  const first = fits.flatMap((f, i) => f && anchors[i]!.axis === 'y' && anchors[i]!.side !== 'bottom' && anchors[i]!.box.y - top <= TOLERANCE ? [f.dy] : []);
  const uniform = middle > TOLERANCE && first.length > 0 && first.every(together)
    && down.filter(together).length >= down.length * UNIFORM;
  return {
    total: spacings.length,
    checked,
    estimated,
    notFound: missing.size,
    ...summary(root, differences),
    ...(uniform && { shifted: Math.round(middle) }),
  };
}

const axisOf = (s: Spacing): 'x' | 'y' => s.kind === 'pair' ? s.axis : AXIS[s.side];
