import type { Config } from './config.ts';
import type { Chains, Side, Spacing } from './measure.ts';

/** The inset that each component already has in code, on one platform. */
export type Profile = NonNullable<Config['profiles']>[string];

export interface Discount { component: string; side: Side; value: number }

export type Applied = Spacing & {
  /** What to write in code: the visual spacing minus the discounts. */
  apply: number;
  discounts: Discount[];
  /** Set when `apply` is negative: the components already take more space than the design. */
  conflict?: true;
};

/** Takes from each spacing what the components next to it already add in code. */
export function applyProfile(spacings: Spacing[], chains: Chains, profile: Profile): { spacings: Applied[]; noProfile: string[] } {
  const noProfile = new Set<string>();
  const applied = spacings.map((spacing): Applied => {
    const discounts: Discount[] = [];
    for (const { side, components } of chains.get(spacing) ?? []) {
      // The chain goes from the outside in. A profile already covers what is inside its component.
      const component = components.find(name => Object.hasOwn(profile, name));
      if (component === undefined) {
        if (components[0] !== undefined) noProfile.add(components[0]);
        continue;
      }
      const value = profile[component]![side] ?? 0;
      if (value > 0) discounts.push({ component, side, value });
    }
    const apply = Math.round(discounts.reduce((rest, d) => rest - d.value, spacing.visual) * 100) / 100 + 0;
    // A smaller negative value prints as 0.
    return { ...spacing, apply, discounts, ...(apply <= -0.05 ? { conflict: true as const } : {}) };
  });
  return { spacings: applied, noProfile: [...noProfile] };
}
