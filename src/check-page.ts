/** Compares the spacings of `measure` with the places of the same layers in a page. It is pure. */
import type { Side } from './measure.ts';
import type { DesignNode } from './node.ts';
import type { Page, Rect } from './page.ts';
import { around, idsOf, leavesOf, pairPage, type Fit, type Leaf } from './pair-page.ts';
import { AXIS, isFlexible, limitsOf, summary, type Check, type Difference, type Limits } from './spacing.ts';

export interface PageCheck extends Check {
  /** The layers that the page does not show, or that nothing tells apart there. */
  missing: { id: string; name: string }[];
  /** False when the page has too few of the layers. */
  compared: boolean;
  layers: number;
  /** Set for the tree of an app. */
  native?: true;
  /** Set when the widths differ by more than 1 px: a flexible space then differs too. */
  widths?: { design: number; page: number };
}

/** Below this part of the layers, the page has other content, and any value is a guess. */
const ENOUGH = 0.6;
const TOLERANCE = 1;
/** Rounding of the boxes of a browser. */
const ROUNDING = 0.05;

const sideOf = (b: Rect, side: Side): number =>
  side === 'left' ? b[0] : side === 'top' ? b[1] : side === 'right' ? b[0] + b[2] : b[1] + b[3];
/** Start and end of a box on an axis. */
const span = (b: Rect, axis: 'x' | 'y'): [number, number] => axis === 'x' ? [b[0], b[0] + b[2]] : [b[1], b[1] + b[3]];

/** The value of each spacing in the page. Undefined when the page does not tell it. */
export function valuesOf(root: DesignNode, limits: Limits[], fits: Map<Leaf, Fit>, page: Page): (number | undefined)[] {
  const known = new Map([...fits].flatMap(([leaf, fit]) => leaf.ids.map(id => [id, { leaf, fit }] as const)));
  const boxOf = (fit: Fit): Rect => around(fit.items.map(i => page.items[i]!.box));
  const place = (node: DesignNode, side: Side): number | undefined => {
    if (node.id === root.id) return page.open?.includes(side) ? undefined : sideOf(page.root, side);
    const hit = known.get(node.id);
    if (!hit?.fit.sure) return undefined;
    const { leaf, fit } = hit, box = boxOf(fit), axis = AXIS[side];
    if (fit.items.some(i => page.items[i]!.loose?.includes(axis))) return undefined;
    // An image larger than in the design can have a padding inside, as an icon with a place to touch.
    if (page.native && leaf.kind === 'image' && Math.abs(box[axis === 'x' ? 2 : 3] - leaf.box[axis === 'x' ? 2 : 3]) > TOLERANCE) return undefined;
    if (leaf.kind === 'text' && AXIS[side] === 'x' && !fit.whole) {
      // Another text, or one in a wider box, says where it is only on the side that it is aligned to.
      const kept = { LEFT: 'left', JUSTIFIED: 'left', RIGHT: 'right' }[node.style?.textAlignHorizontal ?? 'LEFT'];
      if (kept !== side) return undefined;
    }
    if (leaf.kind !== 'image') return sideOf(box, side);
    const { ink } = page.items[fit.items[0]!]!, own = node.absoluteBoundingBox!;
    return ink ? sideOf(ink, side) : sideOf(box, side) + sideOf([own.x, own.y, own.width, own.height], side) - sideOf(leaf.box, side);
  };
  /** The side of a group of layers that reaches farthest into the space. One that is not found can be that one. */
  const reach = (nodes: DesignNode[], side: Side, last: boolean): number | undefined => {
    const all = nodes.map(node => place(node, side));
    return all.includes(undefined) ? undefined : (last ? Math.max : Math.min)(...all as number[]);
  };
  const across = (node: DesignNode, axis: 'x' | 'y'): [number, number] => {
    const fit = known.get(node.id)?.fit;
    return span(fit && node.id !== root.id ? boxOf(fit) : page.root, axis === 'x' ? 'y' : 'x');
  };
  /**
   * True when the two sides face each other in the page too, with nothing between them. Layers in a row can share a
   * side: then each one is seen alone, and one that faces nothing says nothing.
   */
  const faces = (axis: 'x' | 'y', first: DesignNode[], second: DesignNode[], start: number, end: number): boolean => {
    const shared = first.flatMap(a => second.flatMap((b): [number, number][] => {
      const [one, other] = [across(a, axis), across(b, axis)];
      const from = Math.max(one[0], other[0]), to = Math.min(one[1], other[1]);
      return to - from > 1 ? [[from, to]] : [];
    }));
    const own = new Set([...first, ...second].flatMap(node => known.get(node.id)?.fit.items ?? []));
    return shared.length > 0 && !page.items.some(({ kind, box }, i) => {
      const [a, b] = span(box, axis), [c, d] = span(box, axis === 'x' ? 'y' : 'x');
      // A box as thin as the slack can be the border of one of the two.
      if (own.has(i) || (kind === 'box' && b - a <= 2)) return false;
      return a >= start - 1 && b <= end + 1 && shared.some(([from, to]) => Math.min(d, to) - Math.max(c, from) > 1);
    });
  };
  /** The containers with a text of another size, by axis. There, a space that takes what is left says nothing. */
  const loose = { x: new Set<string>(), y: new Set<string>() };
  /** What is in a row where a text has another height: the row can stretch it, and its bottom goes down. */
  const stretched = new Set<string>();
  const stretch = (node: DesignNode): void => {
    stretched.add(node.id);
    node.children?.filter(child => child.layoutSizingVertical === 'FILL').forEach(stretch);
  };
  const visit = (node: DesignNode, above: DesignNode[]): void => {
    const path = [...above, node], fit = node.type === 'TEXT' ? known.get(node.id)?.fit : undefined;
    if (fit && !fit.whole) path.forEach(({ id }) => loose.x.add(id));
    if (fit && !fit.high) {
      path.forEach(({ id }) => loose.y.add(id));
      for (const row of above.filter(one => one.layoutMode === 'HORIZONTAL')) {
        idsOf(row).forEach(id => loose.y.add(id));
        row.children?.forEach(stretch);
      }
    }
    node.children?.forEach(child => visit(child, path));
  };
  visit(root, []);
  return limits.map(({ spacing, sides: [[first, firstSide], [second, secondSide]] }) => {
    if (spacing.kind === 'edge' && spacing.side === 'bottom' && stretched.has(spacing.container.id)) return undefined;
    if (isFlexible(spacing, root) && loose[AXIS[firstSide]].has(spacing.container.id)) return undefined;
    const trailing = spacing.kind === 'edge' && (spacing.side === 'bottom' || spacing.side === 'right');
    const from = first.length ? reach(first, firstSide, spacing.kind === 'pair') : place(root, firstSide);
    const to = reach(second, secondSide, trailing);
    if (from === undefined || to === undefined) return undefined;
    // A button with its text as one element does not say where the text is in it.
    const [edge, content] = [first, second].map(nodes => nodes.length === 1 && known.get(nodes[0]!.id)?.fit);
    if (page.native && spacing.kind === 'edge' && edge && content && boxOf(edge).every((value, i) => value === boxOf(content)[i])) return undefined;
    const [start, end] = trailing ? [to, from] : [from, to];
    if (!faces(AXIS[firstSide], first.length ? first : [root], second, start, end)) return undefined;
    return trailing ? from - to : to - from;
  });
}

export function checkPage(root: DesignNode, page: Page, ignore: string[] = []): PageCheck {
  // First, because it refuses a node that is too large, and the measure of one takes long.
  const leaves = leavesOf(root), fits = pairPage(root, leaves, page);
  const { limits, ignored } = limitsOf(root, ignore);
  // The node itself is the page, or the element that the script was given.
  const wanted = leaves.filter(leaf => !ignored.has(leaf.node.id) && leaf.node.id !== root.id);
  const missing = wanted.filter(leaf => !fits.has(leaf)).map(({ node: { id, name } }) => ({ id, name }));
  const compared = wanted.length - missing.length >= ENOUGH * wanted.length;
  const values = compared ? valuesOf(root, limits, fits, page) : [];
  const insets = new Set([...fits].flatMap(([leaf, fit]) => fit.items.some(i => page.items[i]!.inset) ? leaf.ids : []));
  const differences = limits.flatMap(({ spacing, sides }, i): Difference[] => {
    const value = values[i];
    if (value === undefined || Math.abs(value - spacing.visual) <= TOLERANCE + ROUNDING) return [];
    const change = Math.round((value - spacing.visual) * 10) / 10;
    const inset = change < 0 && sides.some(([nodes]) => nodes.some(({ id }) => insets.has(id)));
    return [{ spacing, design: spacing.visual, screen: Math.round(value * 10) / 10, change, ...(inset && { inset }) }];
  });
  const { width } = root.absoluteBoundingBox!;
  return {
    ...summary(root, differences),
    total: limits.length, checked: values.filter(value => value !== undefined).length, estimated: 0, notFound: 0,
    missing, layers: wanted.length, compared, ...(page.native && { native: true as const }),
    ...(Math.abs(page.root[2] - width) > TOLERANCE && { widths: { design: width, page: page.root[2] } }),
  };
}
