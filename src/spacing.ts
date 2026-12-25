/**
 * Turns the offsets of the layers that the capture shows into differences of the spacings of `measure`. It is pure:
 * no file, process or network.
 */
import type { Anchor, Fit } from './locate.ts';
import { measure, outerFree, type Ends, type Side, type Spacing } from './measure.ts';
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

export interface Difference { spacing: Spacing; design: number; screen: number; change: number; estimate?: true }
export interface Check {
  total: number;
  checked: number;
  /** Part of `checked` that rests on an estimate, with a wider tolerance. */
  estimated: number;
  /** Layers that limit a spacing and that the capture does not show clearly. */
  notFound: number;
  differences: Difference[];
}

/** Difference, in node px, that the rounding of a capture can make on a spacing that is 1 px off. */
const ROUNDING = 0.25;
const TOLERANCE = 1;
/** The center of the ink of a text in another font is up to 1.5 px off, so an estimate only reports more than this. */
const ESTIMATE_TOLERANCE = 2;
const AXIS: Record<Side, 'x' | 'y'> = { top: 'y', bottom: 'y', left: 'x', right: 'x' };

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

export function plan(root: DesignNode, ignore: string[] = []): Plan {
  const ends: Ends = new Map();
  const all = measure(root, undefined, ends);
  const ignored = idsUnder(root, ignore);
  const nodes = new Map<string, DesignNode>();
  const index = (node: DesignNode): void => {
    nodes.set(node.id, node);
    node.children?.forEach(index);
  };
  index(root);
  const origin = root.absoluteBoundingBox!;
  const boxOf = (node: DesignNode): Box => {
    const box = node.absoluteBoundingBox!;
    return { x: box.x - origin.x, y: box.y - origin.y, width: box.width, height: box.height };
  };
  const anchors: Anchor[] = [], layers: string[] = [];
  const known = new Map<string, number>();
  const anchor = (node: DesignNode, side: Side): number => {
    // A container or a plain rectangle can grow on one side only, so each side is found on its own.
    const band = node.children?.length || node.type === 'RECTANGLE' ? side : undefined;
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
  for (const spacing of all) {
    const painted = ends.get(spacing)!;
    const named = spacing.kind === 'pair' ? [spacing.from.id, spacing.to.id] : [spacing.to.id];
    if ([spacing.container.id, ...named, ...painted.flat().map(n => n.id)].some(id => ignored.has(id))) continue;
    let limits: [DesignNode[], Side][];
    if (spacing.kind === 'pair') {
      const [end, start] = spacing.axis === 'y' ? ['bottom', 'top'] as const : ['right', 'left'] as const;
      limits = [[painted[0]!, end], [painted[1]!, start]];
    } else {
      const container = spacing.container.id === root.id ? [] : [nodes.get(spacing.container.id)!];
      limits = [[container, spacing.side], [painted[0]!, spacing.side]];
    }
    spacings.push(spacing);
    sides.push(limits.map(([list, side]) => list.map(node => anchor(node, side))));
  }
  return { root, spacings, anchors, layers, sides };
}

/**
 * The offset of one side of a spacing, from the layers that limit it. Layers that are equally close must agree, or
 * the side is not certain. `outermost` picks the one that reaches farthest into the space.
 */
function offset(group: number[], fits: (Fit | undefined)[], axis: 'x' | 'y', outermost: (...values: number[]) => number): Fit | undefined {
  const found = group.flatMap(i => fits[i] ? [fits[i]] : []);
  const values = found.map(f => axis === 'x' ? f.dx : f.dy);
  if (!values.length || Math.max(...values) - Math.min(...values) > TOLERANCE + ROUNDING) return undefined;
  const value = outermost(...values);
  return { dx: value, dy: value, ...(found.some(f => f.estimate) && { estimate: true }) };
}

/** True for a spacing that a size or an alignment sets: it changes when something else does. */
function isFlexible(s: Spacing, root: DesignNode): boolean {
  if (s.kind === 'pair') return s.gapSource === 'auto';
  return Math.abs(outerFree(s)) > 0.5 || (s.container.id === root.id && (s.side === 'bottom' || s.side === 'right'));
}

export function check({ root, spacings, anchors, layers, sides }: Plan, fits: (Fit | undefined)[]): Check {
  const differences: Difference[] = [];
  let checked = 0, estimated = 0;
  spacings.forEach((spacing, i) => {
    const axis = spacing.kind === 'pair' ? spacing.axis : AXIS[spacing.side];
    const [first, second] = sides[i]!;
    // The trailing side of a pair or of an edge grows when its start moves back.
    const trailing = spacing.kind === 'edge' && (spacing.side === 'bottom' || spacing.side === 'right');
    const from = spacing.kind === 'edge' && !first!.length ? { dx: 0, dy: 0 }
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
  const fixed = new Set(differences.filter(d => !isFlexible(d.spacing, root)).map(d => axisOf(d.spacing)));
  const missing = new Set(anchors.flatMap((_, i) => fits[i] ? [] : [layers[i]!]));
  return {
    total: spacings.length,
    checked,
    estimated,
    notFound: missing.size,
    // One cause, one line: a flexible space takes what a fixed one gained or lost.
    differences: differences.filter(d => !isFlexible(d.spacing, root) || !fixed.has(axisOf(d.spacing))),
  };
}

const axisOf = (s: Spacing): 'x' | 'y' => s.kind === 'pair' ? s.axis : AXIS[s.side];
