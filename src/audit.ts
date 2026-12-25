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

function line({ spacing: s, nearest }: Deviation): string {
  const where = s.kind === 'pair' ? `${s.axis} ${oneLine(s.from.name)} → ${oneLine(s.to.name)}` : `${s.side} → ${oneLine(s.to.name)}`;
  return `${where}: ${num(s.visual)}, scale ${nearest.join(' or ')}`;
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
    `${oneLine(root.name)} [${root.id}]: ${deviations.length} of ${checked} spacings off scale`
      + (skipped ? `, ${skipped} skipped (size, alignment or position sets them)` : ''),
    ...[...lines.values()].map(l => `${oneLine(l.name)} [${l.id}] ${l.text}${l.count > 1 ? ` ×${l.count}` : ''}`),
  ].join('\n');
}
