/** The components of a file or of a node. Pure: no file, process or network. */
import { valuesOf } from './contract.ts';
import type { DesignNode } from './node.ts';
import { oneLine } from './text.ts';

export interface Cataloged {
  id: string;
  name: string;
  /** How many variants a set has. */
  variants?: number;
  /** The properties that make the variants. */
  by?: string[];
}

function catalogued(node: DesignNode): Cataloged {
  const { id, name, children = [] } = node;
  if (node.type !== 'COMPONENT_SET') return { id, name };
  const by = [...new Set(children.flatMap(child => [...valuesOf(child.name)?.keys() ?? []]))];
  return { id, name, variants: children.length, ...(by.length && { by }) };
}

/** Each component under a node, in the order of the layers. A set is one, with its variants. */
export const catalog = (node: DesignNode): Cataloged[] => node.type === 'COMPONENT_SET' ? [catalogued(node)]
  : [...node.type === 'COMPONENT' ? [catalogued(node)] : [], ...(node.children ?? []).flatMap(catalog)];

export const catalogLine = ({ id, name, variants, by }: Cataloged): string =>
  `${id} ${oneLine(name)}${variants === undefined ? '' : `: ${variants} variant${variants === 1 ? '' : 's'}${by ? ` by ${by.join(', ')}` : ''}`}`;
