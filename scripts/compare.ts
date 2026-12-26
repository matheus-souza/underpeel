import { measure, type EdgeSpacing, type PairSpacing, type Side, type Spacing } from '../src/measure.ts';
import type { Box, DesignNode } from '../src/node.ts';

/** `padding` and `gap` are one value of the container. `visual` adds what the children bring. */
export type Property = `${'padding' | 'visual'}-${Side}` | 'gap' | 'visual-gap';
export interface Reference {
  component: string;
  /** Variant properties that an instance must have. The others can have any value. */
  variant?: Record<string, string>;
  /** Name of the layer that holds the spacing, when it is not the instance itself. */
  layer?: string;
  url: string;
  values: Partial<Record<Property, number>>;
  /** Values that we know are not the code value. `design` is the measured value. */
  known?: Partial<Record<Property, { design: number; cause: string }>>;
}
/** One value that a visible instance shows. `declared` is what the measure says the design declares for it. */
export interface Sample { measured: number; declared: number; node: string }
export interface Result {
  label: string;
  /** `free`: a known value where the design declares the code value, and size or alignment adds space. */
  status: 'match' | 'known' | 'free' | 'new' | 'error' | 'not found';
  code: number;
  /** The most frequent measured value. Absent when nothing was found. */
  sample?: Sample;
  /** Samples that count, how many of them have another value, and samples left out by the hug rule. */
  used: number;
  differ: number;
  out: number;
  cause?: string;
  /** What the measure says that does not agree with the node. */
  error?: { node: string; message: string };
}

/** A node of the engine also carries the variant of an instance. */
type EngineNode = DesignNode & {
  componentProperties?: Record<string, { type: string; value: unknown }>;
  layoutSizingHorizontal?: string;
  layoutSizingVertical?: string;
};

const TOLERANCE = 0.5;
const PADDING = { top: 'paddingTop', right: 'paddingRight', bottom: 'paddingBottom', left: 'paddingLeft' } as const;
const isHidden = (n: DesignNode): boolean => n.visible === false || n.opacity === 0;

/** Visible instances of each component, in one walk of the document. */
export function instances(root: DesignNode): Map<string, DesignNode[]> {
  const found = new Map<string, DesignNode[]>();
  const walk = (n: DesignNode): void => {
    if (isHidden(n)) return;
    if (n.component) {
      const list = found.get(n.component);
      if (list) list.push(n);
      else found.set(n.component, [n]);
    }
    n.children?.forEach(walk);
  };
  walk(root);
  return found;
}

function hasVariant(n: EngineNode, variant: Record<string, string>): boolean {
  return Object.entries(variant).every(([name, value]) => {
    const property = n.componentProperties?.[name];
    return property?.type === 'VARIANT' && property.value === value;
  });
}

/** The first visible layer with this name. Nested instances belong to other components, so it stays out of them. */
function layerOf(n: DesignNode, name: string): DesignNode | undefined {
  for (const child of n.children ?? []) {
    if (isHidden(child)) continue;
    if (child.name === name) return child;
    const inner = child.component === undefined ? layerOf(child, name) : undefined;
    if (inner) return inner;
  }
  return undefined;
}

/**
 * Code padding wraps the content in flow, so an absolute child does not count. A box that is larger than its content
 * adds free space, which is not padding: when some targets hug their content on the axis of a side, only they count.
 */
function relevant(targets: EngineNode[], property: Property): DesignNode[] {
  if (property.endsWith('gap')) return targets;
  const sizing = /-(left|right)$/.test(property) ? 'layoutSizingHorizontal' : 'layoutSizingVertical';
  const hugging = targets.filter(t => t[sizing] === 'HUG');
  return (hugging.length ? hugging : targets).map(inFlow);
}

/** A copy of the node without the absolute layers at any depth. */
function inFlow(n: DesignNode): DesignNode {
  if (!n.children) return n;
  return { ...n, children: n.children.filter(c => c.layoutPositioning !== 'ABSOLUTE').map(inFlow) };
}

const hasLayout = (n: DesignNode): boolean => n.layoutMode === 'VERTICAL' || n.layoutMode === 'HORIZONTAL';
const near = (a: number, b: number): boolean => Math.abs(a - b) <= TOLERANCE;

function distance(outer: Box, inner: Box, side: Side): number {
  if (side === 'top') return inner.y - outer.y;
  if (side === 'left') return inner.x - outer.x;
  return side === 'bottom' ? outer.y + outer.height - inner.y - inner.height : outer.x + outer.width - inner.x - inner.width;
}

/** The parts of a spacing must agree with the boxes and fields of the nodes, and `visual` must be their sum. */
function edgeError(s: EdgeSpacing, container: DesignNode, child: DesignNode): string | undefined {
  const outer = distance(container.absoluteBoundingBox!, child.absoluteBoundingBox!, s.side);
  const declared = hasLayout(container) && child.layoutPositioning !== 'ABSOLUTE' ? container[PADDING[s.side]] ?? 0 : 0;
  // The measure keeps only the padding that fits between the two boxes.
  const padding = Math.min(declared, Math.max(0, outer));
  if (!near(s.outer, outer)) return `${s.side} outer ${s.outer}, the boxes give ${outer}`;
  if (!near(s.outerPadding, padding)) return `${s.side} outerPadding ${s.outerPadding}, the node declares ${declared} and ${padding} fits`;
  return near(s.visual, s.outer + s.toInset.total) ? undefined : `${s.side} visual ${s.visual} is not outer + inset`;
}

function pairError(s: PairSpacing, container: DesignNode, from: DesignNode, to: DesignNode): string | undefined {
  if (!near(s.visual, s.gap + s.fromInset.total + s.toInset.total)) return `visual ${s.visual} is not gap + insets`;
  const a = from.absoluteBoundingBox!, b = to.absoluteBoundingBox!;
  const gap = b[s.axis] - a[s.axis] - (s.axis === 'x' ? a.width : a.height);
  if (!near(s.gap, gap)) return `gap ${s.gap}, the boxes give ${gap}`;
  const declared = container.primaryAxisAlignItems !== 'SPACE_BETWEEN' && near(gap, container.itemSpacing ?? 0);
  const source = !hasLayout(container) ? 'derived' : declared ? 'declared' : 'auto';
  return s.gapSource === source ? undefined : `gapSource ${s.gapSource}, the boxes and itemSpacing give ${source}`;
}

interface Measured { spacings: Spacing[]; error?: Result['error'] }

function measured(target: DesignNode, measurer: typeof measure): Measured {
  const nodes = new Map<string, DesignNode>();
  const walk = (n: DesignNode): void => {
    nodes.set(n.id, n);
    n.children?.forEach(walk);
  };
  walk(target);
  const spacings = measurer(target);
  for (const s of spacings) {
    const container = nodes.get(s.container.id)!;
    const child = (id: string) => container.children!.find(c => c.id === id)!;
    // Two lines of a wrapped container are not two children: only the sum of the parts can be checked.
    const message = s.kind === 'edge' ? edgeError(s, container, child(s.to.id))
      : s.lines ? (near(s.visual, s.gap + s.fromInset.total + s.toInset.total) ? undefined : `visual ${s.visual} is not gap + insets`)
        : pairError(s, container, child(s.from.id), child(s.to.id));
    if (message) return { spacings, error: { node: container.id, message } };
  }
  return { spacings };
}

function samples(target: DesignNode, property: Property, { spacings }: Measured): Sample[] {
  const [kind, side] = property === 'gap' ? ['padding', 'gap'] : property.split('-');
  return spacings.flatMap((s): Sample[] => {
    if (s.container.id !== target.id) return [];
    if (side === 'gap') {
      if (s.kind !== 'pair' || s.lines) return [];
      const spacing = target.itemSpacing ?? 0;
      return kind === 'visual'
        ? [{ measured: s.visual, declared: spacing + s.fromInset.padding + s.toInset.padding, node: target.id }]
        : [{ measured: s.gap, declared: spacing, node: target.id }];
    }
    if (s.kind !== 'edge' || s.side !== side) return [];
    return [kind === 'visual'
      ? { measured: s.visual, declared: s.outerPadding + s.toInset.padding, node: target.id }
      : { measured: s.outer, declared: s.outerPadding, node: target.id }];
  });
}

/** The most frequent measured value. A tie takes the smallest: free space only adds. */
function mode(all: Sample[]): { sample: Sample; count: number } {
  const byValue = new Map<number, Sample[]>();
  for (const s of all) byValue.set(s.measured, [...byValue.get(s.measured) ?? [], s]);
  const groups = [...byValue.values()]
    .sort((a, b) => b.length - a.length || a[0]!.measured - b[0]!.measured);
  return { sample: groups[0]![0]!, count: groups[0]!.length };
}

const labelOf = ({ component, variant, layer }: Reference, property: Property): string => {
  const variants = Object.entries(variant ?? {}).map(([k, v]) => `${k}=${v}`).join(', ');
  return `${component}${variants && ` (${variants})`}${layer ? ` > ${layer}` : ''} ${property}`;
};

/** Compares each reference value with what the instances of its component show. */
export function compare(found: Map<string, DesignNode[]>, references: Reference[], measurer = measure): Result[] {
  return references.flatMap(reference => {
    const targets = (found.get(reference.component) ?? [])
      .filter(n => hasVariant(n, reference.variant ?? {}))
      .flatMap(n => (reference.layer ? layerOf(n, reference.layer) : n) ?? [])
      // An icon can have the name of a component with auto layout. Without auto layout there is nothing declared.
      .filter(hasLayout);
    const cache = new Map<DesignNode, Measured>();
    const of = (t: DesignNode): Measured => cache.get(t) ?? cache.set(t, measured(t, measurer)).get(t)!;
    return (Object.entries(reference.values) as [Property, number][]).map(([property, code]): Result => {
      const label = labelOf(reference, property);
      const kept = relevant(targets, property);
      const all = kept.flatMap(t => samples(t, property, of(t)));
      const out = property.endsWith('gap') ? 0 : targets.flatMap(t => samples(t, property, of(t))).length - all.length;
      const error = [...cache.values()].find(m => m.error)?.error;
      const none = { label, code, used: 0, differ: 0, out };
      if (!all.length) return error ? { ...none, status: 'error', error } : { ...none, status: 'not found' };
      const { sample, count } = mode(all);
      const result = { label, code, sample, used: all.length, differ: all.length - count, out };
      if (error) return { ...result, status: 'error', error };
      // A known value that the design no longer shows is news, even when the new value is the code value.
      const known = reference.known?.[property];
      if (!near(sample.measured, known?.design ?? code)) return { ...result, status: 'new' };
      if (!known) return { ...result, status: 'match' };
      const free = near(sample.declared, code) && !near(sample.measured, sample.declared);
      return { ...result, status: free ? 'free' : 'known', cause: known.cause };
    });
  });
}

export const fails = (results: Result[]): boolean =>
  results.some(r => r.status === 'new' || r.status === 'error' || r.status === 'not found');

/** A summary line, then one line for each value that is not a plain match. */
export function report(name: string, results: Result[]): string[] {
  const count = (status: Result['status']): number => results.filter(r => r.status === status).length;
  const counts = ([['match', 'match'], ['known', 'known differences'], ['free', 'free space'], ['new', 'new'],
    ['error', 'error'], ['not found', 'not found']] as const).map(([status, words]) => `${count(status)} ${words}`);
  return [
    `${name}: ${results.length} references, ${counts.join(', ')}`,
    ...results.flatMap(r => {
      if (r.error) return [`  error ${r.label} [${r.error.node}]: ${r.error.message}`];
      if (!r.sample) return [`  not found ${r.label}: code ${r.code}`];
      if (r.status === 'match' && !r.differ && !r.out) return [];
      const { measured: value, declared, node } = r.sample;
      const used = `(${r.used} used${r.differ ? `, ${r.differ} differ` : ''}${r.out ? `, ${r.out} out` : ''})`;
      if (r.status === 'match') return [`  match ${r.label}: ${value} ${used}`];
      const change = near(value, declared) ? '' : ', measured differs from declared';
      return [`  ${r.status} ${r.label} [${node}]: measured ${value}, declared ${declared}, code ${r.code} ${used}`
        + `${change}${r.cause ? ` - ${r.cause}` : ''}`];
    }),
  ];
}
