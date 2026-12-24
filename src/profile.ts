import type { Config } from './config.ts';
import type { Chains, Side, Spacing, Step } from './measure.ts';
import type { DesignNode } from './node.ts';

/** The inset that each component already has in code, on one platform. */
export type Profile = NonNullable<Config['profiles']>[string];

export interface Discount { component: string; side: Side; value: number }

export type Applied = Spacing & {
  /** What to write in code: the visual spacing minus the discounts. */
  apply: number;
  discounts: Discount[];
  /** Set when a discount makes `apply` negative: the components already take more space than the design. */
  conflict?: true;
};

export interface Result {
  spacings: Applied[];
  /** Components without a profile. They get no discount. */
  noProfile: string[];
  /** Layers that are components, but the file does not say which. */
  unidentified: string[];
}

/** Names of the profile that two or more different components have under `root`. Hidden layers do not count. */
export function sharedNames(root: DesignNode, profile: Profile): string[] {
  const components = new Map<string, Set<string>>();
  const walk = ({ visible, opacity, component, componentKey, children }: DesignNode): void => {
    if (visible === false || opacity === 0) return;
    if (component && componentKey && Object.hasOwn(profile, component)) {
      components.set(component, (components.get(component) ?? new Set()).add(componentKey));
    }
    children?.forEach(walk);
  };
  walk(root);
  return [...components].filter(([, keys]) => keys.size > 1).map(([name]) => name);
}

/** Takes from each spacing what the components next to it already add in code. */
export function applyProfile(spacings: Spacing[], chains: Chains, profile: Profile): Result {
  const noProfile = new Set<string>(), unidentified = new Set<string>();

  const discountOf = (path: Step[], side: Side): Discount | null => {
    for (const { name, layer } of path) {
      // The path goes from the outside in. A profile already covers what is inside its component.
      if (name === null) unidentified.add(layer);
      else if (Object.hasOwn(profile, name)) return { component: name, side, value: profile[name]![side] ?? 0 };
    }
    const outer = path.find(step => step.name !== null)?.name;
    if (outer) noProfile.add(outer);
    return null;
  };

  const applied = spacings.map((spacing): Applied => {
    const discounts = (chains.get(spacing) ?? []).flatMap(({ side, paths }) => {
      // With several nodes equally close, only what all of them have in code can go.
      const [least] = paths.map(path => discountOf(path, side)).sort((a, b) => (a?.value ?? 0) - (b?.value ?? 0));
      return least && least.value > 0 ? [least] : [];
    });
    const apply = Math.round(discounts.reduce((rest, d) => rest - d.value, spacing.visual) * 100) / 100 + 0;
    // A smaller negative value prints as 0.
    return { ...spacing, apply, discounts, ...(discounts.length && apply <= -0.05 ? { conflict: true as const } : {}) };
  });
  return { spacings: applied, noProfile: [...noProfile], unidentified: [...unidentified] };
}
