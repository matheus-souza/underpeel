/** What a person needs to write the UI of a node, apart from the spaces. Pure: no file, process or network. */
import { contract, formatContract, type Contract } from './contract.ts';
import { drawingIn, isHidden, placesChildren } from './measure.ts';
import { undrawn, type Alias, type Color, type DesignNode, type Paint, type TextStyle } from './node.ts';
import { interactions, still } from './prototype.ts';
import { nodeArguments, oneLine, quote } from './text.ts';

/** What the nodes refer to by id. */
export interface Context {
  styles: Record<string, { name: string }>;
  /** Names by component id, for an instance swap. */
  components: Record<string, string>;
  variables: Record<string, string>;
  /** The node of each style that was read: it has the values that the engine leaves out of a node. Null: not read. */
  styleNodes?: Record<string, DesignNode | null>;
  /** The value of each color variable in each mode of its collection, by variable id. */
  modes?: Record<string, ModeValue[]>;
}

export interface ModeValue { name: string; hex: string; default: boolean; collection?: string }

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
  /** Where the box starts, from the box of the entry above it, as `8 -230`. Only when no auto layout sets it. */
  at?: Slot<string>;
  /** What a shape goes around, and the room on each side. */
  around?: Slot<string>;
  attributes: string[];
  /** The content of a text node. */
  text?: Slot<string>;
  /** Runs of another style, such as `span "more": font Inter 700 16`. */
  spans?: Slot<string[]>;
  /** The texts inside a closed instance that no text property gives. */
  texts?: Slot<string[]>;
  /** Annotations, whole. */
  notes?: string[];
  /** Where a touch goes: `on click: navigate to "Cart" [1:2]`. */
  prototype?: string[];
  /** What is inside a closed instance, apart from texts: equal siblings have the same. Not in the answer. */
  interior?: string;
  /** How many equal siblings this line is. */
  count?: number;
  children: NodeProps[];
}

export interface Props {
  id: string;
  /** What a person can set on the component that was asked. */
  contract?: Contract;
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
  /** The nodes right under the one that was asked, one by one: equal siblings are not joined. */
  parts: { id: string; type: string; name?: string; at?: string }[];
}

const isEach = <T>(value: Slot<T>): value is { each: T[] } =>
  value !== null && typeof value === 'object' && 'each' in value;
const values = <T>(value: Slot<T>): T[] => isEach(value) ? value.each : [value];
const num = (n: number): number => Math.round(n * 100) / 100 + 0;
const name = (text: string): string => text.trim() ? oneLine(text) : '';
/** Keeps the line breaks of a content, which `quote` escapes: the text stays on one line. */
const content = (text: string): string => text.split(/\r\n|[\n\r\u2028\u2029]/).map(name).join('\n');
/** A value of a variant can go bare, unless it could pass for more than a value. */
export const bare = (text: string): string => /^[\p{L}\p{N} _.+/-]*$/u.test(text) ? text : quote(text);

const shown = (paint: Paint): boolean => paint.visible !== false;

const hexOf = ({ r = 0, g = 0, b = 0 }: Partial<Color>): string =>
  `#${[r, g, b].map(c => Math.round(c * 255).toString(16).padStart(2, '0')).join('')}`;

export function color(value: Partial<Color>, opacity = 1): string {
  const alpha = num((value.a ?? 1) * opacity);
  return `${hexOf(value)}${alpha < 1 ? `/${alpha}` : ''}`;
}

const blendOf = (mode: string | undefined): string[] =>
  mode && mode !== 'NORMAL' && mode !== 'PASS_THROUGH' ? [`blend ${mode.toLowerCase().replaceAll('_', ' ')}`] : [];

/** The variables that the nodes use, and their names. */
class Variables {
  readonly ids = new Set<string>();
  readonly used = new Set<string>();
  private readonly names: Record<string, string>;
  private readonly modes: Record<string, ModeValue[]>;
  /** Each color that a variable sets, with the values of that variable in its modes. */
  private readonly colors: { all: ModeValue[]; hex: string }[] = [];
  constructor(names: Record<string, string>, modes: Record<string, ModeValue[]> = {}) {
    this.names = names;
    this.modes = modes;
  }

  see(alias: Alias | undefined, value: Color | Partial<Color>): void {
    const all = this.modes[alias?.id ?? ''] ?? [];
    // A variable with one mode says nothing about the mode in use.
    if (all.length > 1) this.colors.push({ all, hex: hexOf(value) });
  }

  /**
   * `colors match mode "Dark"`, a deduction: the file does not say the mode. In each collection one mode, and only one,
   * explains all its colors, it has the same name in all of them and it is not the default one. Else nothing.
   */
  mode(): string[] {
    const left = new Map<string | undefined, ModeValue[]>();
    for (const { all, hex } of this.colors) {
      const { collection } = all[0]!;
      const equal = all.filter(mode => mode.hex === hex).map(mode => mode.name);
      left.set(collection, (left.get(collection) ?? all).filter(mode => equal.includes(mode.name)));
    }
    const found = [...left.values()];
    const [first] = found[0] ?? [];
    if (!first || found.some(modes => modes.length !== 1 || modes[0]!.name !== first.name)) return [];
    return found.every(modes => modes[0]!.default) ? [] : [`colors match mode ${quote(name(first.name))}`];
  }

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

type Point = [number, number];

/**
 * The sides of a node. The engine gives the box that holds the turned node: the sides come back from it, but not near 45
 * degrees, where every shape has the same box. Then `exact` is false.
 */
function sidesOf({ absoluteBoundingBox: box }: DesignNode, turn: number): { box?: { width: number; height: number }; exact: boolean } {
  if (!box) return { exact: false };
  const angle = turn * Math.PI / 180, across = Math.abs(Math.cos(angle)), down = Math.abs(Math.sin(angle)), apart = across ** 2 - down ** 2;
  const width = (box.width * across - box.height * down) / apart, height = (box.height * across - box.width * down) / apart;
  return Math.abs(apart) < 0.2 || width < 0 || height < 0 ? { box, exact: false } : { box: { width, height }, exact: true };
}

/**
 * The gradient as CSS writes it, so that code can take it as it is. CSS has no diamond, and turns no ellipse: then the line
 * has the same parts, in the same order. `turn` is the rotation of the node, which the code gives to the node.
 */
function gradient(paint: Paint, node: DesignNode, variables: Variables, turn: number): string {
  const kind = paint.type!.slice('GRADIENT_'.length).toLowerCase();
  const all = (paint.gradientStops ?? []).map(s => {
    variables.see(s.boundVariables?.color, s.color);
    return { at: s.position, text: `${color(s.color, paint.opacity)}${variables.note(s.boundVariables?.color)}` };
  });
  const write = (stops: typeof all): string => stops.map(s => `${s.text} ${num(s.at * 100)}%`).join(', ');
  const handles = paint.gradientHandlePositions ?? [], { box, exact } = sidesOf(node, turn);
  const end = exact ? '' : ' approximate';
  const [from, to, side] = handles.map(({ x, y }): Point => [x * (box?.width ?? 0), y * (box?.height ?? 0)]);
  const plain = `${kind}-gradient(${write(all)})`;
  if (!box || !from || !to) return plain;
  const u: Point = [to[0] - from[0], to[1] - from[1]];
  if (kind === 'linear') {
    const text = linear(box, from, u, side, place => write(all.map(s => ({ ...s, at: place(s.at) }))));
    return text === undefined ? plain : text + end;
  }
  // Without the third handle, the two axes are equal.
  const v: Point = side ? [side[0] - from[0], side[1] - from[1]] : [-u[1], u[0]];
  const area = u[0] * v[1] - u[1] * v[0];
  if (!area) return plain;
  const square = Math.abs(u[0] * v[0] + u[1] * v[1]) < 0.01 * Math.abs(area);
  const center = `at ${num(handles[0]!.x * 100)}% ${num(handles[0]!.y * 100)}%`;
  if (kind === 'angular') {
    // Where a part of the turn ends in the box: an ellipse spreads the colors in an uneven way.
    const degrees = ([x, y]: Point): number => Math.atan2(x, -y) * 180 / Math.PI;
    const start = degrees(u);
    const place = (at: number): number => {
      const angle = at * 2 * Math.PI, whole = Math.floor(at);
      if (at === whole) return at;
      const stop = degrees([u[0] * Math.cos(angle) + v[0] * Math.sin(angle), u[1] * Math.cos(angle) + v[1] * Math.sin(angle)]);
      const clockwise = ((area > 0 ? stop - start : start - stop) % 360 + 360) % 360;
      return whole + clockwise / 360;
    };
    const stops = all.map(s => ({ ...s, at: area > 0 ? place(s.at) : 1 - place(s.at) }));
    const even = square && Math.abs(Math.hypot(...u) / Math.hypot(...v) - 1) < 0.01;
    return `conic-gradient(from ${num((start + 360) % 360)}deg ${center}, ${write(area > 0 ? stops : stops.toReversed())})${even ? end : ' approximate'}`;
  }
  const { radii: [across, down], degrees } = kind === 'radial' ? ellipse(u, v) : upright([Math.hypot(...u), Math.hypot(...v)], Math.atan2(u[1], u[0]));
  // A turned axis goes along no side of the box, so a part of a side says nothing.
  const radii = degrees ? `${num(across)}px ${num(down)}px` : `${num(across / box.width * 100)}% ${num(down / box.height * 100)}%`;
  return `${kind}-gradient(${radii} ${center}, ${write(all)})${degrees ? ` turned ${degrees}deg` : ''}${kind === 'radial' || square ? end : ' approximate'}`;
}

/** The two radii and the turn of an axis, with the smallest turn that says the same: the first radius goes across. */
function upright([first, second]: Point, angle: number): { radii: Point; degrees: number } {
  const quarters = Math.round(angle / (Math.PI / 2));
  const degrees = Math.round((angle * 180 / Math.PI - quarters * 90) * 10) / 10;
  return { radii: quarters % 2 ? [second, first] : [first, second], degrees: degrees || 0 };
}

/** The ellipse with these two conjugate radii, which can be at any angle to each other: its own axes, from the SVD. */
function ellipse([a, b]: Point, [c, d]: Point): { radii: Point; degrees: number } {
  const sum = a * a + b * b + c * c + d * d, spread = Math.hypot(a * a + c * c - b * b - d * d, 2 * (a * b + c * d));
  const radii: Point = [Math.sqrt((sum + spread) / 2), Math.sqrt(Math.max(0, sum - spread) / 2)];
  // A circle has no turn.
  if (spread < 0.005 * sum) return { radii, degrees: 0 };
  return upright(radii, Math.atan2(2 * (a * b + c * d), a * a + c * c - b * b - d * d) / 2);
}

function linear(box: { width: number; height: number }, [x0, y0]: Point, [ux, uy]: Point, side: Point | undefined, write: (place: (at: number) => number) => string): string | undefined {
  // The colors are equal along the line to the third handle: the gradient goes across it, not always to the second one.
  let [dx, dy] = [ux, uy];
  if (side) {
    [dx, dy] = [side[1] - y0, x0 - side[0]];
    if (dx * ux + dy * uy < 0) [dx, dy] = [-dx, -dy];
    // In a line, which has no height, the third handle can be at the first one.
    if (!dx && !dy) [dx, dy] = [ux, uy];
  }
  const length = Math.hypot(dx, dy);
  if (!length) return undefined;
  [dx, dy] = [dx / length, dy / length];
  // The gradient line of CSS goes through the center, and its ends touch the corners of the box.
  const line = Math.abs(dx) * box.width + Math.abs(dy) * box.height;
  // A line has no height, and a gradient across it has no size.
  if (line < 0.01) return undefined;
  const start = dx * (x0 - box.width / 2) + dy * (y0 - box.height / 2);
  const span = dx * ux + dy * uy;
  // As in CSS: 0 goes up, and 90 goes right.
  const angle = Math.round((Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360 * 10) / 10 % 360;
  return `linear-gradient(${angle}deg, ${write(at => (start + at * span) / line + 0.5)})`;
}

function paintText(p: Paint, node: DesignNode, variables: Variables, turn: number): string {
  return [paintValue(p, node, variables, turn), ...blendOf(p.blendMode)].join(' ');
}

function paintValue(p: Paint, node: DesignNode, variables: Variables, turn: number): string {
  if (p.type === 'SOLID' && p.color) {
    variables.see(p.boundVariables?.color, p.color);
    return `${color(p.color, p.opacity)}${variables.note(p.boundVariables?.color)}`;
  }
  if (p.type?.startsWith('GRADIENT_')) return gradient(p, node, variables, turn);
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
  variables.see(e.boundVariables?.color, e.color);
  return [`${e.type === 'DROP_SHADOW' ? 'shadow' : 'inner-shadow'} ${num(e.offset?.x ?? 0)} ${num(e.offset?.y ?? 0)} ${radius}${spread} `
    + `${color(e.color)}${variables.note(e.boundVariables?.color)}`, ...blendOf(e.blendMode)].join(' ');
}

const SIDES = ['top', 'right', 'bottom', 'left'] as const;

function strokes(node: DesignNode, variables: Variables, turn: number): string[] {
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
  return [`stroke ${paints.map(p => paintText(p, node, variables, turn)).join(' + ')}${widths ? ` ${widths}` : ''}${variables.note(...bound)}${align}`];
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

export const degreesOf = (radians = 0): number => Math.round(radians * 180 / Math.PI);

/** `turn` is the rotation of the node and of what holds it, in degrees: the box of the engine is the turned one. */
function size(node: DesignNode, variables: Variables, turn: number): string[] {
  const half = ((turn % 180) + 180) % 180;
  const turned = node.absoluteBoundingBox;
  const box = half === 90 && turned ? { width: turned.height, height: turned.width } : turned;
  const sides = ([
    ['w', node.layoutSizingHorizontal, box?.width, 'width', node.minWidth, node.maxWidth],
    ['h', node.layoutSizingVertical, box?.height, 'height', node.minHeight, node.maxHeight],
  ] as const).flatMap(([label, sizing, length, property, min, max]) => {
    const value = SIZING[sizing ?? ''] ?? (length === undefined ? undefined : `${num(length)}${variables.note(...boundTo(node, property === 'width' ? 'size.x' : 'size.y'), ...boundTo(node, property))}`);
    if (value === undefined) return [];
    const limits = ([['min', min], ['max', max]] as const)
      .flatMap(([end, n]) => n ? [`${end} ${num(n)}${variables.note(...boundTo(node, `${end}${label === 'w' ? 'Width' : 'Height'}`))}`] : []);
    return [`${label} ${value}${limits.length ? ` (${limits.join(', ')})` : ''}`];
  });
  // At any other angle, the sides of the node are not those of its box.
  return half === 0 || half === 90 || !sides.length ? sides : [...sides.slice(0, -1), `${sides.at(-1)} (rotated box)`];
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
  const degrees = degreesOf(node.rotation);
  return [
    ...(node.opacity !== undefined && node.opacity < 1 ? [`opacity ${num(node.opacity)}${variables.note(...boundTo(node, 'opacity'))}`] : []),
    ...blendOf(node.blendMode),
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

const REMOVABLE = ['italic', ...Object.values(DECORATIONS), ...Object.values(CASES)];

const LISTS: Record<string, string> = { ORDERED: 'numbered list', UNORDERED: 'bulleted list' };

function spans(node: DesignNode, base: string[], variables: Variables, turn: number): string[] {
  const { characters = '', characterStyleOverrides: runs = [], styleOverrideTable: table = {} } = node;
  const found: string[] = [];
  for (let start = 0, end = 1; start < runs.length; start = end++) {
    while (end < runs.length && runs[end] === runs[start]) end++;
    const override = table[String(runs[start])];
    if (!override) continue;
    const run = typography({ ...node.style, ...override }, variables);
    const other = [
      ...run.filter(part => !base.includes(part)),
      // What the text has and the run takes away.
      ...(base.some(p => p.startsWith('letter ')) && !run.some(p => p.startsWith('letter ')) ? ['letter 0'] : []),
      ...REMOVABLE.filter(part => base.includes(part) && !run.includes(part)).map(part => `not ${part}`),
      ...(override.fills ?? []).filter(shown).map(p => `fill ${paintText(p, node, variables, turn)}`),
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
    const property = bare(name(key.replace(/#\d+:\d+$/, '')));
    if (type === 'TEXT') return { name: property, value: content(String(value)), text: true };
    if (type !== 'INSTANCE_SWAP') return { name: property, value: bare(name(String(value))) };
    const swap = components[String(value)];
    const id = /^[\w:;-]+$/.test(String(value)) ? String(value) : quote(name(String(value)));
    return { name: property, value: swap === undefined ? `unknown component ${id}` : quote(name(swap)) };
  });
}

const PAINTED = new Set(['TEXT', 'VECTOR', 'ELLIPSE', 'RECTANGLE', 'LINE', 'STAR', 'REGULAR_POLYGON', 'BOOLEAN_OPERATION']);
const COMPONENTS = new Set(['INSTANCE', 'COMPONENT', 'COMPONENT_SET']);

const paintsBox = (node: DesignNode): boolean => [node.fills, node.strokes, node.effects].some(list => list?.some(shown));

/**
 * The shapes that go around the layers in front of them, such as the circle behind an icon, and the room on each side. In
 * an auto layout the padding says it. In a drawing it is artwork. A shape that holds only a part of what is in front of it
 * is not around it.
 */
const PLAIN = new Set(['RECTANGLE', 'ELLIPSE']);

function surrounding(root: DesignNode): Map<DesignNode, string> {
  const found = new Map<DesignNode, string>();
  const visit = (node: DesignNode): void => {
    const children = visible(node);
    children.forEach(visit);
    if (!placesChildren(node)) return;
    const at = children.findIndex(c => PLAIN.has(c.type) && !c.isMask && (paintsBox(c) || styleOf(c, 'fill') !== undefined || styleOf(c, 'stroke') !== undefined));
    const behind = children[at], box = behind?.absoluteBoundingBox, inside = children.slice(at + 1);
    const boxes = inside.flatMap(c => c.absoluteBoundingBox ?? []);
    if (!behind || !box || !boxes.length || boxes.length < inside.length) return;
    const room = [
      Math.min(...boxes.map(b => b.y)) - box.y, box.x + box.width - Math.max(...boxes.map(b => b.x + b.width)),
      box.y + box.height - Math.max(...boxes.map(b => b.y + b.height)), Math.min(...boxes.map(b => b.x)) - box.x,
    ].map(side => num(side));
    if (room.some(side => side < 0) || !room.some(side => side > 0)) return;
    const what = inside.length === 1 ? quote(name(inside[0]!.name)) : `${inside.length} layers`;
    found.set(behind, `${what} by ${room.every(side => side === room[0]) ? room[0] : room.join(' ')}`);
  };
  visit(root);
  return found;
}

/** What paints inside a node and can show outside of it. Content that a child cuts stays in the box of that child. */
function reach(node: DesignNode): DesignNode[] {
  return visible(node).flatMap(child => {
    const inner = reach(child);
    const own = child.type === 'TEXT' || paintsBox(child) || (child.clipsContent === true && inner.length > 0);
    return [...(own ? [child] : []), ...(child.clipsContent ? [] : inner)];
  });
}

/** Top left, top right, bottom right and bottom left, as `rectangleCornerRadii`. */
const radiiOf = (node: DesignNode): number[] => node.rectangleCornerRadii ?? Array<number>(4).fill(node.cornerRadius ?? 0);

/** True when the node cuts something that a person would see: what passes its box or one of its round corners. */
function clips(node: DesignNode): boolean {
  const box = node.absoluteBoundingBox;
  if (!node.clipsContent || !box) return false;
  return reach(node).some(child => {
    const inner = child.absoluteBoundingBox;
    if (!inner) return false;
    // How far the sides of the child are inside the sides of the node.
    const left = inner.x - box.x, top = inner.y - box.y;
    const right = box.x + box.width - inner.x - inner.width, bottom = box.y + box.height - inner.y - inner.height;
    if (Math.min(left, top, right, bottom) < -0.5) return true;
    const own = radiiOf(child);
    return [[left, top], [right, top], [right, bottom], [left, bottom]].some(([x, y], corner) => {
      const radius = radiiOf(node)[corner]!, round = own[corner]!;
      // The distance from the center of the corner of the node to the far end of the corner of the child.
      const dx = radius - x! - round, dy = radius - y! - round;
      return dx > 0 && dy > 0 && Math.hypot(dx, dy) + round > radius + 0.5;
    });
  });
}

/** A node gets a line when it paints something, is a component, lays out or cuts its children or carries a note. */
function hasLine(node: DesignNode): boolean {
  // A shape that nothing paints shows nothing.
  return (PAINTED.has(node.type) ? node.type === 'TEXT' || paintsBox(node) : paintsBox(node)) || COMPONENTS.has(node.type)
    || !!DIRECTIONS[node.layoutMode ?? ''] || (node.opacity ?? 1) < 1 || !!node.annotations?.length || !!interactions(node).length || !!node.devStatus?.type
    || !!blendOf(node.blendMode).length || !!degreesOf(node.rotation) || !!node.isMask || clips(node);
}

/** What the engine does not give, and what its images do not show as Figma does, by name. */
function notRead(node: DesignNode): string[] {
  const paints = [...node.fills ?? [], ...node.strokes ?? []].filter(shown);
  const styles = [node.style, ...Object.values(node.styleOverrideTable ?? {})];
  return [...[...new Set([
    ...(node['_figlens']?.unrepresented ?? []).map(u => name(u.feature)),
    ...(styles.some(s => s?.opentypeFlags) ? ['opentypeFlags'] : []),
    ...(paints.some(p => p.imageTransform) ? ['imageTransform'] : []),
  ])].map(feature => `${feature} not read`), ...undrawn(node).map(what => `${name(what)} in render`)];
}

/** The instances right inside an instance, with their variants: what a person can change in a component. */
function contained(node: DesignNode, context: Context): string[] {
  const nearest = (at: DesignNode): DesignNode[] => visible(at).flatMap(c => c.type === 'INSTANCE' ? [c] : nearest(c));
  const runs: { text: string; times: number }[] = [];
  for (const inner of nearest(node)) {
    const own = componentProperties(inner, context).filter(p => !p.text).map(p => `${p.name}=${p.value as string}`);
    const text = `${inner.component ? quote(name(inner.component)) : `unknown component ${quote(name(inner.name))}`}`
      + `${own.length ? ` [${own.join(', ')}]` : ''}`;
    if (runs.at(-1)?.text === text) runs.at(-1)!.times++;
    else runs.push({ text, times: 1 });
  }
  return runs.length ? [`contains ${runs.map(r => `${r.text}${r.times > 1 ? ` ×${r.times}` : ''}`).join(', ')}`] : [];
}

/** All that shows inside an instance, apart from the content of its texts and the sizes that the content sets. */
function interiorOf(node: DesignNode, context: Context): unknown[] {
  const look = (paints: Paint[] = []) => paints.filter(shown).map(p => [p.type, p.color, p.opacity, p.offset, p.radius, p.spread, p.gradientStops, p.gradientHandlePositions]);
  return visible(node).map(c => [c.type, c.component, componentProperties(c, context).filter(p => !p.text),
    look(c.fills), look(c.strokes), look(c.effects), c.strokeWeight, c.individualStrokeWeights, c.rotation,
    c.style, Object.values(c.styleOverrideTable ?? {}), c.cornerRadius, c.rectangleCornerRadii, c.opacity, c.annotations, interiorOf(c, context)]);
}

function describe(filled: Filled, context: Context, variables: Variables, styled: Styled, closed: boolean, turn: number): NodeProps {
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
  const type = text ? typography(node.style ?? {}, variables, node) : [];
  const painted = () => [
    ...styledPaints('fill', (node.fills ?? []).filter(shown).map(p => `fill ${paintText(p, node, variables, turn)}`), filled, context, styled),
    ...styledPaints('stroke', strokes(node, variables, turn), filled, context, styled),
    ...corners(node, variables),
    ...styledPaints('effect', (node.effects ?? []).filter(shown).map(e => effect(e, variables)), filled, context, styled),
  ];
  if (closed) {
    const inside = descendants(node);
    const texts = inside.flatMap(c => c.type === 'TEXT' ? [content(c.characters ?? '')] : []);
    // Each text property gives one of them: it does not come twice.
    for (const property of result.properties ?? []) {
      const at = property.text ? texts.indexOf(property.value as string) : -1;
      if (at >= 0) texts.splice(at, 1);
    }
    const image = inside.some(c => c.fills?.some(p => shown(p) && p.type === 'IMAGE'));
    result.attributes = [...unknown, ...size(node, variables, turn), ...position, ...painted(), ...notRead(node),
      ...modifiers(node, variables), ...(image ? ['has image'] : []), ...status(node),
      ...(inside.some(c => c.devStatus?.type) ? ['ready for dev inside'] : []), ...contained(node, context)];
    result.interior = JSON.stringify(interiorOf(node, context));
    if (texts.length) result.texts = texts;
    const all = [...notes(node, false), ...inside.flatMap(c => notes(c, true))];
    if (all.length) result.notes = all;
    const touches = [...interactions(node), ...inside.flatMap(c => interactions(c).map(line => `on ${quote(name(c.name))}, ${line}`))];
    if (touches.length) result.prototype = touches;
    return result;
  }
  result.attributes = [
    ...unknown,
    ...layout(node),
    ...size(node, variables, turn),
    ...position,
    ...type,
    ...[...new Set(node.lineTypes)].flatMap(t => LISTS[t] ?? []),
    ...painted(),
    ...(clips(node) ? ['clips'] : []),
    ...otherStyles(node, context),
    ...notRead(node),
    ...modifiers(node, variables),
    ...status(node),
  ];
  if (text) {
    result.text = content(node.characters ?? '');
    const runs = spans(node, type, variables, turn);
    if (runs.length) result.spans = runs;
  }
  const all = notes(node, false);
  if (all.length) result.notes = all;
  const touches = interactions(node);
  if (touches.length) result.prototype = touches;
  return result;
}

/** The place of a layer at the start of its box, which is the default. */
const START = '0 0';

function placeIn(from: DesignNode | undefined, node: DesignNode): string | undefined {
  const outer = from?.absoluteBoundingBox, inner = node.absoluteBoundingBox;
  return outer && inner ? `${num(inner.x - outer.x)} ${num(inner.y - outer.y)}` : undefined;
}

/**
 * What equal siblings can differ in: the name of a node, its place, the content of its texts and its text properties. With
 * `inside` false, only what the lines show: the inside of the closed instances is left out.
 */
function shape(l: NodeProps, inside = true): string {
  // Written once: a string inside a string would double its escapes at each level.
  const parts = (n: NodeProps): unknown[] => [n.type, n.count, n.instance ? n.name : null, inside ? n.interior : null, n.at !== undefined, n.around !== undefined, n.attributes,
    n.notes, n.prototype, n.spans !== undefined, n.properties?.map(p => p.text ? p.name : [p.name, p.value]), n.texts !== undefined,
    n.children.map(parts)];
  return JSON.stringify(parts(l));
}

/**
 * The values of equal siblings, in their order. An entry that is already a group has one value for all, or one for
 * each: `size` is how many it stands for, so that the values of the groups do not nest.
 */
function slot<T>(slots: Slot<T>[], peers: number): Slot<T> {
  const each = slots.flatMap(v => isEach(v) ? v.each : Array<T>(peers).fill(v as T));
  return each.every(v => JSON.stringify(v) === JSON.stringify(each[0])) ? each[0]! : { each };
}

/** One entry for a run of siblings of one shape. `outer` is how many nodes each entry stands for, above its own count. */
function merge(peers: NodeProps[], outer = 1): NodeProps {
  const [first] = peers as [NodeProps];
  const times = outer * (first.count ?? 1);
  const take = <T>(read: (l: NodeProps) => Slot<T> | undefined): Slot<T> => slot(peers.map(l => read(l)!), times);
  return {
    ...first,
    ...(first.name === undefined ? {} : { name: take(l => l.name) }),
    ...(first.at === undefined ? {} : { at: take(l => l.at) }),
    ...(first.around === undefined ? {} : { around: take(l => l.around) }),
    ...(first.text === undefined ? {} : { text: take(l => l.text) }),
    ...(first.spans === undefined ? {} : { spans: take(l => l.spans) }),
    ...(first.texts === undefined ? {} : { texts: take(l => l.texts) }),
    ...(first.properties === undefined ? {} : {
      properties: first.properties.map((p, i) => ({ ...p, value: take(l => l.properties![i]!.value) })),
    }),
    children: first.children.map((_, i) => merge(peers.map(l => l.children[i]!), times)),
  };
}

/** What an entry and its children write of their own, in characters. The places do not count. */
const written = (l: NodeProps): number => JSON.stringify([l.name, l.text, l.around, l.spans, l.texts, l.properties?.filter(p => p.text)]).length
  + l.children.reduce((sum, child) => sum + written(child), 0);

/** The most that a group writes of what differs, so that its lines stay inside one line of the limit. */
const MAX_GROUP = 1200;

function group(nodes: NodeProps[]): NodeProps[] {
  const runs: NodeProps[][] = [];
  let last = '', seen = '', total = 0;
  for (const l of nodes) {
    const key = shape(l), look = shape(l, false), length = written(l) + (l.at === undefined ? 0 : JSON.stringify(l.at).length);
    // Without this note, two lines would read the same and stand for different nodes.
    if (key !== last && look === seen) l.attributes.push('differs inside: --expand');
    seen = look;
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
/**
 * `above` is the rotation of what holds the node, in degrees, when the caller knows it. With `each`, every node has its
 * own entry with all its values: equal siblings are not joined, and styles are not listed apart. That is for a comparison,
 * which leaves the prototype out.
 */
export function props(asked: DesignNode, context: Context, expand = false, above = 0, each = false): Props {
  const root = each ? still(asked) : asked;
  const variables = new Variables(context.variables, context.modes);
  const parts: Props['parts'] = [];
  const missing = new Set<string>();
  const styled: Styled = new Map();
  const surroundings = surrounding(root);
  /** What has its drawing on its line. A box inside it is a part of that drawing. */
  const icons = new Set<DesignNode>();
  // `from` is the last node with a line. `placed` is true when the design gives this node its place, and no auto layout does.
  const walk = (raw: DesignNode, held: number, from?: DesignNode, placed = false): NodeProps[] => {
    const turn = held + degreesOf(raw.rotation);
    const isRoot = raw === root;
    const closed = !isRoot && !expand && raw.type === 'INSTANCE';
    const filled = fill(raw, context, missing);
    // A comparison is of the values. The box of a turned node does not start where its children count from.
    const steady = !each && turn % 360 === 0;
    // In a rotated box, the sides of the drawing would not be the ones of the line.
    const drawing = steady && !closed && !filled.unread.size && !(from && icons.has(from)) ? drawingIn(filled.node) : undefined;
    if (drawing) icons.add(raw);
    const own = isRoot || hasLine(filled.node) || filled.unread.size > 0 || drawing !== undefined;
    // A drawing with no line is known by its shapes. In one with a line, they are artwork.
    const free = placesChildren(raw) || (placed && !own);
    const children = closed ? [] : visible(raw).flatMap(c => walk(c, turn, own ? raw : from, steady && (free || c.layoutPositioning === 'ABSOLUTE')));
    if (isRoot) {
      parts.push(...children.map(({ id, type, name: label, at }) =>
        ({ id, type, ...(typeof label === 'string' ? { name: label } : {}), ...(typeof at === 'string' && at !== START ? { at } : {}) })));
    }
    if (!own) return children;
    const at = placed ? placeIn(from, raw) : undefined;
    const entry = describe(filled, context, variables, styled, closed, turn);
    if (drawing) entry.attributes.push(`drawing ${num(drawing.width)}x${num(drawing.height)} at ${placeIn(raw, { ...raw, absoluteBoundingBox: drawing })!}`);
    const around = steady ? surroundings.get(raw) : undefined;
    return [{ ...entry, ...(at !== undefined && { at }), ...(around !== undefined && { around }), children: each ? children : group(children) }];
  };
  const nodes = walk(root, above);
  nodes[0]!.attributes.push(...variables.mode());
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
  const styles = each ? [] : shareStyles(nodes, styled);
  const forget = (l: NodeProps): void => {
    delete l.interior;
    if (l.at === START) delete l.at;
    l.children.forEach(forget);
  };
  nodes.forEach(forget);
  const settable = contract(root, context.components);
  return { id: root.id, ...(settable && { contract: settable }), parts, styles, missingStyles: [...missing], nodes, variables: [...variables.used], components: [...components], ids: [...variables.ids] };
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

/** The text of an entry and of its children. */
export function lines(l: NodeProps, indent: string): string[] {
  const rest = [...(l.at === undefined ? [] : [`at ${either(l.at, v => v)}`]), ...l.attributes, ...(l.around === undefined ? [] : [`around ${either(l.around, v => v)}`]), ...(l.texts === undefined ? [] : [`texts ${values(l.texts).map(t => t.map(v => quote(v)).join(', ')).join(' | ')}`])];
  const text = l.text === undefined ? '' : `: ${either(l.text, quote)}`;
  const runs = l.spans === undefined ? '' : `, ${values(l.spans).map(s => s.join('; ')).join(' | ')}`;
  return [
    `${indent}${head(l)}${rest.length ? ` ${rest.join(', ')}` : ''}${text}${runs}`,
    ...(l.notes ?? []).map(note => `${indent}  ${note}`),
    ...(l.prototype ?? []).map(touch => `${indent}  prototype ${touch}`),
    ...l.children.flatMap(child => lines(child, `${indent}  `)),
  ];
}

/** The first line of the answer. `file` goes into the command for the spaces. */
export const summary = (answer: Props, file: string, link?: string): string => {
  const count = countLines(answer.nodes);
  return `${answer.id}: ${count} line${count === 1 ? '' : 's'}; spaces: underpeel measure ${nodeArguments(file, answer.id, link)} --all`;
};

export function formatProps(answer: Props, file: string, link?: string): string {
  const { styles, variables, components } = answer;
  return [
    summary(answer, file, link),
    ...(answer.contract ? formatContract(answer.contract, bare) : []),
    ...answer.nodes.flatMap(l => lines(l, '')),
    ...(styles.length ? ['styles used:', ...styles.map(([label, value]) => `  ${label}: ${value}`)] : []),
    ...(variables.length ? ['variables used:', ...variables.map(v => `  ${v}`)] : []),
    ...(components.length ? ['components used:', ...components.map(([n, times]) => `  ${quote(n)}${times > 1 ? ` ×${times}` : ''}`)] : []),
  ].join('\n');
}
