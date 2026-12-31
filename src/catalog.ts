/** The components of a file or of a node. Pure: no file, process or network. */
import { valuesOf } from './contract.ts';
import { isHidden } from './measure.ts';
import type { DesignNode } from './node.ts';
import { oneLine } from './text.ts';

export interface Cataloged {
  id: string;
  name: string;
  /** How many variants a set has. */
  variants?: number;
  /** The properties that make the variants. */
  by?: string[];
  /** The component, or what holds it, is hidden in the design. */
  hidden?: true;
}

function catalogued(node: DesignNode, hidden: boolean): Cataloged {
  const { id, name, children = [] } = node;
  const mark = hidden && { hidden: true as const };
  if (node.type !== 'COMPONENT_SET') return { id, name, ...mark };
  const by = [...new Set(children.flatMap(child => [...valuesOf(child.name)?.keys() ?? []]))];
  return { id, name, variants: children.length, ...(by.length && { by }), ...mark };
}

/** Each component under a node, in the order of the layers. A set is one, with its variants. */
export function catalog(node: DesignNode, within = false): Cataloged[] {
  const hidden = within || isHidden(node);
  if (node.type === 'COMPONENT_SET') return [catalogued(node, hidden)];
  return [...node.type === 'COMPONENT' ? [catalogued(node, hidden)] : [], ...(node.children ?? []).flatMap(child => catalog(child, hidden))];
}

export const catalogLine = ({ id, name, variants, by, hidden }: Cataloged): string =>
  `${id} ${oneLine(name)}${variants === undefined ? '' : `: ${variants} variant${variants === 1 ? '' : 's'}${by ? ` by ${by.join(', ')}` : ''}`}${hidden ? ' (hidden)' : ''}`;
