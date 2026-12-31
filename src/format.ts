import { componentPadding, hasInset, isComposed, outerFree, withApply, type Inset, type Unprofiled } from './measure.ts';
import type { DesignNode } from './node.ts';
import type { Applied, Result } from './profile.ts';
import { oneLine, quote } from './text.ts';

const num = (n: number): string => String(Math.round(n * 10) / 10 + 0);

/** `mark` tells the padding inside a component apart. A profile answers that, so its lines do not need it. */
function inset(i: Inset, owner: string, mark: boolean): string[] {
  const free = i.total - i.padding;
  const inside = mark ? i.component : undefined;
  const frame = i.padding - (inside?.padding ?? 0);
  return [
    ...(Math.abs(frame) >= 0.05 ? [`${num(frame)} padding in ${oneLine(owner)}`] : []),
    ...(inside && inside.padding >= 0.05 ? [`${num(inside.padding)} padding in component ${oneLine(inside.name)}`] : []),
    ...(Math.abs(free) >= 0.05 ? [`${num(free)} free in ${oneLine(owner)}`] : []),
  ];
}

/** A spacing, with the discounts when a platform was asked. */
type Line = Unprofiled | Applied;

/** True when a discount makes the spacing differ from what the design says. */
const isAdjusted = (s: Line): boolean => !!s.discounts?.length;

/**
 * The spacings that are worth a line without `--all`. The plain padding of a side is one of them when a layer placed by
 * position has a line there: alone, that line looks like the padding. A background that fills the box has none.
 */
export function shown<T extends Line>(spacings: T[]): T[] {
  const sideOf = (s: Line): string | undefined => s.kind === 'edge' ? `${s.container.id} ${s.side}` : undefined;
  const placed = new Set(spacings.flatMap(s => s.kind === 'edge' && s.position !== undefined && s.visual !== 0 ? [sideOf(s)] : []));
  return spacings.filter(s => isComposed(s) || isAdjusted(s) || placed.has(sideOf(s)));
}

function applied(s: Line): string {
  if (s.discounts) return ` → ${s.conflict ? 'conflict' : 'apply'} ${num(s.apply)}`;
  const { apply, applyWithoutBoxes } = withApply(s);
  if (apply === undefined) return '';
  if (componentPadding(s) < 0.05) return ` → apply ${num(apply)}`;
  // Code without the box of the component, neither its padding nor its size, needs the other number.
  const without = applyWithoutBoxes === undefined ? '' : `, ${num(applyWithoutBoxes)} without them`;
  return ` → apply ${num(apply)} between boxes${without}`;
}

function line(s: Line): string {
  const mark = !s.discounts;
  if (s.kind === 'edge') {
    const free = outerFree(s);
    const parts = [
      ...(s.position === undefined ? [] : [`${num(s.position)} position`]),
      ...(Math.abs(s.outerPadding) >= 0.05 ? [`${num(s.outerPadding)} padding`] : []),
      ...(Math.abs(free) >= 0.05 ? [`${num(free)} free`] : []),
      ...inset(s.toInset, s.to.name, mark),
    ];
    return `${s.side} → ${oneLine(s.to.name)}: ${num(s.visual)} = ${parts.join(' + ') || '0'}${applied(s)}`;
  }
  const gap = `${num(s.gap)} ${s.gapSource === 'declared' ? '' : `${s.gapSource} `}gap`;
  const parts = [...inset(s.fromInset, s.from.name, mark), gap, ...inset(s.toInset, s.to.name, mark)];
  return `${s.axis} ${s.lines ? 'lines ' : ''}${oneLine(s.from.name)} → ${oneLine(s.to.name)}: ${num(s.visual)} = ${parts.join(' + ')}${applied(s)}`;
}

/** A container without auto layout with more distinct derived lines than this gets a summary. */
const CROWDED = 8;
const VALUES = 6;

/** A derived gap with nothing from inside the children: only its value is news. */
const isPlainDerived = (s: Line): boolean => s.kind === 'pair' && s.gapSource === 'derived' && !hasInset(s) && !isAdjusted(s);

/** One line per axis that counts the values, the most frequent first. */
function summary(spacings: Line[]): string[] {
  return (['x', 'y'] as const).flatMap(axis => {
    const counts = new Map<string, number>();
    const pairs = spacings.filter(s => s.kind === 'pair' && s.axis === axis);
    for (const s of pairs) counts.set(num(s.visual), (counts.get(num(s.visual)) ?? 0) + 1);
    if (!pairs.length) return [];
    const sorted = [...counts].sort((a, b) => b[1] - a[1]);
    const rest = sorted.length - VALUES;
    const values = sorted.slice(0, VALUES).map(([value, count]) => `${value}${count > 1 ? ` ×${count}` : ''}`);
    return [`${axis} ${pairs.length} derived gaps: ${values.join(', ')}${rest > 0 ? `, ${rest} more values` : ''} (--all lists them)`];
  });
}

/** One line per spacing, grouped by container. Containers with the same lines are listed once. */
export function formatText(root: DesignNode, spacings: Line[], all = false, names: Partial<Pick<Result, 'noProfile' | 'unidentified'> & { sameName: string[] }> = {}): string {
  const listed = all ? spacings : shown(spacings);
  const containers = new Map<string, Line[]>();
  for (const s of listed) containers.set(s.container.id, [...containers.get(s.container.id) ?? [], s]);
  const bodyOf = (list: Line[]): string => {
    const plain = list.filter(isPlainDerived);
    const crowded = !all && new Set(plain.map(line)).size > CROWDED;
    const lines = new Map<string, number>();
    for (const s of crowded ? list.filter(item => !isPlainDerived(item)) : list) {
      const text = line(s);
      lines.set(text, (lines.get(text) ?? 0) + 1);
    }
    return [
      ...[...lines].map(([text, count]) => `${text}${count > 1 ? ` ×${count}` : ''}`),
      ...(crowded ? summary(plain) : []),
    ].map(text => `  ${text}`).join('\n');
  };
  const groups = new Map<string, { name: string; ids: string[]; body: string }>();
  for (const [id, list] of containers) {
    const name = list[0]!.container.name, body = bodyOf(list);
    const key = `${name}\n${body}`;
    const group = groups.get(key) ?? { name, ids: [], body };
    group.ids.push(id);
    groups.set(key, group);
  }
  const composed = spacings.filter(hasInset).length;
  return [
    `${oneLine(root.name)} [${root.id}]: ${composed} of ${spacings.length} spacings include space from inside a child`,
    ...[...groups.values()].map(g => `${oneLine(g.name)} [${g.ids[0]}]${g.ids.length > 1 ? ` ×${g.ids.length}` : ''}\n${g.body}`),
    ...(names.noProfile?.length ? [`no profile: ${names.noProfile.map(quote).join(', ')}`] : []),
    ...(names.unidentified?.length ? [`unidentified components: ${names.unidentified.map(quote).join(', ')}`] : []),
    ...(names.sameName?.length ? [`same name, different components: ${names.sameName.map(quote).join(', ')}`] : []),
  ].join('\n');
}
