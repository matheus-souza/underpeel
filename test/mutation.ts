/** One alteration at a time on many layers of real screens: what the comparison says about each one. */
import { compare, type Change } from '../src/compare.ts';
import type { DesignNode, Paint } from '../src/node.ts';

/** Without names, Auto Layout and links to components. */
export function mess(node: DesignNode): DesignNode {
  const { layoutMode: _, component: __, componentKey: ___, componentProperties: ____, children, ...rest } = node;
  return { ...rest, name: '', type: node.type === 'INSTANCE' ? 'FRAME' : node.type, ...(children ? { children: children.map(mess) } : {}) };
}

export function move(node: DesignNode, dx: number, dy: number): void {
  if (node.absoluteBoundingBox) { node.absoluteBoundingBox.x += dx; node.absoluteBoundingBox.y += dy; }
  node.children?.forEach(child => move(child, dx, dy));
}

const shown = (n: DesignNode): boolean => n.visible !== false && n.opacity !== 0;
const paint = (list: Paint[] | undefined): Paint | undefined => list?.find(p => p.visible !== false && (p.opacity ?? 1) > 0);
const inside = (n: DesignNode): DesignNode[] => [n, ...(n.children ?? []).filter(shown).flatMap(inside)];
const isAuto = (n: DesignNode): boolean => n.layoutMode === 'HORIZONTAL' || n.layoutMode === 'VERTICAL';
const BOXES = new Set(['FRAME', 'INSTANCE', 'COMPONENT', 'RECTANGLE']);
const DRAWN = new Set(['VECTOR', 'BOOLEAN_OPERATION', 'GROUP', 'ELLIPSE', 'LINE', 'STAR', 'REGULAR_POLYGON']);
const OTHER_TYPE: Record<string, string> = { RECTANGLE: 'ELLIPSE', ELLIPSE: 'RECTANGLE', VECTOR: 'STAR' };

/** What a person sees of a layer and of its inside: two siblings that are equal in this can change places unseen. */
const look = (n: DesignNode): string => JSON.stringify(inside(n).map(c => [c.type, c.characters, c.componentKey, c.componentProperties, c.fills]));

/** A layer and the layer that holds it. */
interface Place { node: DesignNode; parent: DesignNode }

export interface Kind {
  name: string;
  /** Without names, Auto Layout and components: the only trees where a layer can move with no declared change. */
  free?: true;
  fits(place: Place): boolean;
  /** Changes the tree, and returns the layers that the answer can name. */
  apply(place: Place): string[];
  /** What the line about the layer says. */
  says: RegExp;
  /** A color of a text changes too, on another layer: both have to be said. */
  paired?: true;
}

const own = (place: Place): string[] => [place.node.id];
const next = ({ node, parent }: Place): DesignNode | undefined => parent.children!.filter(shown)[parent.children!.filter(shown).indexOf(node) + 1];

export const KINDS: Kind[] = [
  {
    name: 'text', says: /^text |: ".*" → /,
    fits: ({ node }) => node.type === 'TEXT' && !!node.characters?.trim(),
    apply: place => { place.node.characters += ' changed'; return own(place); },
  },
  {
    name: 'color', says: /^(fill|stroke) /,
    fits: ({ node }) => paint(node.fills)?.type === 'SOLID',
    apply: place => { paint(place.node.fills)!.color = { r: 0.07, g: 0.2, b: 0.33, a: 1 }; delete paint(place.node.fills)!.boundVariables; return own(place); },
  },
  {
    name: 'icon', says: /^component /,
    fits: ({ node }) => node.type === 'INSTANCE' && !!node.componentKey && inside(node).slice(1).length > 0
      && inside(node).slice(1).every(c => DRAWN.has(c.type)),
    apply: place => { place.node.componentKey += ' other'; place.node.component += ' other'; return own(place); },
  },
  {
    name: 'indent', says: /padding left|space left|^left /,
    fits: ({ node }) => isAuto(node) && !!node.children?.some(shown),
    apply: ({ node }) => {
      node.paddingLeft = (node.paddingLeft ?? 0) + 24;
      node.children!.forEach(child => move(child, 24, 0));
      return inside(node).map(c => c.id);
    },
  },
  {
    name: 'side margin', free: true, says: /^left |space |^w /,
    fits: ({ node, parent }) => parent.children!.filter(shown).length > 1 && !!node.absoluteBoundingBox,
    // In a row, the line is the space of its holder to the layer before it.
    apply: place => { move(place.node, 24, 0); return [...inside(place.node).map(c => c.id), place.parent.id]; },
  },
  {
    name: 'wrapped and moved', says: /^left |padding |space /,
    fits: ({ node, parent }) => isAuto(parent) && !!node.absoluteBoundingBox && node.layoutPositioning !== 'ABSOLUTE',
    apply: ({ node, parent }) => {
      const box = node.absoluteBoundingBox!;
      const wrapper: DesignNode = { id: `${node.id}w`, name: '', type: 'FRAME', absoluteBoundingBox: { ...box, width: box.width + 12 }, children: [node] };
      parent.children!.splice(parent.children!.indexOf(node), 1, wrapper);
      move(node, 12, 0);
      return [...inside(node).map(c => c.id), wrapper.id, parent.id];
    },
  },
  {
    name: 'radius', says: /^radius /,
    fits: ({ node }) => BOXES.has(node.type) && !!(paint(node.fills) ?? paint(node.strokes)),
    apply: place => { Object.assign(place.node, { cornerRadius: 13, rectangleCornerRadii: [13, 13, 13, 13] }); return own(place); },
  },
  {
    name: 'image', says: /another image/,
    fits: ({ node }) => !!node.fills?.some(p => p.visible !== false && p.type === 'IMAGE'),
    apply: place => { place.node.fills!.find(p => p.visible !== false && p.type === 'IMAGE')!.imageRef = 'another'; return own(place); },
  },
  {
    name: 'type', says: /^type /,
    fits: ({ node }) => node.type in OTHER_TYPE && !!(paint(node.fills) ?? paint(node.strokes)),
    apply: place => { place.node.type = OTHER_TYPE[place.node.type]!; return own(place); },
  },
  {
    name: 'order', says: /^moved: |^layer order|^space /,
    fits: place => {
      const after = next(place);
      return isAuto(place.parent) && !!after && look(after) !== look(place.node)
        && [place.node, after].every(n => n.layoutPositioning !== 'ABSOLUTE');
    },
    apply: place => {
      const after = next(place)!, { node, parent } = place;
      const axis = parent.layoutMode === 'VERTICAL' ? 'y' : 'x', length = axis === 'y' ? 'height' : 'width';
      const one = node.absoluteBoundingBox!, two = after.absoluteBoundingBox!;
      const gap = two[axis] - one[axis] - one[length];
      const forward = two[length] + gap, back = two[axis] - one[axis];
      move(node, axis === 'x' ? forward : 0, axis === 'y' ? forward : 0);
      move(after, axis === 'x' ? -back : 0, axis === 'y' ? -back : 0);
      const list = parent.children!, i = list.indexOf(node), j = list.indexOf(after);
      [list[i], list[j]] = [after, node];
      return [node.id, after.id, parent.id];
    },
  },
];

const resize = (side: 'width' | 'height'): Pick<Kind, 'fits' | 'apply' | 'says'> => ({
  // The space between the box and what it holds says it too.
  says: side === 'width' ? /^w |^space (left|right)/ : /^h |^space (top|bottom)/,
  // A flat line has no height to change.
  fits: ({ node }) => (node.absoluteBoundingBox?.[side] ?? 0) > 0.5 && !!(paint(node.fills) ?? paint(node.strokes)),
  apply: place => { place.node.absoluteBoundingBox![side] += 16; return own(place); },
});

const restyle = (change: (style: NonNullable<DesignNode['style']>) => void): Pick<Kind, 'fits' | 'apply' | 'says'> => ({
  says: /^font/,
  fits: ({ node }) => node.type === 'TEXT' && !!node.style?.fontSize,
  apply: place => { change(place.node.style!); return own(place); },
});

KINDS.push(
  {
    name: 'gap', says: /^space |^item spacing/,
    fits: ({ node }) => isAuto(node) && node.primaryAxisAlignItems !== 'SPACE_BETWEEN' && node.layoutWrap !== 'WRAP'
      && (node.children?.filter(shown).length ?? 0) > 1,
    apply: ({ node }) => {
      const axis = node.layoutMode === 'VERTICAL' ? 'y' : 'x';
      node.itemSpacing = (node.itemSpacing ?? 0) + 8;
      node.children!.filter(shown).forEach((child, i) => move(child, axis === 'x' ? 8 * i : 0, axis === 'y' ? 8 * i : 0));
      return [node.id];
    },
  },
  { name: 'width', ...resize('width') },
  { name: 'height', ...resize('height') },
  { name: 'font size', ...restyle(style => { style.fontSize! += 2; }) },
  { name: 'font style', ...restyle(style => { style.fontStyle = 'Condensed'; }) },
);
for (const name of ['indent', 'gap', 'width', 'height', 'font style']) {
  KINDS.push({ ...KINDS.find(kind => kind.name === name)!, name: `color + ${name}`, paired: true });
}

/** The layers that a person sees, each with its holder. The screen itself is not one. */
const places = (node: DesignNode): Place[] => (node.children ?? []).filter(shown).flatMap(child => [{ node: child, parent: node }, ...places(child)]);

/** A line that can follow from a change next to it: a space, a place or a size. A new order is not one. */
const EFFECT = /^(space |left |top |w |h |padding |item spacing|now clips|no longer clips)/;

/** `locked`: no line says it, and the answer lists the layer as one that differs in what is not read. */
export interface Count { applied: number; lost: string[]; locked: number; effects: number; noise: string[] }

const EMPTY = { styles: {}, components: {}, variables: {} };

/** Every kind on up to `most` layers of each screen, spread over the screen. */
export function mutate(screens: DesignNode[], most: number): Record<string, Count> {
  const counts: Record<string, Count> = {};
  for (const kind of KINDS) {
    const count: Count = counts[kind.name] = { applied: 0, lost: [], locked: 0, effects: 0, noise: [] };
    for (const screen of screens) {
      const base = kind.free ? mess(screen) : screen;
      const all = places(base).flatMap((place, i) => kind.fits(place) ? [i] : []);
      const step = Math.max(1, all.length / most);
      for (let at = 0; Math.floor(at) < all.length; at += step) {
        const copy = structuredClone(base);
        // The screen of the copy has another id.
        const place = places(copy)[all[Math.floor(at)]!]!;
        // The color goes on the first text outside the layer that the other alteration changes.
        const colored = kind.paired ? places(copy).map(p => p.node).find(n => n.type === 'TEXT' && paint(n.fills)?.type === 'SOLID'
          && !inside(place.node).includes(n)) : undefined;
        if (kind.paired && !colored) continue;
        if (colored) paint(colored.fills)!.color = { r: 0.07, g: 0.2, b: 0.33, a: 1 };
        const targets = kind.apply(place).map(id => id === base.id ? 'copy' : id);
        const answer = compare({ document: base }, [{ document: { ...copy, id: 'copy' } }], EMPTY);
        const named = (c: Change): boolean => (c.ids ?? [c.id]).some(id => targets.includes(id));
        const where = `${screen.id} ${targets[0]}`;
        count.applied++;
        const isColor = (c: Change): boolean => !!colored && (c.ids ?? [c.id]).includes(colored.id);
        const lined = answer.changes.some(c => named(c) && c.details.some(d => kind.says.test(d)));
        const locked = !lined && !!answer.screens[0]!.unread?.some(id => targets.includes(id));
        if (locked) count.locked++;
        if (!(lined || locked) || (colored && !answer.changes.some(c => isColor(c) && c.details.some(d => d.startsWith('fill '))))) {
          count.lost.push(`${where}: ${JSON.stringify(answer.changes.map(c => [c.id, c.details])).slice(0, 300)}`);
        }
        for (const change of answer.changes) {
          if (named(change) && change.details.some(d => kind.says.test(d))) continue;
          if (isColor(change) && change.details.every(d => d.startsWith('fill '))) continue;
          if (change.kind === 'change' && change.details.every(d => EFFECT.test(d))) count.effects++;
          else count.noise.push(`${where}: ${change.kind} ${change.id} ${change.details.join('; ').slice(0, 200)}`);
        }
        const unread = answer.screens[0]!.unread?.filter(id => !targets.includes(id)) ?? [];
        if (unread.length) count.noise.push(`${where}: unread ${unread.slice(0, 5).join(' ')}`);
      }
    }
  }
  return counts;
}

export const table = (counts: Record<string, Count>): string => Object.entries(counts)
  .map(([name, c]) => `${name}: ${c.applied} applied, ${c.lost.length} lost, ${c.locked} locked, ${c.noise.length} noise, ${c.effects} effects`).join('\n');
