import type { Config } from './config.ts';
import { codeValue, type Chains, type Side, type Spacing, type Step } from './measure.ts';
import type { DesignNode } from './node.ts';

/** The inset that each component already has in code, on one platform. */
export type Profile = NonNullable<Config['profiles']>[string];

export interface Discount { component: string; side: Side; value: number }

export type Applied = Spacing & {
  /** What to write in code: see `codeValue`. */
  apply: number;
  discounts: Discount[];
  /** Set when a discount takes `apply` below zero: the components already take more space than the design. */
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

  type Found = Discount & { limit?: number };
  const taken = (d: Found | null | undefined): number => d ? Math.min(d.value, d.limit ?? d.value) : 0;

  const discountOf = (path: Step[], side: Side): Found | null => {
    for (const { name, layer, limit } of path) {
      // The path goes from the outside in. A profile already covers what is inside its component.
      if (name === null) unidentified.add(layer);
      else if (Object.hasOwn(profile, name)) return { component: name, side, value: profile[name]![side] ?? 0, ...(limit === undefined ? {} : { limit }) };
    }
    const outer = path.find(step => step.name !== null)?.name;
    if (outer) noProfile.add(outer);
    return null;
  };

  const applied = spacings.map((spacing): Applied => {
    const found = (chains.get(spacing) ?? []).flatMap(({ side, paths }) => {
      // With several nodes equally close, only what all of them have in code can go.
      const [least] = paths.map(path => discountOf(path, side)).sort((a, b) => taken(a) - taken(b));
      return least && least.value > 0 ? [least] : [];
    });
    const apply = codeValue(spacing, found);
    const discounts = found.map(({ component, side, value }): Discount => ({ component, side, value }));
    // A smaller negative value prints as 0. A negative value that the discounts do not change is not a conflict.
    const conflict = apply <= -0.05 && apply < codeValue(spacing);
    return { ...spacing, apply, discounts, ...(conflict ? { conflict: true as const } : {}) };
  });
  return { spacings: applied, noProfile: [...noProfile], unidentified: [...unidentified] };
}
