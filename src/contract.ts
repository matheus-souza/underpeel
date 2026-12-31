/** The properties that a person can set on a component, and what each one takes. Pure: no file, process or network. */
import type { DesignNode } from './node.ts';
import { oneLine, quote } from './text.ts';

export interface Definition {
  name: string;
  /** `variant`, `text`, `boolean` or `component`, or what the engine gives for another one. */
  type: string;
  default?: string;
  /** The values of a variant, in the order of the design. */
  options?: string[];
  /** How many components the design suggests for a `component`. */
  preferred?: number;
}

export interface Contract {
  definitions: Definition[];
  /** The variants that the design has, and all that the options could make. */
  variants?: { count: number; possible: number; missing?: string[] };
}

const TYPES: Record<string, string> = { VARIANT: 'variant', TEXT: 'text', BOOLEAN: 'boolean', INSTANCE_SWAP: 'component' };
/** More combinations than these say little one by one. */
const MAX_MISSING = 6;

type Variant = Map<string, string>;

/** The values in the name of a variant: `Size=Small, State=Hover`. Undefined for a name of another form. */
function valuesOf(name: string): Variant | undefined {
  const pairs = name.split(',').map(part => /^\s*([^=]+?)\s*=\s*(.*?)\s*$/.exec(part));
  return pairs.every(p => p !== null) ? new Map(pairs.map(p => [oneLine(p[1]!), oneLine(p[2]!)])) : undefined;
}

/** Figma takes the variant at the top left. Undefined when no variant is both the first from the left and from the top. */
function defaultOf(variants: { node: DesignNode; values: Variant }[]): Variant | undefined {
  const boxes = variants.map(v => v.node.absoluteBoundingBox);
  return variants.find((_, i) => boxes[i] && boxes.every(b => b && boxes[i]!.x <= b.x && boxes[i]!.y <= b.y))?.values;
}

/** Each combination of the options. The caller limits the number. */
const combine = (options: [string, string[]][]): Variant[] => options.reduce<Variant[]>(
  (made, [name, values]) => made.flatMap(one => values.map(value => new Map([...one, [name, value]]))), [new Map()]);

const written = (variant: Variant): string => [...variant].map(([name, value]) => `${name}=${value}`).join(', ');
/** The combinations that are made one by one to find the missing ones. */
const MAX_POSSIBLE = 1000;

/** Undefined for a node that defines no property. `components` has names by component id. */
export function contract(node: DesignNode, components: Record<string, string>): Contract | undefined {
  const given = Object.entries(node.componentPropertyDefinitions ?? {});
  if (!given.length) return undefined;
  const variants = node.type === 'COMPONENT_SET' ? (node.children ?? []).flatMap(child => {
    const values = valuesOf(child.name);
    return values ? [{ node: child, values }] : [];
  }) : [];
  const options = new Map<string, Set<string>>();
  for (const { values } of variants) {
    for (const [name, value] of values) options.set(name, (options.get(name) ?? new Set()).add(value));
  }
  const first = defaultOf(variants);
  const definitions = given.map(([key, { type, defaultValue, preferredValues }]): Definition => {
    const name = oneLine(key.replace(/#\d+:\d+$/, ''));
    const own = { name, type: TYPES[type] ?? oneLine(type).toLowerCase() };
    if (type === 'VARIANT') {
      const value = first?.get(name);
      return { ...own, ...(value !== undefined && { default: value }), options: [...options.get(name) ?? []] };
    }
    if (defaultValue === undefined || defaultValue === null) return own;
    const text = String(defaultValue);
    const value = type === 'INSTANCE_SWAP' ? components[text] ?? `unknown component ${text}` : text;
    return { ...own, default: value, ...(preferredValues?.length && { preferred: preferredValues.length }) };
  });
  // The order of the name of a variant, then the others as they come.
  const order = [...options.keys()];
  const place = ({ name, options: own }: Definition): number => own && order.includes(name) ? order.indexOf(name) : order.length;
  definitions.sort((a, b) => place(a) - place(b));
  if (!variants.length) return { definitions };
  const possible = [...options.values()].reduce((product, { size }) => product * size, 1);
  const have = new Set(variants.map(({ values }) => written(new Map([...values].sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))))));
  const missing = possible - have.size;
  return {
    definitions,
    variants: {
      count: have.size, possible,
      ...(missing > 0 && missing <= MAX_MISSING && possible <= MAX_POSSIBLE && {
        missing: combine([...options].map(([name, values]) => [name, [...values]])).map(written).filter(one => !have.has(one)),
      }),
    },
  };
}

export function formatContract({ definitions, variants }: Contract, bare: (text: string) => string): string[] {
  return [
    'properties:',
    ...definitions.map(({ name, type, options, preferred, default: value }) => {
      if (options) return `  ${bare(name)}: ${options.map(o => `${bare(o)}${o === value ? ' (default)' : ''}`).join(' | ') || 'no option read'}`;
      const start = value === undefined ? '' : `, default ${type === 'boolean' || value.startsWith('unknown component ') ? value : quote(value)}`;
      return `  ${bare(name)}: ${type}${start}${preferred ? `, ${preferred} preferred` : ''}`;
    }),
    ...(variants && variants.count < variants.possible
      ? [`  ${variants.count} of ${variants.possible} combinations exist${variants.missing ? `, not: ${variants.missing.join('; ')}` : ''}`] : []),
  ];
}
