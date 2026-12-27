/** Which screens some nodes have, which of them are variations of one screen and what is not a screen. Pure. */
import { isHidden } from './measure.ts';
import type { DesignNode } from './node.ts';
import { bare } from './props.ts';
import { oneLine, quote } from './text.ts';

export interface Entry { document: DesignNode; /** The name that the person gave to this node. */ label?: string }

export interface Screen {
  id: string;
  type: string;
  label?: string;
  /** The layer name, when it says something. */
  name?: string;
  /** The first visible text, for a screen without a label or a name. */
  text?: string;
  width?: number;
  height?: number;
  ready: boolean;
  annotations: number;
  /** Its width differs from the width of the base of its group. */
  otherWidth?: true;
  warnings: string[];
}

export type Reason = 'variants of one set' | 'same name base' | 'same structure';

export interface Group {
  reason: Reason;
  /** A deduction: the file does not say it. */
  guess: boolean;
  base: string;
  /** Why this screen is the base. */
  why: 'given first' | 'top left';
  /** The set name or the name base. */
  name?: string;
  /** The base comes first. */
  screens: string[];
}

export interface Other { id: string; type: string; name?: string; texts: string[] }

export interface Component {
  name: string;
  count: number;
  /** How many different components have this name, when more than one. */
  different?: number;
  /** The values of each variant property. */
  variants: [string, string[]][];
}

export interface Screens {
  nodes: { id: string; name?: string; label?: string }[];
  hidden: number;
  groups: Group[];
  screens: Screen[];
  other: Other[];
  components: Component[];
}

/** The narrowest screen that the web guidelines ask to support, in px (WCAG 1.4.10). Narrower is a part or a note. */
const MIN_WIDTH = 320;

/** Nodes that only hold screens. */
const HOLDERS = new Set(['DOCUMENT', 'CANVAS', 'SECTION', 'COMPONENT_SET']);
const SCREEN_TYPES = new Set(['FRAME', 'COMPONENT', 'INSTANCE', 'GROUP']);
/** A name that Figma gives by itself. */
const GENERIC = /^(frame|group|rectangle|component|instance|section)( \d+)?$/i;

const meaningful = (name: string): string | undefined => name.trim() && !GENERIC.test(name.trim()) ? name.trim() : undefined;
const visible = (node: DesignNode): DesignNode[] => (node.children ?? []).filter(c => !isHidden(c));
const subtree = (node: DesignNode): DesignNode[] => [node, ...visible(node).flatMap(subtree)];
const textsOf = (node: DesignNode): string[] =>
  subtree(node).flatMap(n => n.type === 'TEXT' && n.characters?.trim() ? [n.characters.trim()] : []);
const hasImage = (node: DesignNode): boolean => node.fills?.some(p => p.visible !== false && p.type === 'IMAGE') ?? false;
const widthOf = (node: DesignNode): number => Math.round(node.absoluteBoundingBox?.width ?? 0);
const ready = (node: DesignNode): boolean => node.devStatus?.type === 'READY_FOR_DEV';
const autoLayout = (node: DesignNode): boolean => ['HORIZONTAL', 'VERTICAL', 'GRID'].includes(node.layoutMode ?? '');

/** Nothing but images: there is no layer to measure. */
const pasted = (node: DesignNode): boolean => subtree(node).every(n => visible(n).length > 0 || hasImage(n));

/** A group of shapes, such as an arrow or a sticker. */
const drawing = (node: DesignNode): boolean =>
  node.type === 'GROUP' && subtree(node).every(n => n.type !== 'TEXT' && n.type !== 'INSTANCE' && !hasImage(n));

/** A layer that a section or a page holds, and that can be a screen. The person decides for a node that they gave. */
const isScreen = (node: DesignNode): boolean =>
  (SCREEN_TYPES.has(node.type) || (node.type === 'RECTANGLE' && hasImage(node))) && widthOf(node) >= MIN_WIDTH && !drawing(node);

/** The layers down to the components, without names, sizes and texts. */
const outline = (node: DesignNode): string => visible(node).map(child => {
  if (child.type === 'INSTANCE') return `@${child.componentKey ?? '?'}`;
  return child.children ? `(${outline(child)})` : child.type;
}).join(',');

/** All that a person sees, without ids, names and the place of the node: equal for two copies of a screen. */
function look(node: DesignNode, origin = node.absoluteBoundingBox): unknown[] {
  const box = node.absoluteBoundingBox;
  const place = box && origin ? [box.x - origin.x, box.y - origin.y, box.width, box.height].map(Math.round) : null;
  return [node.type === 'TEXT' ? 'TEXT' : '', place, node.characters, node.componentKey, node.componentProperties,
    node.fills, node.strokes, node.effects, visible(node).map(c => look(c, origin))];
}

interface Found {
  node: DesignNode;
  screen: Screen;
  /** The component set that the file says this screen is a variant of. */
  set?: { id: string; name: string };
}

/** The part of a name before its last `/`, or the whole name. */
const baseName = (name: string): string => name.includes('/') ? name.slice(0, name.lastIndexOf('/')).trim() : name;

/** Screens that `key` puts together, of two or more. */
function bucket(found: Found[], key: (f: Found) => string | undefined): Found[][] {
  const all = new Map<string, Found[]>();
  for (const f of found) {
    const at = key(f);
    if (at !== undefined) all.set(at, [...all.get(at) ?? [], f]);
  }
  return [...all.values()].filter(members => members.length > 1);
}

/**
 * Same components in the same layers, and at least one equal text with the first screen of the group. Without a
 * component or a text there is no evidence.
 */
function alike(found: Found[]): Found[][] {
  const groups: { key: string; texts: Set<string>; members: Found[] }[] = [];
  for (const f of found) {
    const key = outline(f.node);
    if (!key.includes('@') && f.node.type !== 'INSTANCE') continue;
    const texts = textsOf(f.node);
    const same = groups.find(g => g.key === key && texts.some(t => g.texts.has(t)));
    if (same) same.members.push(f);
    else groups.push({ key, texts: new Set(texts), members: [f] });
  }
  return groups.map(g => g.members).filter(members => members.length > 1);
}

/** Groups by the strongest evidence first: a screen is in one group. */
function group(found: Found[], given: Set<string>): Group[] {
  const taken = new Set<Found>();
  const groups: Group[] = [];
  const add = (reason: Reason, members: Found[], name?: string): void => {
    members.forEach(m => taken.add(m));
    // `found` has the given nodes in their order, and the screens of a holder from the top left.
    const [base] = members as [Found];
    for (const m of members) if (m.screen.width !== base.screen.width) m.screen.otherWidth = true;
    groups.push({
      reason, guess: reason !== 'variants of one set', base: base.screen.id,
      why: given.has(base.screen.id) ? 'given first' : 'top left',
      ...(name === undefined ? {} : { name }), screens: members.map(m => m.screen.id),
    });
  };
  const rest = (): Found[] => found.filter(f => !taken.has(f));
  for (const members of bucket(found, f => f.set?.id)) add('variants of one set', members, members[0]!.set!.name);
  const named = (f: Found): string | undefined => {
    const name = meaningful(f.node.name);
    return name === undefined ? undefined : baseName(name);
  };
  for (const members of bucket(rest(), named)) add('same name base', members, named(members[0]!));
  for (const members of alike(rest())) add('same structure', members);
  const order = found.map(f => f.screen.id);
  return groups.sort((a, b) => order.indexOf(a.base) - order.indexOf(b.base));
}

function components(found: Found[]): Component[] {
  const all = new Map<string, { count: number; keys: Set<string>; variants: Map<string, Set<string>> }>();
  for (const node of found.flatMap(f => subtree(f.node))) {
    if (node.type !== 'INSTANCE' || !node.component) continue;
    const entry = all.get(node.component) ?? { count: 0, keys: new Set<string>(), variants: new Map<string, Set<string>>() };
    all.set(node.component, entry);
    entry.count++;
    entry.keys.add(node.componentKey ?? '');
    for (const [property, { type, value }] of Object.entries(node.componentProperties ?? {})) {
      if (type !== 'VARIANT') continue;
      entry.variants.set(property, (entry.variants.get(property) ?? new Set()).add(String(value)));
    }
  }
  return [...all].map(([name, { count, keys, variants }]) => ({
    name, count, ...(keys.size > 1 ? { different: keys.size } : {}),
    variants: [...variants].map(([property, values]): [string, string[]] => [property, [...values]]),
  }));
}

/** From the top, then from the left. The order of the layers in the file is the order of painting. */
const reading = (a: DesignNode, b: DesignNode): number =>
  (a.absoluteBoundingBox?.y ?? 0) - (b.absoluteBoundingBox?.y ?? 0) || (a.absoluteBoundingBox?.x ?? 0) - (b.absoluteBoundingBox?.x ?? 0);

/** The screens of the nodes. Each layer that a holder has is a screen, part of `other` or counted as hidden. */
export function screens(entries: Entry[]): Screens {
  const labels = new Map(entries.flatMap(e => e.label === undefined ? [] : [[e.document.id, e.label] as const]));
  const given = new Set(entries.filter(e => !HOLDERS.has(e.document.type)).map(e => e.document.id));
  const seen = new Set<string>();
  const found: Found[] = [];
  const other: Other[] = [];
  let hidden = 0;

  const addOther = (node: DesignNode): void => {
    const name = meaningful(node.name);
    other.push({ id: node.id, type: node.type, ...(name === undefined ? {} : { name }), texts: textsOf(node) });
  };
  const addScreen = (node: DesignNode, inherited: boolean, set: Found['set']): void => {
    const label = labels.get(node.id);
    const name = meaningful(node.name);
    const [text] = label === undefined && name === undefined ? textsOf(node) : [];
    const box = node.absoluteBoundingBox;
    const image = pasted(node);
    const screen: Screen = {
      id: node.id, type: node.type,
      ...(label === undefined ? {} : { label }),
      ...(label === undefined && name !== undefined ? { name } : {}),
      ...(text === undefined ? {} : { text }),
      ...(box ? { width: Math.round(box.width), height: Math.round(box.height) } : {}),
      ready: inherited || ready(node),
      annotations: subtree(node).reduce((sum, n) => sum + (n.annotations?.length ?? 0), 0),
      warnings: [
        ...(node.type === 'GROUP' ? ['is a group'] : []),
        ...(image ? ['pasted image: nothing to measure'] : []),
        ...(!image && node.type !== 'GROUP' && !autoLayout(node) ? ['no Auto Layout'] : []),
      ],
    };
    const variant = set ?? (node.variantOf === undefined ? undefined : { id: node.variantOf, name: node.component ?? '' });
    found.push({ node, screen, ...(variant ? { set: variant } : {}) });
  };
  const walk = (node: DesignNode, asked: boolean, inherited: boolean, set?: Found['set']): void => {
    if (seen.has(node.id)) return;
    seen.add(node.id);
    if (HOLDERS.has(node.type)) {
      const children = node.children ?? [];
      // An empty holder must not vanish from the answer.
      if (!children.length) addOther(node);
      const own = node.type === 'COMPONENT_SET' ? { id: node.id, name: labels.get(node.id) ?? node.name } : undefined;
      hidden += children.filter(isHidden).length;
      // A node that the person gave comes in its own turn, with its label.
      for (const child of children.filter(c => !isHidden(c) && !given.has(c.id)).sort(reading)) {
        walk(child, false, inherited || ready(node), own);
      }
    } else if (asked || set || isScreen(node)) addScreen(node, inherited, set);
    else addOther(node);
  };
  // A given node that a given holder has keeps what the holder says about it: its set and its status.
  const inHolder = new Map<string, { inherited: boolean; set?: Found['set'] }>();
  const index = (node: DesignNode, inherited: boolean): void => {
    if (!HOLDERS.has(node.type)) return;
    const set = node.type === 'COMPONENT_SET' ? { id: node.id, name: node.name } : undefined;
    const status = inherited || ready(node);
    for (const child of node.children ?? []) {
      inHolder.set(child.id, { inherited: status, ...(set ? { set } : {}) });
      index(child, status);
    }
  };
  for (const { document } of entries) index(document, false);
  for (const { document } of entries) {
    const held = inHolder.get(document.id);
    walk(document, true, held?.inherited ?? false, held?.set);
  }

  const groups = group(found, given);
  const copies = new Map<string, string>();
  for (const { node, screen } of found) {
    const key = JSON.stringify(look(node));
    const first = copies.get(key);
    if (first === undefined) copies.set(key, screen.id);
    else screen.warnings.push(`same as ${first}`);
  }
  return {
    nodes: entries.map(({ document, label }) => {
      const name = meaningful(document.name);
      return { id: document.id, ...(name === undefined ? {} : { name }), ...(label === undefined ? {} : { label }) };
    }),
    hidden, groups, screens: found.map(f => f.screen), other, components: components(found),
  };
}

const said = (text: string): string => quote(oneLine(text));
const count = (n: number, thing: string): string => `${n} ${thing}${n === 1 ? '' : 's'}`;
const argument = (id: string): string => /^[\w:-]+$/.test(id) ? id : quote(id);

function line(s: Screen): string {
  const title = s.label !== undefined ? said(s.label) : s.name !== undefined ? said(s.name)
    : s.text !== undefined ? `text ${said(s.text)}` : 'no name, no text';
  return `${[
    `  ${s.id} ${title}${s.width === undefined ? '' : ` ${s.width}x${s.height}`}`,
    ...(s.otherWidth ? ['other width'] : []),
    ...(s.ready ? ['ready for dev'] : []),
    ...(s.annotations ? [count(s.annotations, 'annotation')] : []),
    ...s.warnings,
  ].join(', ')}`;
}

function component({ name, count: times, different, variants }: Component): string {
  const own = variants.map(([property, values]) => `${bare(oneLine(property))}=${values.map(v => bare(oneLine(v))).join('|')}`);
  return `  ${said(name)}${times > 1 ? ` ×${times}` : ''}${different ? ` (${different} components with this name)` : ''}${own.length ? ` [${own.join(', ')}]` : ''}`;
}

/** `file` goes into the next commands. */
export function formatScreens(answer: Screens, file: string): string {
  const byId = new Map(answer.screens.map(s => [s.id, s]));
  const grouped = new Set(answer.groups.flatMap(g => g.screens));
  const single = answer.screens.filter(s => !grouped.has(s.id));
  const asked = answer.nodes.map(({ id, name, label }) => {
    const title = label ?? name;
    return `${id}${title === undefined ? '' : ` ${said(title)}`}`;
  });
  const next = answer.groups[0]?.base ?? answer.screens[0]?.id;
  return [
    `${asked.join(', ')}: ${count(answer.screens.length, 'screen')}, ${answer.other.length} other, ${answer.hidden} hidden`,
    ...answer.groups.flatMap(g => [
      `${g.reason}${g.name === undefined ? '' : ` ${said(g.name)}`}${g.guess ? ' (guess)' : ''}, base ${g.base} (${g.why}):`,
      ...g.screens.map(id => line(byId.get(id)!)),
    ]),
    ...(single.length ? [answer.groups.length ? 'no group:' : 'screens:', ...single.map(line)] : []),
    ...(answer.other.length ? ['other:', ...answer.other.map(o => `  ${o.id} ${o.type}`
      + `${o.name === undefined ? '' : ` ${said(o.name)}`}${o.texts.length ? `: ${o.texts.map(said).join(' | ')}` : ''}`)] : []),
    ...(answer.components.length ? ['components used:', ...answer.components.map(component)] : []),
    ...(next === undefined ? [] : [`next: underpeel props ${oneLine(file)} ${argument(next)}; underpeel measure ${oneLine(file)} ${argument(next)} --all`]),
  ].join('\n');
}
