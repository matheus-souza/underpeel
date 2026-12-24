import type { Box, DesignNode, Paint } from './node.ts';

export type Side = 'top' | 'right' | 'bottom' | 'left';

/** Space between a node's box and the first thing a person sees inside it, on one side. */
export interface Inset {
  total: number;
  /** The part of `total` declared as padding. The rest is free space from sizes or alignment. */
  padding: number;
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
}

export interface EdgeSpacing {
  kind: 'edge';
  container: { id: string; name: string };
  side: Side;
  to: { id: string; name: string };
  visual: number;
  /** Space between the container's box and the child's box. */
  outer: number;
  toInset: Inset;
}

export type Spacing = PairSpacing | EdgeSpacing;

const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left'];
const PADDING = { top: 'paddingTop', right: 'paddingRight', bottom: 'paddingBottom', left: 'paddingLeft' } as const;
const SHAPES = new Set(['TEXT', 'VECTOR', 'ELLIPSE', 'RECTANGLE', 'LINE', 'STAR', 'REGULAR_POLYGON', 'BOOLEAN_OPERATION']);
const TOLERANCE = 0.5;

const round = (n: number): number => Math.round(n * 100) / 100 + 0;
const ref = (n: DesignNode) => ({ id: n.id, name: n.name });
const shows = (paints?: Paint[]): boolean => (paints ?? []).some(p => p.visible !== false && (p.opacity ?? 1) > 0);
const isHidden = (n: DesignNode): boolean => n.visible === false || n.opacity === 0;

/** A painted node has something a person sees at its own box: a fill, a stroke, an effect or content. */
function isPainted(n: DesignNode): boolean {
  return SHAPES.has(n.type) || shows(n.fills) || (shows(n.strokes) && (n.strokeWeight ?? 0) > 0) || shows(n.effects);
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

/** Two children of a wrapped container are on one line when they overlap on the cross axis. */
function sameLine(a: Box, b: Box, vertical: boolean): boolean {
  return vertical
    ? a.x < b.x + b.width && b.x < a.x + a.width
    : a.y < b.y + b.height && b.y < a.y + a.height;
}

type Insets = Record<Side, Inset>;

class Measurer {
  private readonly cache = new Map<DesignNode, Insets | null>();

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
    if (isHidden(n) || !box) return null;
    if (isPainted(n)) return Object.fromEntries(SIDES.map(s => [s, { total: 0, padding: 0 }])) as Insets;
    const result: Partial<Insets> = {};
    for (const side of SIDES) {
      const first = this.nearest(n, side);
      if (!first) return null;
      const total = first.outer + first.inset.total;
      const inFlow = first.child.layoutPositioning !== 'ABSOLUTE';
      const own = inFlow && n.layoutMode && n.layoutMode !== 'NONE' ? n[PADDING[side]] ?? 0 : 0;
      result[side] = { total, padding: Math.max(0, Math.min(total, own + first.inset.padding)) };
    }
    return result as Insets;
  }

  /** The child whose visible content is closest to one side of the node. */
  nearest(n: DesignNode, side: Side): { child: DesignNode; outer: number; inset: Inset } | null {
    const box = n.absoluteBoundingBox;
    let best: { child: DesignNode; outer: number; inset: Inset } | null = null;
    if (!box) return null;
    for (const child of n.children ?? []) {
      const insets = this.insets(child);
      if (!insets || !child.absoluteBoundingBox) continue;
      const outer = distance(box, child.absoluteBoundingBox, side);
      const inset = insets[side];
      if (!best || outer + inset.total < best.outer + best.inset.total) best = { child, outer, inset };
    }
    return best;
  }
}

const tidy = (i: Inset): Inset => ({ total: round(i.total), padding: round(i.padding) });

/** Measures the visual spacing in every auto-layout container under `root`. */
export function measure(root: DesignNode): Spacing[] {
  const measurer = new Measurer();
  const out: Spacing[] = [];

  const pairs = (n: DesignNode): void => {
    const vertical = n.layoutMode === 'VERTICAL';
    const [end, start]: [Side, Side] = vertical ? ['bottom', 'top'] : ['right', 'left'];
    const flow = (n.children ?? []).filter(c => c.layoutPositioning !== 'ABSOLUTE' && measurer.insets(c));
    // The engine lists children in stacking order, which auto layout can reverse. A wrapped container keeps
    // its stored order, because its lines share the same coordinates.
    if (n.layoutWrap !== 'WRAP') {
      flow.sort((a, b) => vertical
        ? a.absoluteBoundingBox!.y - b.absoluteBoundingBox!.y
        : a.absoluteBoundingBox!.x - b.absoluteBoundingBox!.x);
    }
    for (let i = 0; i + 1 < flow.length; i++) {
      const from = flow[i]!, to = flow[i + 1]!;
      const a = from.absoluteBoundingBox!, b = to.absoluteBoundingBox!;
      if (n.layoutWrap === 'WRAP' && !sameLine(a, b, vertical)) continue;
      const gap = vertical ? b.y - a.y - a.height : b.x - a.x - a.width;
      const fromInset = measurer.insets(from)![end], toInset = measurer.insets(to)![start];
      out.push({
        kind: 'pair', container: ref(n), axis: vertical ? 'y' : 'x', from: ref(from), to: ref(to),
        visual: round(gap + fromInset.total + toInset.total), gap: round(gap),
        fromInset: tidy(fromInset), toInset: tidy(toInset),
      });
    }
  };

  const edges = (n: DesignNode): void => {
    for (const side of SIDES) {
      const first = measurer.nearest(n, side);
      if (!first) continue;
      out.push({
        kind: 'edge', container: ref(n), side, to: ref(first.child),
        visual: round(first.outer + first.inset.total), outer: round(first.outer), toInset: tidy(first.inset),
      });
    }
  };

  const walk = (n: DesignNode): void => {
    if (isHidden(n)) return;
    if (n.layoutMode === 'VERTICAL' || n.layoutMode === 'HORIZONTAL') {
      // An unpainted container has no visible edge: its insets count in the container that shows one.
      if (n === root || isPainted(n)) edges(n);
      pairs(n);
    }
    n.children?.forEach(walk);
  };
  walk(root);
  return out;
}

/** True when the visual spacing is not what the container alone declares. */
export function isComposed(s: Spacing): boolean {
  const insets = s.kind === 'pair' ? [s.fromInset, s.toInset] : [s.toInset];
  return insets.some(i => Math.abs(i.total) > TOLERANCE);
}
