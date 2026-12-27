import type { Spacing } from './measure.ts';
import type { DesignNode } from './node.ts';
import { oneLine } from './text.ts';

/** One response to ask for, in place of a response that is too large. */
export interface Part {
  id: string;
  name: string;
  /** What to add to the same command, after the id. */
  args: string[];
  spacings: number;
  /** The size of that response. */
  bytes: number;
}

/** Each spacing goes to one part: the node itself, or the child that holds its container. Empty parts are left out. */
export function split<T extends Spacing>(root: DesignNode, spacings: T[]): { node: DesignNode; own: boolean; spacings: T[] }[] {
  const owner = new Map<string, DesignNode>();
  const claim = (node: DesignNode, child: DesignNode): void => {
    owner.set(node.id, child);
    node.children?.forEach(inner => claim(inner, child));
  };
  owner.set(root.id, root);
  root.children?.forEach(child => claim(child, child));
  const lists = new Map<DesignNode, T[]>([root, ...root.children ?? []].map(node => [node, []]));
  for (const spacing of spacings) lists.get(owner.get(spacing.container.id)!)!.push(spacing);
  return [...lists].filter(([, list]) => list.length).map(([node, list]) => ({ node, own: node === root, spacings: list }));
}

/**
 * The map in text. `detail` is the text of the whole, and `empty` is the same with no spacing: their first line is the
 * summary, and the other lines of `empty` are warnings about the whole. `command` shows the form to run, when the
 * command that was run does not have the file.
 */
export function formatMap(detail: string, empty: string, reason: string, parts: Part[], command?: string): string {
  return [
    detail.split('\n')[0],
    `incomplete: ${reason}. Measure one line at a time: add the flags after its id to the same command${command ? `, as ${command}` : ''}.`,
    ...parts.map(p => `[${p.id}] ${p.args.join(' ')}  ${oneLine(p.name)}: ${p.spacings} spacing${p.spacings === 1 ? '' : 's'}, ${p.bytes} bytes`),
    ...empty.split('\n').slice(1),
  ].join('\n');
}
