import { measure, type Side } from '../src/measure.ts';
import type { DesignNode } from '../src/node.ts';

export type Property = `padding-${Side}` | 'gap';
export interface Reference {
  component: string;
  /** Variant properties that an instance must have. The others can have any value. */
  variant?: Record<string, string>;
  /** Name of the layer that holds the spacing, when it is not the instance itself. */
  layer?: string;
  url: string;
  /** Set when the code padding crosses unpainted wrappers: compare up to the first painted node. */
  inset?: 'visual';
  values: Partial<Record<Property, number>>;
  /** Differences between design and code that we know. `design` is the measured value. */
  known?: Partial<Record<Property, { design: number; cause: string }>>;
}
/** One value that a visible instance shows. `declared` is what the node declares for it. */
export interface Sample { measured: number; declared: number; node: string }
export interface Result {
  label: string;
  status: 'match' | 'known' | 'new' | 'not found';
  code: number;
  /** The most frequent measured value. Absent when nothing was found. */
  sample?: Sample;
  /** How many samples have this value, out of `total`. */
  count: number;
  total: number;
  cause?: string;
}

/** A node of the engine also carries the variant of an instance. */
type EngineNode = DesignNode & { componentProperties?: Record<string, { type: string; value: unknown }>;
  layoutSizingHorizontal?: string;
  layoutSizingVertical?: string;
};

const TOLERANCE = 0.5;
const PADDING = { 'padding-top': 'paddingTop', 'padding-right': 'paddingRight', 'padding-bottom': 'paddingBottom', 'padding-left': 'paddingLeft' } as const;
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
  if (property === 'gap') return targets;
  const sizing = property === 'padding-left' || property === 'padding-right' ? 'layoutSizingHorizontal' : 'layoutSizingVertical';
  const hugging = targets.filter(t => t[sizing] === 'HUG');
  return (hugging.length ? hugging : targets).map(inFlow);
}

/** A copy of the node without the absolute layers at any depth. */
function inFlow(n: DesignNode): DesignNode {
  if (!n.children) return n;
  return { ...n, children: n.children.filter(c => c.layoutPositioning !== 'ABSOLUTE').map(inFlow) };
}

function samples(target: DesignNode, property: Property, inset?: 'visual'): Sample[] {
  // An icon can have the name of a component with auto layout. Without auto layout there is nothing declared.
  if (target.layoutMode !== 'VERTICAL' && target.layoutMode !== 'HORIZONTAL') return [];
  return measure(target).flatMap((s): Sample[] => {
    if (s.container.id !== target.id) return [];
    if (property === 'gap') {
      return s.kind === 'pair' && !s.lines ? [{ measured: s.gap, declared: target.itemSpacing ?? 0, node: target.id }] : [];
    }
    return s.kind === 'edge' && `padding-${s.side}` === property
      ? [{ measured: inset ? s.visual : s.outer, declared: target[PADDING[property]] ?? 0, node: target.id }] : [];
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
export function compare(found: Map<string, DesignNode[]>, references: Reference[]): Result[] {
  return references.flatMap(reference => {
    const targets = (found.get(reference.component) ?? [])
      .filter(n => hasVariant(n, reference.variant ?? {}))
      .flatMap(n => (reference.layer ? layerOf(n, reference.layer) : n) ?? []);
    return (Object.entries(reference.values) as [Property, number][]).map(([property, code]): Result => {
      const label = labelOf(reference, property);
      const all = relevant(targets, property).flatMap(t => samples(t, property, reference.inset));
      if (!all.length) return { label, status: 'not found', code, count: 0, total: 0 };
      const { sample, count } = mode(all);
      const result = { label, code, sample, count, total: all.length };
      if (Math.abs(sample.measured - code) <= TOLERANCE) return { ...result, status: 'match' };
      const known = reference.known?.[property];
      return known && Math.abs(sample.measured - known.design) <= TOLERANCE
        ? { ...result, status: 'known', cause: known.cause } : { ...result, status: 'new' };
    });
  });
}

/** A summary line, then one line for each value that is not a match. */
export function report(name: string, results: Result[]): string[] {
  const count = (status: Result['status']): number => results.filter(r => r.status === status).length;
  return [
    `${name}: ${results.length} references, ${count('match')} match, ${count('known')} known differences, ${count('new')} new, ${count('not found')} not found`,
    ...results.filter(r => r.status !== 'match').map(r => {
      if (!r.sample) return `  not found ${r.label}: code ${r.code}`;
      const { measured, declared, node } = r.sample;
      const error = Math.abs(measured - declared) > TOLERANCE ? ', measured differs from declared' : '';
      return `  ${r.status} ${r.label} [${node}]: measured ${measured}, declared ${declared}, code ${r.code}`
        + ` (${r.count}/${r.total})${error}${r.cause ? ` - ${r.cause}` : ''}`;
    }),
  ];
}
