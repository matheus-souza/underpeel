/** Where a touch on a node goes, in the prototype of the design. Pure: no file, process or network. */
import type { DesignNode } from './node.ts';
import { oneLine, quote } from './text.ts';

/** A field of the engine: it has a value only when the file has one that the engine knows. */
interface Field { value?: string }
export interface Interaction {
  trigger?: Field;
  actions?: {
    connectionType?: Field;
    navigationType?: Field;
    destination?: { state?: string; nodeId?: string; name?: string };
  }[];
}

const MOVES: Record<string, string> = {
  NAVIGATE: 'navigate to', OVERLAY: 'open overlay', SWAP: 'swap overlay with', SCROLL_TO: 'scroll to',
};
const ENDS: Record<string, string> = { BACK: 'back', CLOSE: 'close overlay', URL: 'open a URL (address not read)' };
const words = (code: string): string => oneLine(code).toLowerCase().replaceAll('_', ' ');

function action({ connectionType, navigationType, destination }: NonNullable<Interaction['actions']>[number]): string[] {
  const kind = connectionType?.value, move = navigationType?.value;
  // A field that the engine does not give is no action only when the others are not there either.
  if (kind === 'NONE' || (kind === undefined && move === undefined && destination?.nodeId === undefined)) return [];
  if (kind !== undefined && kind !== 'INTERNAL_NODE') return [ENDS[kind] ?? `${words(kind)} not read`];
  // The state of a component changes: its variants say that, and a library has thousands of these.
  if (move === 'SWAP_STATE') return [];
  const how = move === undefined ? 'go to' : MOVES[move] ?? words(move);
  if (destination?.nodeId === undefined) return [`${how} a node that is not set`];
  const id = oneLine(destination.nodeId);
  if (destination.state !== 'resolved') return [`${how} [${id}], which is not in the file`];
  const name = destination.name?.trim() ? `${quote(oneLine(destination.name))} ` : '';
  return [`${how} ${name}[${id}]`];
}

/** One line for each trigger, such as `on click: navigate to "Cart" [1:2]`. A change of state has none. */
export function interactions(node: DesignNode): string[] {
  const { interactions: all = [], truncated } = node['_figlens']?.prototype ?? {};
  const lines = all.flatMap(({ trigger, actions = [] }) => {
    const done = actions.flatMap(action);
    return done.length ? [`${trigger?.value === undefined ? 'unknown trigger' : words(trigger.value)}: ${done.join(', then ')}`] : [];
  });
  return [...new Set(lines), ...(truncated ? ['more interactions not read'] : [])];
}

/** The node without its prototype. A comparison of screens is about what they show. */
export function still(node: DesignNode): DesignNode {
  const { prototype: _, ...said } = node['_figlens'] ?? {};
  return { ...node, ...(node['_figlens'] && { _figlens: said }), ...(node.children && { children: node.children.map(still) }) };
}
