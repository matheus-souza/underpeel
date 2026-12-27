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
  /** The parts that it has in common with the base of its group, and the parts of the two together. */
  equal?: [number, number];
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
  /** What is narrower than a screen and has a text or a component: the header of a section of header variations. */
  parts: Screen[];
  other: Other[];
  components: Component[];
}

/** The narrowest screen that the web guidelines ask to support, in px (WCAG 1.4.10). Narrower is a part. */
const MIN_WIDTH = 320;

/**
 * The share of equal parts that makes two screens `same structure`. Measured on pairs from Simple Design System and
 * Material 3: a screen with one layer taken out, added or changed stays above 0.8 in 95% of the pairs. Different
 * screens of one file, of one template too, stay under 0.63.
 */
const SAME_STRUCTURE = 0.75;
/**
 * The same share for two screens with one name base, where the name is evidence too. Different screens of one folder
 * of Material 3, as `Examples/Home-Mobile` and `Examples/Library-Mobile`, stay under 0.39.
 */
const SAME_NAME = 0.5;
/** The weight of a part of a header or a footer that most screens have. It says little about which screen it is. */
const BAR_WEIGHT = 0.1;

/** Nodes that only hold screens. */
const HOLDERS = new Set(['DOCUMENT', 'CANVAS', 'SECTION', 'COMPONENT_SET']);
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

const CONTAINERS = new Set(['FRAME', 'COMPONENT', 'INSTANCE', 'GROUP']);

/** A layer that a section or a page holds, and that can be a screen. */
const isScreen = (node: DesignNode): boolean =>
  (CONTAINERS.has(node.type) || (node.type === 'RECTANGLE' && hasImage(node))) && widthOf(node) >= MIN_WIDTH && !drawing(node);

/** A narrow layer with something that a person builds: a text or a component. */
const isPart = (node: DesignNode): boolean => CONTAINERS.has(node.type) && widthOf(node) < MIN_WIDTH
  && visible(node).flatMap(subtree).some(n => n.type === 'TEXT' || n.type === 'INSTANCE' || n.type === 'COMPONENT');

/**
 * The header and the footer of a screen: the instances at its top or bottom edge, lower than half of it. A frame that
 * only wraps the screen does not count.
 */
function bars(screen: DesignNode): DesignNode[] {
  let holder = screen;
  for (let only = visible(holder); only.length === 1 && only[0]!.type !== 'INSTANCE'; only = visible(holder)) holder = only[0]!;
  const box = screen.absoluteBoundingBox;
  return visible(holder).filter(child => {
    const own = child.absoluteBoundingBox;
    return child.type === 'INSTANCE' && box && own && own.height < box.height / 2
      && (own.y - box.y <= 1 || box.y + box.height - own.y - own.height <= 1);
  });
}

/** What a part of a screen is: a component, the content of a text or an image. Names and sizes do not count. */
const partOf = (node: DesignNode): string | undefined =>
  node.type === 'INSTANCE' ? `component ${node.componentKey ?? ''}`
    : node.type === 'TEXT' ? `text ${node.characters?.trim() ?? ''}`
    : hasImage(node) ? 'image' : undefined;

/** How many times a screen has each part, and apart the parts of its common bars. */
function partsOf(screen: DesignNode, common: Set<string>): Map<string, { count: number; weight: number }> {
  const low = new Set(bars(screen).filter(b => common.has(b.componentKey ?? '')).flatMap(subtree));
  const parts = new Map<string, { count: number; weight: number }>();
  for (const node of visible(screen).flatMap(subtree)) {
    const part = partOf(node);
    if (part === undefined) continue;
    const key = low.has(node) ? `bar ${part}` : part;
    const entry = parts.get(key) ?? { count: 0, weight: low.has(node) ? BAR_WEIGHT : 1 };
    parts.set(key, entry);
    entry.count++;
  }
  return parts;
}

interface Likeness { /** From 0 to 1. */ share: number; equal: number; total: number }

/** What two screens have in common over what the two have together, with each repetition. */
function likeness(a: ReturnType<typeof partsOf>, b: ReturnType<typeof partsOf>): Likeness {
  let equal = 0, total = 0, both = 0, all = 0;
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const one = a.get(key), two = b.get(key);
    const min = Math.min(one?.count ?? 0, two?.count ?? 0), max = Math.max(one?.count ?? 0, two?.count ?? 0);
    const { weight } = one ?? two!;
    equal += min;
    total += max;
    both += min * weight;
    all += max * weight;
  }
  return { share: all ? both / all : 0, equal, total };
}

/** The components of the bars that more than half of the screens have. */
function commonBars(all: DesignNode[]): Set<string> {
  const uses = new Map<string, number>();
  for (const screen of all) {
    for (const key of new Set(bars(screen).map(b => b.componentKey ?? ''))) uses.set(key, (uses.get(key) ?? 0) + 1);
  }
  return new Set([...uses].filter(([, times]) => all.length > 1 && times > all.length / 2).map(([key]) => key));
}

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
 * Each screen joins the group whose first screen is most like it, from `least` of equal parts up, or starts one. One
 * equal part is no evidence.
 */
function alike(found: Found[], common: Set<string>, least: number): Found[][] {
  const groups: { base: ReturnType<typeof partsOf>; members: Found[] }[] = [];
  for (const f of found) {
    const parts = partsOf(f.node, common);
    let best: { group: (typeof groups)[number]; like: Likeness } | undefined;
    for (const group of groups) {
      const like = likeness(group.base, parts);
      if (like.equal > 1 && like.share >= least && like.share > (best?.like.share ?? 0)) best = { group, like };
    }
    if (best) {
      best.group.members.push(f);
      f.screen.equal = [best.like.equal, best.like.total];
    } else groups.push({ base: parts, members: [f] });
  }
  return groups.map(g => g.members).filter(members => members.length > 1);
}

/** Groups by the strongest evidence first: a screen is in one group. */
function grouped(found: Found[], given: Set<string>): Group[] {
  const common = commonBars(found.map(f => f.node));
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
  // A name with `/` can be a folder: the content has to be alike too.
  for (const members of bucket(rest(), named)) {
    for (const close of alike(members, common, SAME_NAME)) add('same name base', close, named(close[0]!));
  }
  for (const members of alike(rest(), common, SAME_STRUCTURE)) add('same structure', members);
  const order = found.map(f => f.screen.id);
  return groups.sort((a, b) => order.indexOf(a.base) - order.indexOf(b.base));
}

/**
 * A first text that several screens have does not tell them apart: each one gets its first text that no other screen of
 * its group has, when there is one. A screen with the same texts, as a copy or another width, is not another one.
 */
function distinguish(found: Found[], groups: Group[]): void {
  const taken = new Set(groups.flatMap(g => g.screens));
  const sets = [...groups.map(g => g.screens), found.map(f => f.screen.id).filter(id => !taken.has(id))];
  const texts = new Map(found.map(f => [f.screen.id, textsOf(f.node)]));
  const firsts = new Map<string, number>();
  for (const { screen } of found) if (screen.text !== undefined) firsts.set(screen.text, (firsts.get(screen.text) ?? 0) + 1);
  for (const { screen } of found) {
    if (screen.text === undefined || firsts.get(screen.text) === 1) continue;
    const own = texts.get(screen.id)!;
    const others = sets.find(ids => ids.includes(screen.id))!.map(id => texts.get(id)!)
      .filter(other => JSON.stringify(other) !== JSON.stringify(own));
    const alone = own.find(text => others.every(other => !other.includes(text)));
    if (others.length && alone !== undefined) screen.text = alone;
  }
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
  const small: Found[] = [];
  const other: Other[] = [];
  let hidden = 0;

  const addOther = (node: DesignNode): void => {
    const name = meaningful(node.name);
    other.push({ id: node.id, type: node.type, ...(name === undefined ? {} : { name }), texts: textsOf(node) });
  };
  const addScreen = (list: Found[], node: DesignNode, inherited: boolean, set: Found['set']): void => {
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
    list.push({ node, screen, ...(variant ? { set: variant } : {}) });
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
    } else if (asked || isScreen(node)) addScreen(found, node, inherited, set);
    else if (set || isPart(node)) addScreen(small, node, inherited, set);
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

  // A part is compared with parts, and a screen with screens.
  const groups = [found, small].flatMap(list => {
    const own = grouped(list, given);
    distinguish(list, own);
    return own;
  });
  const copies = new Map<string, string>();
  for (const { node, screen } of [...found, ...small]) {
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
    hidden, groups, screens: found.map(f => f.screen), parts: small.map(f => f.screen), other,
    components: components([...found, ...small]),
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
    ...(s.equal ? [`${s.equal[0]} of ${s.equal[1]} parts equal`] : []),
    ...(s.ready ? ['ready for dev'] : []),
    ...(s.annotations ? [count(s.annotations, 'annotation')] : []),
    ...s.warnings,
  ].join(', ')}`;
}

function component({ name, count: times, different, variants }: Component): string {
  const own = variants.map(([property, values]) => `${bare(oneLine(property))}=${values.map(v => bare(oneLine(v))).join('|')}`);
  return `  ${said(name)}${times > 1 ? ` ×${times}` : ''}${different ? ` (${different} components with this name)` : ''}${own.length ? ` [${own.join(', ')}]` : ''}`;
}

/** The groups of a list, and then what is in no group. `kind` goes before each title of the parts. */
function listed(list: Screen[], groups: Group[], kind: string): string[] {
  const byId = new Map(list.map(s => [s.id, s]));
  const own = groups.filter(g => byId.has(g.base));
  const taken = new Set(own.flatMap(g => g.screens));
  const single = list.filter(s => !taken.has(s.id));
  const title = own.length ? `${kind ? 'parts, ' : ''}no group:` : kind ? 'parts:' : 'screens:';
  return [
    ...own.flatMap(g => [
      `${kind}${g.reason}${g.name === undefined ? '' : ` ${said(g.name)}`}${g.guess ? ' (guess)' : ''}, base ${g.base} (${g.why}):`,
      ...g.screens.map(id => line(byId.get(id)!)),
    ]),
    ...(single.length ? [title, ...single.map(line)] : []),
  ];
}

/** `file` goes into the next commands. */
export function formatScreens(answer: Screens, file: string): string {
  const asked = answer.nodes.map(({ id, name, label }) => {
    const title = label ?? name;
    return `${id}${title === undefined ? '' : ` ${said(title)}`}`;
  });
  const next = answer.groups[0]?.base ?? answer.screens[0]?.id ?? answer.parts[0]?.id;
  return [
    `${asked.join(', ')}: ${count(answer.screens.length, 'screen')}, ${count(answer.parts.length, 'part')}, `
      + `${answer.other.length} other, ${answer.hidden} hidden`,
    ...listed(answer.screens, answer.groups, ''),
    ...listed(answer.parts, answer.groups, 'parts, '),
    ...(answer.other.length ? ['other:', ...answer.other.map(o => `  ${o.id} ${o.type}`
      + `${o.name === undefined ? '' : ` ${said(o.name)}`}${o.texts.length ? `: ${o.texts.map(said).join(' | ')}` : ''}`)] : []),
    ...(answer.components.length ? ['components used:', ...answer.components.map(component)] : []),
    ...(next === undefined ? [] : [`next: underpeel props ${oneLine(file)} ${argument(next)}; underpeel measure ${oneLine(file)} ${argument(next)} --all`]),
  ].join('\n');
}
