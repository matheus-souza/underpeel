import { isDeclared, type Spacing } from './measure.ts';
import { oneLine } from './text.ts';

/** Kept here so that the audit does not depend on how measure.ts rounds. */
const TOLERANCE = 0.5;

export interface Deviation {
  spacing: Spacing;
  /** The accepted value closest to the visual spacing. Both values on a tie. */
  nearest: number[];
}

export interface Audit {
  deviations: Deviation[];
  /** Spacings compared with the scale. */
  checked: number;
  /** Spacings that are not all padding and gap: size, alignment, overlap or position sets them. */
  skipped: number;
}

/** Compares the visual spacing with the accepted values. */
export function audit(spacings: Spacing[], scale: number[]): Audit {
  const values = [...new Set(scale)].sort((a, b) => a - b);
  const decisions = spacings.filter(isDeclared);
  const deviations = decisions.flatMap(spacing => {
    const best = Math.min(...values.map(v => Math.abs(spacing.visual - v)));
    // Visual spacings have two decimals: a smaller difference between distances is float noise.
    if (best < TOLERANCE + 0.001) return [];
    return [{ spacing, nearest: values.filter(v => Math.abs(spacing.visual - v) - best < 0.001) }];
  });
  return { deviations, checked: decisions.length, skipped: spacings.length - decisions.length };
}

const num = (n: number): string => String(Math.round(n * 10) / 10 + 0);

const where = (s: Spacing): string =>
  s.kind === 'pair' ? `${s.axis} ${oneLine(s.from.name)} → ${oneLine(s.to.name)}` : `${s.side} → ${oneLine(s.to.name)}`;

const rootName = (root: { id: string; name: string }): string => `${oneLine(root.name)} [${root.id}]`;
const skippedPart = (skipped: number): string => skipped ? `, ${skipped} skipped (size, alignment or position sets them)` : '';

function line({ spacing: s, nearest }: Deviation): string {
  return `${where(s)}: ${num(s.visual)}, scale ${nearest.join(' or ')}`;
}

/** A summary line, then one line per distinct deviation. Equal ones share the id of the first container. */
export function formatAudit(root: { id: string; name: string }, { deviations, checked, skipped }: Audit): string {
  const lines = new Map<string, { id: string; count: number; name: string; text: string }>();
  for (const d of deviations) {
    const { id, name } = d.spacing.container;
    const text = line(d);
    const key = `${name}\n${text}`;
    const entry = lines.get(key) ?? { id, name, text, count: 0 };
    entry.count++;
    lines.set(key, entry);
  }
  return [
    `${rootName(root)}: ${deviations.length} of ${checked} spacings off scale${skippedPart(skipped)}`,
    ...[...lines.values()].map(l => `${oneLine(l.name)} [${l.id}] ${l.text}${l.count > 1 ? ` ×${l.count}` : ''}`),
  ].join('\n');
}

/** A list of values longer than this is cut, unless all of them are asked for. */
export const MAX_VALUES = 20;

export interface Value {
  value: number;
  count: number;
  /** The parts of the occurrences that add two or more of them, such as "16 + 12". The others are one part. */
  sums: { parts: string; count: number }[];
  /** One of the occurrences with one part, or else one with the most frequent sum. */
  example: Spacing;
}

export interface Survey {
  values: Value[];
  /** Declared spacings, so the ones that the values count. */
  checked: number;
  skipped: number;
}

/** The parts that add up to a declared spacing, such as "16 + 12", or nothing when there is only one. */
function sumOf(s: Spacing): string {
  const parts = s.kind === 'pair' ? [s.fromInset.total, s.gap, s.toInset.total] : [s.outer, s.toInset.total];
  const shown = parts.filter(n => Math.abs(n) >= 0.05);
  return shown.length > 1 ? shown.map(num).join(' + ') : '';
}

/** Counts the values that the design declares, the most frequent first and then the smallest. */
export function survey(spacings: Spacing[]): Survey {
  const decisions = spacings.filter(isDeclared);
  const found = new Map<string, Map<string, Spacing[]>>();
  for (const s of decisions) {
    const value = num(s.visual), sum = sumOf(s);
    const sums = found.get(value) ?? new Map<string, Spacing[]>();
    found.set(value, sums.set(sum, [...sums.get(sum) ?? [], s]));
  }
  const values = [...found].map(([value, groups]): Value => {
    // Stable sorts: equal counts keep the order of the measure.
    const sums = [...groups].filter(([parts]) => parts).sort((a, b) => b[1].length - a[1].length);
    return {
      value: Number(value),
      count: [...groups.values()].reduce((total, list) => total + list.length, 0),
      sums: sums.map(([parts, list]) => ({ parts, count: list.length })),
      example: (groups.get('') ?? sums[0]![1])[0]!,
    };
  });
  values.sort((a, b) => b.count - a.count || a.value - b.value);
  return { values, checked: decisions.length, skipped: spacings.length - decisions.length };
}

function valueLine({ value, count, sums, example }: Value): string {
  const only = sums.length === 1 && sums[0]!.count === count ? ` = ${sums[0]!.parts}` : '';
  const mix = only || !sums.length ? '' : ` (${sums.map(s => `${s.parts} ×${s.count}`).join(', ')})`;
  const { id, name } = example.container;
  return `${num(value)}${only} ×${count}${mix}: ${oneLine(name)} [${id}] ${where(example)}`;
}

/** A summary line, the gap variables of the file, then one line per value. No value is judged. */
export function formatValues(root: { id: string; name: string }, { values, checked, skipped }: Survey, variables: number[], all = false): string {
  const shown = all ? values : values.slice(0, MAX_VALUES);
  const left = values.length - shown.length;
  return [
    `${rootName(root)}: no scale, ${values.length} values in ${checked} declared spacings${skippedPart(skipped)}`,
    ...(variables.length ? [`gap variables in this file: ${variables.map(num).join(', ')}`] : []),
    ...shown.map(valueLine),
    ...(left ? [`${left} rarer values left out (--all lists them)`] : []),
  ].join('\n');
}
