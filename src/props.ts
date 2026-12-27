/** What a person needs to write the UI of a node, apart from the spaces. Pure: no file, process or network. */
import { isHidden } from './measure.ts';
import type { Alias, Color, DesignNode, Paint, TextStyle } from './node.ts';
import { oneLine, quote } from './text.ts';

/** What the nodes refer to by id. */
export interface Context {
  styles: Record<string, { name: string }>;
  /** Names by component id, for an instance swap. */
  components: Record<string, string>;
  variables: Record<string, string>;
  /** The node of each style that was read: it has the values that the engine leaves out of a node. Null: not read. */
  styleNodes?: Record<string, DesignNode | null>;
}

/** One value, or the values that equal siblings have, in their order. */
export type Slot<T> = T | { each: T[] };

export interface Property { name: string; value: Slot<string>; /** A text property: its value can differ between equal siblings. */ text?: true }

export interface NodeProps {
  id: string;
  type: string;
  /** The component name on an instance, or else the node name. A text has none: its content identifies it. */
  name?: Slot<string>;
  instance?: true;
  properties?: Property[];
  attributes: string[];
  /** The content of a text node. */
  text?: Slot<string>;
  /** Runs of another style, such as `span "more": font Inter 700 16`. */
  spans?: Slot<string[]>;
  /** The texts inside a closed instance that no text property gives. */
  texts?: Slot<string[]>;
  /** Annotations, whole. */
  notes?: string[];
  /** How many equal siblings this line is. */
  count?: number;
  children: NodeProps[];
}

export interface Props {
  id: string;
  nodes: NodeProps[];
  /** Names, and for each component the number of instances in the answer. */
  variables: string[];
  components: [string, number][];
  /** The values of the styles that many lines use, by `effect style "Name"`. */
  styles: [string, string][];
  /** The variable ids that the nodes use: the caller reads their names. */
  ids: string[];
  /** Styles that give a node values that it does not have: the caller reads them into `styleNodes`. */
  missingStyles: string[];
}

const isEach = <T>(value: Slot<T>): value is { each: T[] } =>
  value !== null && typeof value === 'object' && 'each' in value;
const values = <T>(value: Slot<T>): T[] => isEach(value) ? value.each : [value];
const num = (n: number): number => Math.round(n * 100) / 100 + 0;
const name = (text: string): string => text.trim() ? oneLine(text) : '';
/** Keeps the line breaks of a content, which `quote` escapes: the text stays on one line. */
const content = (text: string): string => text.split(/\r\n|[\n\r\u2028\u2029]/).map(name).join('\n');
/** A value of a variant can go bare, unless it could pass for more than a value. */
const bare = (text: string): string => /^[\p{L}\p{N} _.+/-]*$/u.test(text) ? text : quote(text);

const shown = (paint: Paint): boolean => paint.visible !== false;

function color({ r = 0, g = 0, b = 0, a = 1 }: Partial<Color>, opacity = 1): string {
  const hex = [r, g, b].map(c => Math.round(c * 255).toString(16).padStart(2, '0')).join('');
  const alpha = num(a * opacity);
  return `#${hex}${alpha < 1 ? `/${alpha}` : ''}`;
}

/** The variables that the nodes use, and their names. */
class Variables {
  readonly ids = new Set<string>();
  readonly used = new Set<string>();
  private readonly names: Record<string, string>;
  constructor(names: Record<string, string>) { this.names = names; }

  /** ` (Name)` for each variable, without repetition. */
  note(...aliases: (Alias | undefined)[]): string {
    const names = aliases.flatMap(alias => {
      if (!alias) return [];
      this.ids.add(alias.id);
      const known = this.names[alias.id];
      if (known === undefined) return ['unnamed variable'];
      this.used.add(name(known));
      return [name(known)];
    });
    return names.length ? ` (${[...new Set(names)].join(', ')})` : '';
  }
}

/** The aliases that a node binds to one property. */
function boundTo(node: DesignNode, property: string): Alias[] {
  const bound = node.boundVariables?.[property];
  if (!bound) return [];
  if (Array.isArray(bound)) return bound;
  return 'id' in bound ? [bound as Alias] : Object.values(bound);
}

function gradient(paint: Paint, node: DesignNode): string {
  const kind = paint.type!.slice('GRADIENT_'.length).toLowerCase();
  const stops = (paint.gradientStops ?? []).map(s => `${color(s.color, paint.opacity)} ${num(s.position * 100)}%`);
  const [from, to] = paint.gradientHandlePositions ?? [];
  const box = node.absoluteBoundingBox;
  if (kind !== 'linear' || !from || !to || !box) return `${kind}-gradient(${stops.join(', ')})`;
  // As in CSS: 0 goes up, and 90 goes right.
  const angle = Math.atan2((to.x - from.x) * box.width, (from.y - to.y) * box.height) * 180 / Math.PI;
  return `linear-gradient(${Math.round((angle + 360) % 360)}deg, ${stops.join(', ')})`;
}

function paintText(p: Paint, node: DesignNode, variables: Variables): string {
  if (p.type === 'SOLID' && p.color) return `${color(p.color, p.opacity)}${variables.note(p.boundVariables?.color)}`;
  if (p.type?.startsWith('GRADIENT_')) return gradient(p, node);
  if (p.type === 'IMAGE') {
    return `image (${(p.scaleMode ?? 'FILL').toLowerCase()})${(p.opacity ?? 1) < 1 ? `/${num(p.opacity!)}` : ''}`;
  }
  return `${p.type ?? 'unknown'} not read`;
}

function effect(e: Paint, variables: Variables): string {
  const radius = num(e.radius ?? 0);
  if (e.type === 'LAYER_BLUR') return `blur ${radius}`;
  if (e.type === 'BACKGROUND_BLUR') return `bg-blur ${radius}`;
  if ((e.type !== 'DROP_SHADOW' && e.type !== 'INNER_SHADOW') || !e.color) return `${e.type ?? 'unknown'} effect not read`;
  const spread = e.spread ? ` ${num(e.spread)}` : '';
  return `${e.type === 'DROP_SHADOW' ? 'shadow' : 'inner-shadow'} ${num(e.offset?.x ?? 0)} ${num(e.offset?.y ?? 0)} ${radius}${spread} `
    + `${color(e.color)}${variables.note(e.boundVariables?.color)}`;
}

const SIDES = ['top', 'right', 'bottom', 'left'] as const;

function strokes(node: DesignNode, variables: Variables): string[] {
  const paints = (node.strokes ?? []).filter(shown);
  if (!paints.length) return [];
  const sides = node.individualStrokeWeights;
  const weight = node.strokeWeight ?? 0;
  const width = (value: number): string => value === 1 ? '' : ` ${num(value)}`;
  const widths = sides
    ? SIDES.filter(side => sides[side] > 0).map(side => `${side}${width(sides[side])}`).join(', ')
    : width(weight).trim();
  if (sides ? !widths : weight <= 0) return [];
  const align = node.strokeAlign && node.strokeAlign !== 'INSIDE' ? ` ${node.strokeAlign.toLowerCase()}` : '';
  const bound = boundTo(node, 'strokeWeight');
  return [`stroke ${paints.map(p => paintText(p, node, variables)).join(' + ')}${widths ? ` ${widths}` : ''}${variables.note(...bound)}${align}`];
}

const CORNERS = ['TOP_LEFT', 'TOP_RIGHT', 'BOTTOM_RIGHT', 'BOTTOM_LEFT'];

function corners(node: DesignNode, variables: Variables): string[] {
  const all = node.rectangleCornerRadii ?? (node.cornerRadius === undefined ? [] : [node.cornerRadius]);
  if (!all.some(c => c > 0)) return [];
  const radii = all.every(c => c === all[0]) ? [all[0]!] : all;
  const bound = node.boundVariables?.['rectangleCornerRadii'] as Record<string, Alias> | undefined;
  const each = CORNERS.map(corner => bound?.[`RECTANGLE_${corner}_CORNER_RADIUS`]);
  return [`radius ${radii.map(num).join(' ')}${variables.note(...each, ...boundTo(node, 'cornerRadius'))}`];
}

const SIZING: Record<string, string> = { FILL: 'fill', HUG: 'hug' };

function size(node: DesignNode, variables: Variables): string[] {
  const box = node.absoluteBoundingBox;
  return ([
    ['w', node.layoutSizingHorizontal, box?.width, 'width', node.minWidth, node.maxWidth],
    ['h', node.layoutSizingVertical, box?.height, 'height', node.minHeight, node.maxHeight],
  ] as const).flatMap(([label, sizing, length, property, min, max]) => {
    const value = SIZING[sizing ?? ''] ?? (length === undefined ? undefined : `${num(length)}${variables.note(...boundTo(node, property === 'width' ? 'size.x' : 'size.y'), ...boundTo(node, property))}`);
    if (value === undefined) return [];
    const limits = ([['min', min], ['max', max]] as const)
      .flatMap(([end, n]) => n ? [`${end} ${num(n)}${variables.note(...boundTo(node, `${end}${label === 'w' ? 'Width' : 'Height'}`))}`] : []);
    return [`${label} ${value}${limits.length ? ` (${limits.join(', ')})` : ''}`];
  });
}

const DIRECTIONS: Record<string, string> = { HORIZONTAL: 'row', VERTICAL: 'column', GRID: 'grid' };
const ALIGN: Record<string, string> = { CENTER: 'center', MAX: 'end', SPACE_BETWEEN: 'between', BASELINE: 'baseline' };

function layout(node: DesignNode): string[] {
  const direction = DIRECTIONS[node.layoutMode ?? ''];
  if (!direction) return [];
  if (direction === 'grid') return [`grid ${node.gridColumnCount ?? '?'}x${node.gridRowCount ?? '?'}`];
  const justify = ALIGN[node.primaryAxisAlignItems ?? ''], align = ALIGN[node.counterAxisAlignItems ?? ''];
  const wraps = node.layoutWrap === 'WRAP';
  return [
    `${direction}${wraps ? ' wrap' : ''}`,
    ...(justify ? [`justify ${justify}`] : []),
    ...(align ? [`align ${align}`] : []),
    ...(wraps && node.counterAxisAlignContent === 'SPACE_BETWEEN' ? ['lines between'] : []),
  ];
}

/** How the node is drawn over its box and among its siblings. */
function modifiers(node: DesignNode, variables: Variables): string[] {
  const blend = node.blendMode && !['NORMAL', 'PASS_THROUGH'].includes(node.blendMode) ? node.blendMode : undefined;
  const degrees = Math.round((node.rotation ?? 0) * 180 / Math.PI);
  return [
    ...(node.opacity !== undefined && node.opacity < 1 ? [`opacity ${num(node.opacity)}${variables.note(...boundTo(node, 'opacity'))}`] : []),
    ...(blend ? [`blend ${blend.toLowerCase().replaceAll('_', ' ')}`] : []),
    ...(degrees ? [`rotated ${degrees}`] : []),
    ...(node.isMask ? ['mask'] : []),
  ];
}

const DECORATIONS: Record<string, string> = { UNDERLINE: 'underline', STRIKETHROUGH: 'strikethrough' };
const CASES: Record<string, string> = {
  UPPER: 'uppercase', LOWER: 'lowercase', TITLE: 'title case', SMALL_CAPS: 'small caps', SMALL_CAPS_FORCED: 'all small caps',
};

/** `node` gives the variables: a run of another style has none. */
function typography(style: TextStyle, variables: Variables, node?: DesignNode): string[] {
  const bound = (property: string): string => node ? variables.note(...boundTo(node, property)) : '';
  const { fontFamily, fontWeight, fontSize, lineHeightPx, letterSpacing, textAlignHorizontal: horizontal, textAlignVertical: vertical } = style;
  const link = style.hyperlink?.url ?? style.hyperlink?.nodeID;
  return [
    ...(fontFamily === undefined ? [] : [`font ${bare(name(fontFamily))}${bound('fontFamily')} ${fontWeight ?? '?'}${bound('fontWeight')} `
      + `${fontSize === undefined ? '?' : num(fontSize)}${bound('fontSize')}`]),
    // Always: the measure of a text counts on it. `auto` is the line height of the font.
    ...(lineHeightPx === undefined ? [] : [`line ${num(lineHeightPx)}${style.lineHeightUnit === 'INTRINSIC_%' ? ' auto' : ''}${bound('lineHeight')}`]),
    ...(letterSpacing && num(letterSpacing) ? [`letter ${num(letterSpacing)}${bound('letterSpacing')}`] : []),
    ...(style.italic || /italic/i.test(style.fontStyle ?? '') ? ['italic'] : []),
    ...(DECORATIONS[style.textDecoration ?? ''] ? [DECORATIONS[style.textDecoration!]!] : []),
    ...(CASES[style.textCase ?? ''] ? [CASES[style.textCase!]!] : []),
    ...(horizontal && horizontal !== 'LEFT' ? [horizontal.toLowerCase()] : []),
    ...(vertical && vertical !== 'TOP' ? [`valign ${vertical.toLowerCase()}`] : []),
    ...(style.paragraphSpacing ? [`paragraph spacing ${num(style.paragraphSpacing)}`] : []),
    ...(style.paragraphIndent ? [`indent ${num(style.paragraphIndent)}`] : []),
    ...(style.maxLines ? [`max ${style.maxLines} lines`] : []),
    ...(style.textTruncation === 'ENDING' ? ['ellipsis'] : []),
    ...(link === undefined ? [] : [`link ${quote(name(link))}`]),
  ];
}

const LISTS: Record<string, string> = { ORDERED: 'numbered list', UNORDERED: 'bulleted list' };

function spans(node: DesignNode, base: string[], variables: Variables): string[] {
  const { characters = '', characterStyleOverrides: runs = [], styleOverrideTable: table = {} } = node;
  const found: string[] = [];
  for (let start = 0, end = 1; start < runs.length; start = end++) {
    while (end < runs.length && runs[end] === runs[start]) end++;
    const override = table[String(runs[start])];
    if (!override) continue;
    const other = [
      ...typography({ ...node.style, ...override }, variables).filter(part => !base.includes(part)),
      ...(override.fills ?? []).filter(shown).map(p => `fill ${paintText(p, node, variables)}`),
    ];
    if (other.length) found.push(`span ${quote(content(characters.slice(start, end)))}: ${other.join(', ')}`);
  }
  return found;
}

/** The styles that give paints, and the property of a node that has them. */
const PAINT_STYLES = { fill: 'fills', stroke: 'strokes', effect: 'effects' } as const;
type Kind = keyof typeof PAINT_STYLES;

/** `fills` and `strokes` are other spellings of `fill` and `stroke`. */
const styleOf = (node: DesignNode, kind: Kind): string | undefined => node.styles?.[kind] ?? node.styles?.[PAINT_STYLES[kind]];

interface Filled {
  node: DesignNode;
  /** The styles whose values the file does not have. */
  unread: Set<Kind>;
}

/**
 * The node with the values of its styles. The engine can leave them out of a node, and keeps them on the node of the
 * style. An id that is not read yet goes into `missing`.
 */
function fill(node: DesignNode, { styleNodes = {} }: Context, missing: Set<string>): Filled {
  const unread = new Set<Kind>();
  let result = node;
  for (const kind of Object.keys(PAINT_STYLES) as Kind[]) {
    const property = PAINT_STYLES[kind], id = styleOf(node, kind);
    // A paint that is hidden is a value too: the node says that it shows nothing.
    if (id === undefined || node[property]?.length) continue;
    const style = styleNodes[id];
    if (style === undefined) missing.add(id);
    else if (style === null) unread.add(kind);
    else result = { ...result, [property]: style[property] };
  }
  return { node: result, unread };
}

/** The named styles that are not of paints. */
function otherStyles(node: DesignNode, { styles }: Context): string[] {
  return Object.entries(node.styles ?? {}).flatMap(([property, id]) => {
    const style = styles[id];
    return style && !/^(fill|stroke|effect)s?$/.test(property) ? [`${property} style ${quote(name(style.name))}`] : [];
  });
}

/** For each attribute that has the values and the name of a style, the two apart. */
type Styled = Map<string, { label: string; paints: string }>;

/** The values of one kind of paint, with the name of the style that gives them. */
function styledPaints(kind: Kind, parts: string[], { node, unread }: Filled, { styles }: Context, styled: Styled): string[] {
  const id = styleOf(node, kind);
  const style = id === undefined ? undefined : styles[id];
  const lost = unread.has(kind) ? ' (values not in the file)' : '';
  if (!style && !lost) return parts;
  const label = `${kind} style${style ? ` ${quote(name(style.name))}` : ''}${lost}`;
  const attribute = [...parts, label].join(', ');
  if (parts.length) styled.set(attribute, { label, paints: parts.join(', ') });
  return [attribute];
}

function notes(node: DesignNode, inside: boolean): string[] {
  return (node.annotations ?? []).map(({ label, properties = [] }) => {
    const about = properties.length ? ` (${properties.map(p => name(p.type)).join(', ')})` : '';
    return `annotation${inside ? ` on ${node.id}` : ''}${about}: ${quote(content(label ?? ''))}`;
  });
}

const status = (node: DesignNode): string[] => {
  const type = node.devStatus?.type;
  if (!type) return [];
  return [type === 'READY_FOR_DEV' ? 'ready for dev' : `dev status ${name(type)}`];
};

const visible = (node: DesignNode): DesignNode[] => (node.children ?? []).filter(c => !isHidden(c));
const descendants = (node: DesignNode): DesignNode[] => visible(node).flatMap(c => [c, ...descendants(c)]);

function componentProperties(node: DesignNode, { components }: Context): Property[] {
  return Object.entries(node.componentProperties ?? {}).map(([key, { type, value }]) => {
    const property = name(key.replace(/#\d+:\d+$/, ''));
    if (type === 'TEXT') return { name: property, value: content(String(value)), text: true };
    const swap = type === 'INSTANCE_SWAP' ? components[String(value)] : undefined;
    return { name: property, value: swap === undefined ? bare(name(String(value))) : quote(name(swap)) };
  });
}

const PAINTED = new Set(['TEXT', 'VECTOR', 'ELLIPSE', 'RECTANGLE', 'LINE', 'STAR', 'REGULAR_POLYGON', 'BOOLEAN_OPERATION']);
const COMPONENTS = new Set(['INSTANCE', 'COMPONENT', 'COMPONENT_SET']);

/** A node gets a line when it paints something, is a component, lays out its children or carries a note. */
function hasLine(node: DesignNode): boolean {
  // A shape that nothing paints shows nothing.
  const paints = [node.fills, node.strokes, node.effects].some(list => list?.some(shown));
  return (PAINTED.has(node.type) ? node.type === 'TEXT' || paints : paints) || COMPONENTS.has(node.type)
    || !!DIRECTIONS[node.layoutMode ?? ''] || (node.opacity ?? 1) < 1 || !!node.annotations?.length || !!node.devStatus?.type;
}

function describe(filled: Filled, context: Context, variables: Variables, styled: Styled, closed: boolean): NodeProps {
  const { node } = filled;
  const instance = node.type === 'INSTANCE';
  const text = node.type === 'TEXT';
  const position = node.layoutPositioning === 'ABSOLUTE' ? ['absolute'] : [];
  const result: NodeProps = {
    id: node.id, type: node.type,
    ...(text ? {} : { name: name(instance && node.component ? node.component : node.name) }),
    ...(instance ? { instance: true as const } : {}),
    ...(instance && node.componentProperties ? { properties: componentProperties(node, context) } : {}),
    attributes: [],
    children: [],
  };
  const unknown = instance && !node.component ? ['unknown component'] : [];
  if (closed) {
    const inside = descendants(node);
    const texts = inside.flatMap(c => c.type === 'TEXT' ? [content(c.characters ?? '')] : []);
    // Each text property gives one of them: it does not come twice.
    for (const property of result.properties ?? []) {
      const at = property.text ? texts.indexOf(property.value as string) : -1;
      if (at >= 0) texts.splice(at, 1);
    }
    const image = [node, ...inside].some(c => c.fills?.some(p => shown(p) && p.type === 'IMAGE'));
    result.attributes = [...unknown, ...size(node, variables), ...position, ...modifiers(node, variables),
      ...(image ? ['has image'] : []), ...status(node), ...(inside.some(c => c.devStatus?.type) ? ['ready for dev inside'] : [])];
    if (texts.length) result.texts = texts;
    const all = [...notes(node, false), ...inside.flatMap(c => notes(c, true))];
    if (all.length) result.notes = all;
    return result;
  }
  const type = text ? typography(node.style ?? {}, variables, node) : [];
  result.attributes = [
    ...unknown,
    ...layout(node),
    ...size(node, variables),
    ...position,
    ...type,
    ...[...new Set(node.lineTypes)].flatMap(t => LISTS[t] ?? []),
    ...styledPaints('fill', (node.fills ?? []).filter(shown).map(p => `fill ${paintText(p, node, variables)}`), filled, context, styled),
    ...styledPaints('stroke', strokes(node, variables), filled, context, styled),
    ...corners(node, variables),
    ...styledPaints('effect', (node.effects ?? []).filter(shown).map(e => effect(e, variables)), filled, context, styled),
    ...otherStyles(node, context),
    ...modifiers(node, variables),
    ...status(node),
  ];
  if (text) {
    result.text = content(node.characters ?? '');
    const runs = spans(node, type, variables);
    if (runs.length) result.spans = runs;
  }
  const all = notes(node, false);
  if (all.length) result.notes = all;
  return result;
}

/** What equal siblings can differ in: the name of a node, the content of its texts and its text properties. */
function shape(l: NodeProps): string {
  return JSON.stringify([l.type, l.count, l.instance ? l.name : null, l.attributes, l.notes, l.spans !== undefined,
    l.properties?.map(p => p.text ? p.name : [p.name, p.value]), l.texts !== undefined, l.children.map(shape)]);
}

/**
 * The values of equal siblings, in their order. An entry that is already a group has one value for all, or one for
 * each: `size` is how many it stands for, so that the values of the groups do not nest.
 */
function slot<T>(slots: Slot<T>[], peers: number): Slot<T> {
  const each = slots.flatMap(v => isEach(v) ? v.each : Array<T>(peers).fill(v as T));
  return each.every(v => JSON.stringify(v) === JSON.stringify(each[0])) ? each[0]! : { each };
}

/** One entry for a run of siblings of one shape. */
function merge(peers: NodeProps[]): NodeProps {
  const [first] = peers as [NodeProps];
  const take = <T>(read: (l: NodeProps) => Slot<T> | undefined): Slot<T> => slot(peers.map(l => read(l)!), first.count ?? 1);
  return {
    ...first,
    ...(first.name === undefined ? {} : { name: take(l => l.name) }),
    ...(first.text === undefined ? {} : { text: take(l => l.text) }),
    ...(first.spans === undefined ? {} : { spans: take(l => l.spans) }),
    ...(first.texts === undefined ? {} : { texts: take(l => l.texts) }),
    ...(first.properties === undefined ? {} : {
      properties: first.properties.map((p, i) => ({ ...p, value: take(l => l.properties![i]!.value) })),
    }),
    children: first.children.map((_, i) => merge(peers.map(l => l.children[i]!))),
  };
}

/** What an entry and its children write of their own, in characters. */
const written = (l: NodeProps): number => JSON.stringify([l.name, l.text, l.spans, l.texts, l.properties?.filter(p => p.text)]).length
  + l.children.reduce((sum, child) => sum + written(child), 0);

/** The most that a group writes of what differs, so that its lines stay inside one line of the limit. */
const MAX_GROUP = 1200;

function group(nodes: NodeProps[]): NodeProps[] {
  const runs: NodeProps[][] = [];
  let last = '', total = 0;
  for (const l of nodes) {
    const key = shape(l), length = written(l);
    if (key === last && total + length <= MAX_GROUP) {
      runs.at(-1)!.push(l);
      total += length;
    } else {
      runs.push([l]);
      total = length;
    }
    last = key;
  }
  // The count is of the line itself: inside a merged entry, the counts of its children do not change.
  return runs.map(peers => peers.length === 1 ? peers[0]! : { ...merge(peers), count: peers.length });
}

/**
 * The lines of a node, as far as its components: the code already has what is inside an instance. `expand` opens
 * every instance. The node that was asked is always open.
 */
export function props(root: DesignNode, context: Context, expand = false): Props {
  const variables = new Variables(context.variables);
  const missing = new Set<string>();
  const styled: Styled = new Map();
  const walk = (raw: DesignNode): NodeProps[] => {
    const isRoot = raw === root;
    const closed = !isRoot && !expand && raw.type === 'INSTANCE';
    // A closed instance shows no paint: its styles are not needed.
    const filled = closed ? { node: raw, unread: new Set<Kind>() } : fill(raw, context, missing);
    const children = closed ? [] : visible(raw).flatMap(walk);
    if (!isRoot && !hasLine(filled.node) && !filled.unread.size) return children;
    return [{ ...describe(filled, context, variables, styled, closed), children: group(children) }];
  };
  const nodes = walk(root);
  const components = new Map<string, number>();
  const count = (l: NodeProps, times: number): void => {
    const total = times * (l.count ?? 1);
    // Equal instances have one component: the name is part of their shape.
    if (l.instance && !l.attributes.includes('unknown component')) {
      const [component] = values(l.name!);
      components.set(component!, (components.get(component!) ?? 0) + total);
    }
    l.children.forEach(child => count(child, total));
  };
  nodes.forEach(l => count(l, 1));
  const styles = shareStyles(nodes, styled);
  return { id: root.id, styles, missingStyles: [...missing], nodes, variables: [...variables.used], components: [...components], ids: [...variables.ids] };
}

/**
 * Moves the values of a style that several lines use to one list, when that takes fewer bytes. A name with two sets of
 * values stays on the lines: the list could not tell them apart.
 */
function shareStyles(roots: NodeProps[], styled: Styled): [string, string][] {
  const all = (list: NodeProps[]): NodeProps[] => list.flatMap(l => [l, ...all(l.children)]);
  const entries = all(roots);
  const uses = new Map<string, number>();
  for (const attribute of entries.flatMap(l => l.attributes)) {
    if (styled.has(attribute)) uses.set(attribute, (uses.get(attribute) ?? 0) + 1);
  }
  const labels = [...uses.keys()].map(attribute => styled.get(attribute)!.label);
  const shared = new Map([...uses].flatMap(([attribute, times]) => {
    const { label, paints } = styled.get(attribute)!;
    // The list costs one more line, with the name and the values.
    const saves = (times - 1) * paints.length > label.length + '  : \n'.length;
    return saves && labels.indexOf(label) === labels.lastIndexOf(label) ? [[attribute, { label, paints }] as const] : [];
  }));
  for (const line of entries) line.attributes = line.attributes.map(a => shared.get(a)?.label ?? a);
  return [...shared.values()].map(({ label, paints }) => [label, paints]);
}

export const countLines = (nodes: NodeProps[]): number => nodes.reduce((sum, l) => sum + 1 + countLines(l.children), 0);

const either = (value: Slot<string>, write: (v: string) => string): string => values(value).map(write).join(' | ');

function head(l: NodeProps): string {
  const own = l.properties?.map(p => `${p.name}=${either(p.value, v => p.text ? quote(v) : v)}`);
  return [
    l.id, l.type,
    ...(l.name === undefined ? [] : [either(l.name, quote)]),
    ...(l.count ? [`×${l.count}`] : []),
    ...(own?.length ? [`[${own.join(', ')}]`] : []),
  ].join(' ');
}

function lines(l: NodeProps, indent: string): string[] {
  const rest = [...l.attributes, ...(l.texts === undefined ? [] : [`texts ${values(l.texts).map(t => t.map(v => quote(v)).join(', ')).join(' | ')}`])];
  const text = l.text === undefined ? '' : `: ${either(l.text, quote)}`;
  const runs = l.spans === undefined ? '' : `, ${values(l.spans).map(s => s.join('; ')).join(' | ')}`;
  return [
    `${indent}${head(l)}${rest.length ? ` ${rest.join(', ')}` : ''}${text}${runs}`,
    ...(l.notes ?? []).map(note => `${indent}  ${note}`),
    ...l.children.flatMap(child => lines(child, `${indent}  `)),
  ];
}

/** The first line of the answer. `file` goes into the command for the spaces. */
export const summary = (answer: Props, file: string): string => {
  const count = countLines(answer.nodes);
  const id = /^[\w:-]+$/.test(answer.id) ? answer.id : quote(answer.id);
  return `${answer.id}: ${count} line${count === 1 ? '' : 's'}; spaces: underpeel measure ${oneLine(file)} ${id} --all`;
};

export function formatProps(answer: Props, file: string): string {
  const { styles, variables, components } = answer;
  return [
    summary(answer, file),
    ...answer.nodes.flatMap(l => lines(l, '')),
    ...(styles.length ? ['styles used:', ...styles.map(([label, value]) => `  ${label}: ${value}`)] : []),
    ...(variables.length ? ['variables used:', ...variables.map(v => `  ${v}`)] : []),
    ...(components.length ? ['components used:', ...components.map(([n, times]) => `  ${quote(n)}${times > 1 ? ` ×${times}` : ''}`)] : []),
  ].join('\n');
}
