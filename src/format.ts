import { isComposed, type Inset, type Spacing } from './measure.ts';
import type { DesignNode } from './node.ts';

const num = (n: number): string => String(Math.round(n * 10) / 10 + 0);

function inset(i: Inset, owner: string): string[] {
  const free = i.total - i.padding;
  return [
    ...(Math.abs(i.padding) >= 0.05 ? [`${num(i.padding)} padding in ${owner}`] : []),
    ...(Math.abs(free) >= 0.05 ? [`${num(free)} free in ${owner}`] : []),
  ];
}

function line(s: Spacing): string {
  if (s.kind === 'edge') {
    return `${s.side} → ${s.to.name}: ${num(s.visual)} = ${[`${num(s.outer)} outer`, ...inset(s.toInset, s.to.name)].join(' + ')}`;
  }
  const parts = [...inset(s.fromInset, s.from.name), `${num(s.gap)} gap`, ...inset(s.toInset, s.to.name)];
  return `${s.axis} ${s.from.name} → ${s.to.name}: ${num(s.visual)} = ${parts.join(' + ')}`;
}

/** One line per spacing, grouped by container. Containers with the same lines are listed once. */
export function formatText(root: DesignNode, spacings: Spacing[], all = false): string {
  const shown = all ? spacings : spacings.filter(isComposed);
  const containers = new Map<string, { name: string; lines: Map<string, number> }>();
  for (const s of shown) {
    const c = containers.get(s.container.id) ?? { name: s.container.name, lines: new Map<string, number>() };
    const text = line(s);
    c.lines.set(text, (c.lines.get(text) ?? 0) + 1);
    containers.set(s.container.id, c);
  }
  const groups = new Map<string, { name: string; ids: string[]; body: string }>();
  for (const [id, c] of containers) {
    const body = [...c.lines].map(([text, count]) => `  ${text}${count > 1 ? ` ×${count}` : ''}`).join('\n');
    const key = `${c.name}\n${body}`;
    const group = groups.get(key) ?? { name: c.name, ids: [], body };
    group.ids.push(id);
    groups.set(key, group);
  }
  const composed = spacings.filter(isComposed).length;
  return [
    `${root.name} [${root.id}]: ${composed} of ${spacings.length} spacings include space from inside a child`,
    ...[...groups.values()].map(g => `${g.name} [${g.ids[0]}]${g.ids.length > 1 ? ` ×${g.ids.length}` : ''}\n${g.body}`),
  ].join('\n');
}
