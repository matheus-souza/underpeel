/**
 * Makes the SVG of the engine simple to convert. The engine writes the place of the node in the page, and a clip also when
 * it cuts nothing. Here the drawing starts at 0, and only the clips that cut something stay. What it does not know stays
 * as the engine wrote it. This module is pure: text in, text out.
 */
type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number];
interface Tag { name: string; attributes: Map<string, string>; children: Tag[] }
/** Left, top, right, bottom. */
type Edges = [number, number, number, number];
interface Segment { command: string; points: number[] }

export interface CleanSvg {
  svg: string;
  /** What a vector format of a platform can lack, in the words of the output. */
  uses: string[];
  /** True when the drawing passes the box of the image, which cuts it. */
  cut: boolean;
}

const SAME: Matrix = [1, 0, 0, 1, 0, 0];
/** A difference in px that nobody sees: the engine rounds to 4 decimal places. */
const NOISE = 0.01;
/** A drawing that passes its box by less than this is not cut for a person. */
const SEEN = 0.1;

/** Something that this module does not know: the SVG stays as it was. */
class Unknown extends Error {}

const USES: [RegExp, string][] = [
  [/<(linear|radial)Gradient\b/, 'gradient'], [/<filter\b/, 'shadow or blur'], [/<mask\b/, 'mask'],
  [/<(image|pattern)\b/, 'image'], [/mix-blend-mode/, 'blend'],
];

const num = (value: number): string => String(Math.round(value * 1000) / 1000 || 0);

function parse(text: string): Tag {
  const root: Tag = { name: '', attributes: new Map(), children: [] };
  const open = [root];
  let end = 0;
  for (const match of text.matchAll(/<(\/?)([A-Za-z]+)((?:\s+[\w:-]+="[^"<]*")*)\s*(\/?)>/g)) {
    if (text.slice(end, match.index).trim()) throw new Unknown();
    end = match.index + match[0].length;
    const [, closing, name, attributes, alone] = match;
    if (closing) {
      if (open.pop()!.name !== name || !open.length) throw new Unknown();
      continue;
    }
    const tag: Tag = { name: name!, attributes: new Map([...attributes!.matchAll(/([\w:-]+)="([^"]*)"/g)].map(a => [a[1]!, a[2]!])), children: [] };
    open.at(-1)!.children.push(tag);
    if (!alone) open.push(tag);
  }
  const [svg, ...others] = root.children;
  if (text.slice(end).trim() || open.length !== 1 || svg?.name !== 'svg' || others.length) throw new Unknown();
  return svg;
}

/** Only the attributes of the list: another one could change the drawing. */
function only(tag: Tag, ...known: string[]): void {
  for (const name of tag.attributes.keys()) if (!known.includes(name)) throw new Unknown();
}

const numbers = (text: string): number[] => {
  const found = text.trim() === '' ? [] : text.trim().split(/[\s,]+/).map(Number);
  if (found.some(n => !Number.isFinite(n))) throw new Unknown();
  return found;
};

function matrixOf(text: string | undefined): Matrix {
  if (text === undefined) return SAME;
  const [, kind, values] = /^(translate|matrix)\(([^()]*)\)$/.exec(text.trim()) ?? [];
  const found = numbers(values ?? '');
  if (kind === 'matrix' && found.length === 6) return found as Matrix;
  if (kind === 'translate' && found.length === 2) return [1, 0, 0, 1, found[0]!, found[1]!];
  throw new Unknown();
}

const times = ([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix =>
  [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];

const POINTS: Record<string, number> = { M: 1, L: 1, Q: 2, C: 3, Z: 0 };

function pathOf(text: string, [a, b, c, d, e, f]: Matrix): Segment[] {
  const found = [...text.matchAll(/([A-Za-z])([^A-Za-z]*(?:e-?\d+[^A-Za-z]*)*)/g)];
  if (found.map(m => m[0]).join('') !== text.trim()) throw new Unknown();
  return found.map(([, command, values]) => {
    const own = numbers(values!);
    if (POINTS[command!] === undefined || own.length !== POINTS[command!]! * 2) throw new Unknown();
    return { command: command!, points: own.map((v, i) => i % 2 ? b * own[i - 1]! + d * v + f : a * v + c * own[i + 1]! + e) };
  });
}

/** The box of a path. A handle of a curve is out of the curve, so it does not count. */
function edgesOf(path: Segment[]): Edges {
  const edges: Edges = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (axis: number, value: number): void => {
    edges[axis] = Math.min(edges[axis]!, value);
    edges[axis + 2] = Math.max(edges[axis + 2]!, value);
  };
  let last = [0, 0];
  for (const { command, points } of path) {
    if (command === 'Z') continue;
    for (const axis of [0, 1]) {
      const own = points.filter((_, i) => i % 2 === axis), p = last[axis]!;
      add(axis, own.at(-1)!);
      // A quadratic curve is the cubic one with these handles.
      const [q, r, s] = command === 'Q' ? [p + (own[0]! - p) * 2 / 3, own[1]! + (own[0]! - own[1]!) * 2 / 3, own[1]!] : own;
      if (r === undefined || s === undefined) continue;
      const x = s - p + 3 * (q! - r), y = 2 * (p - 2 * q! + r), z = q! - p, root = Math.sqrt(y * y - 4 * x * z);
      for (const t of Math.abs(x) < 1e-9 ? [-z / y] : [(-y + root) / (2 * x), (-y - root) / (2 * x)]) {
        if (t > 0 && t < 1) add(axis, (1 - t) ** 3 * p + 3 * (1 - t) ** 2 * t * q! + 3 * (1 - t) * t * t * r + t ** 3 * s);
      }
    }
    last = points.slice(-2);
  }
  return edges;
}

const join = (a: Edges, b: Edges): Edges => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
const inside = (inner: Edges, outer: Edges, room: number): boolean =>
  inner[0] >= outer[0] - room && inner[1] >= outer[1] - room && inner[2] <= outer[2] + room && inner[3] <= outer[3] + room;

/** True when a path is the four sides of its box, so that the box says it all. */
function isBox(path: Segment[], [left, top, right, bottom]: Edges): boolean {
  const near = (a: number, b: number): boolean => Math.abs(a - b) < NOISE;
  const corners: string[] = [];
  for (const { points } of path) {
    const places: string[] = [];
    for (let i = 0; i < points.length; i += 2) {
      const [x, y] = [points[i]!, points[i + 1]!];
      if (!(near(x, left) || near(x, right)) || !(near(y, top) || near(y, bottom))) return false;
      places.push(`${near(x, left)} ${near(y, top)}`);
    }
    // The engine writes a corner without a radius as a curve of no size.
    if (new Set(places).size > 1) return false;
    if (places[0] !== undefined && places[0] !== corners.at(-1)) corners.push(places[0]);
  }
  if (corners.length > 1 && corners[0] === corners.at(-1)) corners.pop();
  return path.filter(s => s.command === 'M').length === 1 && corners.length === 4 && new Set(corners).size === 4
    && corners.every((c, i) => c.split(' ').filter((v, k) => v !== corners[(i + 1) % 4]!.split(' ')[k]).length === 1);
}

/** True when a clip without a hollow, such as the circle of a button, holds the whole box of what it clips. */
function holds(path: Segment[], box: Edges): boolean {
  if (path.filter(s => s.command === 'M').length !== 1) return false;
  const points: [number, number][] = [];
  let last = [0, 0];
  for (const { points: own } of path) {
    if (!own.length) continue;
    const handles = [last, ...Array.from({ length: own.length / 2 }, (_, i) => own.slice(i * 2, i * 2 + 2))];
    for (let step = own.length > 2 ? 1 : 8; step <= 8; step++) {
      // Each round puts a point between two: what stays is the point of the curve.
      let rest = handles;
      while (rest.length > 1) rest = rest.slice(1).map((p, i) => p.map((v, k) => rest[i]![k]! + (v - rest[i]![k]!) * step / 8));
      points.push(rest[0] as [number, number]);
    }
    last = handles.at(-1)!;
  }
  const side = ([ax, ay]: number[], [bx, by]: number[], [x, y]: number[]): number => (bx! - ax!) * (y! - ay!) - (by! - ay!) * (x! - ax!);
  const edges = points.map((p, i) => [p, points[(i + 1) % points.length]!] as const).filter(([p, q]) => Math.hypot(p[0] - q[0], p[1] - q[1]) > NOISE);
  const [left, top, right, bottom] = box, corners = [[left, top], [right, top], [right, bottom], [left, bottom]];
  // A clip of no size hides all.
  return edges.length > 0 && [1, -1].some(way => edges.every(([p, q]) => [...points, ...corners].every(c => way * side(p, q, c) >= -NOISE)));
}

const write = (path: Segment[]): string => path.map(({ command, points }) => command + points.map(num).join(' ')).join('');

/** What a tag draws. `reach` is how far the tip of a sharp corner of a stroke can pass `edges`. */
interface Drawn { lines: string[]; edges?: Edges; reach: number }

const grow = ([left, top, right, bottom]: Edges, by: number): Edges => [left - by, top - by, right + by, bottom + by];
/** True for a move and a turn: a stroke keeps its width. */
const keepsWidth = ([a, b, c, d]: Matrix): boolean => Math.abs(Math.hypot(a, b) - 1) < 1e-3 && Math.abs(Math.hypot(c, d) - 1) < 1e-3 && Math.abs(a * c + b * d) < 1e-3;
const STROKE = ['stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset'];

/** False for a group with nothing to draw. */
const draws = (tag: Tag): boolean => tag.name === 'g' ? tag.children.some(draws) : tag.attributes.get('d') !== '';

class Cleaner {
  private readonly svg: Tag;
  private readonly view: Edges;
  private readonly found = new Map<string, Tag>();
  private readonly defs: string[] = [];
  /** The new name of each definition, by what it says. */
  private readonly written = new Map<string, string>();
  cut = false;
  /** True when two parts or more have one opacity together. */
  faded = false;

  /** `box` is the size of the node. The engine rounds the size of an image up, and the place of the drawing is of the box. */
  constructor(svg: Tag, box?: { width: number; height: number }) {
    this.svg = svg;
    only(svg, 'width', 'height', 'viewBox', 'fill', 'xmlns');
    const [x, y, width, height] = numbers(svg.attributes.get('viewBox') ?? '');
    if (x !== 0 || y !== 0 || !width || !height || svg.attributes.get('fill') !== 'none') throw new Unknown();
    this.view = [0, 0, box?.width ?? width, box?.height ?? height];
    for (const tag of svg.children.filter(c => c.name === 'defs').flatMap(c => c.children)) this.found.set(tag.attributes.get('id') ?? '', tag);
  }

  run(): string {
    const lines = this.svg.children.filter(c => c.name !== 'defs').flatMap(c => this.draw(c, SAME).lines);
    const [, , width, height] = this.view.map(num);
    const size = `width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"`;
    return [`<svg xmlns="http://www.w3.org/2000/svg" ${size} fill="none">`,
      ...(this.defs.length ? ['<defs>', ...this.defs, '</defs>'] : []), ...lines, '</svg>', ''].join('\n');
  }

  private definition(reference: string, name: string): Tag {
    const tag = this.found.get(/^url\(#([^()]+)\)$/.exec(reference)?.[1] ?? '');
    if (tag?.name !== name && !(name === 'gradient' && /Gradient$/.test(tag?.name ?? ''))) throw new Unknown();
    return tag!;
  }

  private define(letter: string, text: (id: string) => string): string {
    const key = text('');
    let id = this.written.get(key);
    if (id === undefined) {
      id = `${letter}${this.written.size + 1}`;
      this.written.set(key, id);
      this.defs.push(text(id));
    }
    return `url(#${id})`;
  }

  private gradient(reference: string, matrix: Matrix): string {
    const tag = this.definition(reference, 'gradient');
    if (tag.attributes.get('gradientUnits') !== 'userSpaceOnUse' || tag.children.some(c => c.name !== 'stop')) throw new Unknown();
    only(tag, 'id', 'gradientUnits', 'gradientTransform', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'fx', 'fy', 'spreadMethod');
    const said = (t: Tag, skip: string[] = []): string => [...t.attributes].filter(([k]) => !skip.includes(k)).map(([k, v]) => ` ${k}="${v}"`).join('');
    // Its values can be from 0 to 1, where 3 decimal places are not enough.
    const moved = times(matrix, matrixOf(tag.attributes.get('gradientTransform'))).map(v => Math.round(v * 1e5) / 1e5 || 0).join(' ');
    return this.define('g', id => `<${tag.name} id="${id}"${said(tag, ['id', 'gradientTransform'])}${moved === SAME.join(' ') ? '' : ` gradientTransform="matrix(${moved})"`}>`
      + `${tag.children.map(c => `<stop${said(c)}/>`).join('')}</${tag.name}>`);
  }

  private clip(reference: string, matrix: Matrix): { path: Segment[]; edges: Edges; rule: string } {
    const tag = this.definition(reference, 'clipPath'), [shape, ...others] = tag.children;
    only(tag, 'id');
    if (!shape || others.length) throw new Unknown();
    let text = shape.attributes.get('d');
    if (shape.name === 'rect') {
      only(shape, 'x', 'y', 'width', 'height');
      const [x, y, width, height] = ['x', 'y', 'width', 'height'].map(k => Number(shape.attributes.get(k) ?? 0)) as Edges;
      text = `M${x} ${y}L${x + width} ${y}L${x + width} ${y + height}L${x} ${y + height}Z`;
    } else only(shape, 'd', 'clip-rule');
    if (!text) throw new Unknown();
    const path = pathOf(text, matrix);
    return { path, edges: edgesOf(path), rule: shape.attributes.get('clip-rule') === 'evenodd' ? ' clip-rule="evenodd"' : '' };
  }

  private stroke({ attributes }: Tag, matrix: Matrix, opacity: number): { text: string; half: number; reach: number } {
    const stroke = attributes.get('stroke');
    if (stroke === undefined) return { text: '', half: 0, reach: 0 };
    if (!keepsWidth(matrix)) throw new Unknown();
    const half = Number(attributes.get('stroke-width') ?? 1) / 2, sharp = (attributes.get('stroke-linejoin') ?? 'miter') === 'miter';
    const alpha = Number(attributes.get('stroke-opacity') ?? 1) * opacity;
    const others = STROKE.flatMap(k => k !== 'stroke-opacity' && attributes.has(k) ? [` ${k}="${attributes.get(k)}"`] : []).join('');
    return {
      text: ` stroke="${stroke.startsWith('url(') ? this.gradient(stroke, matrix) : stroke}"${others}${alpha === 1 ? '' : ` stroke-opacity="${num(alpha)}"`}`,
      half, reach: sharp ? half * (Number(attributes.get('stroke-miterlimit') ?? 4) - 1) : half,
    };
  }

  /** One opacity over two parts is not the same as one for each, where they are one over the other. */
  private fade(lines: string[], opacity: number): string[] {
    if (opacity === 1) return lines;
    this.faded = true;
    return [`<g opacity="${num(opacity)}">`, ...lines, '</g>'];
  }

  /** `faint` is the opacity of the groups that hold only this. */
  private draw(tag: Tag, above: Matrix, faint = 1): Drawn {
    const { attributes } = tag, matrix = times(above, matrixOf(attributes.get('transform')));
    const opacity = Number(attributes.get('opacity') ?? 1) * faint;
    let lines: string[], edges: Edges | undefined, reach = 0;
    if (tag.name === 'path') {
      only(tag, 'd', 'fill', 'fill-opacity', 'fill-rule', 'transform', 'opacity', 'clip-path', 'stroke', ...STROKE);
      const path = pathOf(attributes.get('d') ?? '', matrix), fill = attributes.get('fill');
      if (!fill && !attributes.has('stroke')) throw new Unknown();
      if (!path.length) return { lines: [], reach };
      const both = fill !== undefined && attributes.has('stroke'), own = both ? 1 : opacity;
      const stroke = this.stroke(tag, matrix, own);
      const alpha = Number(attributes.get('fill-opacity') ?? 1) * own;
      edges = grow(edgesOf(path), stroke.half);
      reach = stroke.reach;
      lines = [`<path d="${write(path)}"${fill ? ` fill="${fill.startsWith('url(') ? this.gradient(fill, matrix) : fill}"` : ''}${stroke.text}`
        + `${!fill || alpha === 1 ? '' : ` fill-opacity="${num(alpha)}"`}${attributes.get('fill-rule') === 'evenodd' ? ' fill-rule="evenodd"' : ''}/>`];
      if (both) lines = this.fade(lines, opacity);
    } else if (tag.name === 'g') {
      only(tag, 'transform', 'opacity', 'clip-path');
      const shown = tag.children.filter(draws), alone = shown.length === 1;
      const parts = shown.map(c => this.draw(c, matrix, alone ? opacity : 1)).filter(p => p.edges);
      if (!parts.length) return { lines: [], reach };
      reach = parts.reduce((most, p) => Math.max(most, p.reach), 0);
      edges = parts.map(p => p.edges!).reduce(join);
      lines = parts.flatMap(p => p.lines);
      if (!alone) lines = this.fade(lines, opacity);
    } else throw new Unknown();
    const reference = attributes.get('clip-path');
    if (reference === undefined) return { lines, edges, reach };
    const { path, edges: area, rule } = this.clip(reference, matrix);
    if (isBox(path, area)) {
      if (inside(grow(edges, reach), area, NOISE)) return { lines, edges, reach };
      // The image cuts at its own sides.
      if (inside(this.view, area, NOISE)) {
        this.cut ||= !inside(edges, this.view, SEEN);
        return { lines, edges: this.view, reach: 0 };
      }
    }
    if (holds(path, grow(edges, reach))) return { lines, edges, reach };
    const url = this.define('c', id => `<clipPath id="${id}"><path d="${write(path)}"${rule}/></clipPath>`);
    return { reach: 0, lines: [`<g clip-path="${url}">`, ...lines, '</g>'], edges: [Math.max(edges[0], area[0]), Math.max(edges[1], area[1]), Math.min(edges[2], area[2]), Math.min(edges[3], area[3])] };
  }
}

/** `box` is the size of the node, when the image is its box. */
export function cleanSvg(text: string, box?: { width: number; height: number }): CleanSvg {
  const uses = USES.filter(([pattern]) => pattern.test(text)).map(([, word]) => word);
  try {
    const cleaner = new Cleaner(parse(text), box), svg = cleaner.run();
    return { svg, uses: cleaner.faded ? [...uses, 'group opacity'] : uses, cut: cleaner.cut };
  } catch (error) {
    if (!(error instanceof Unknown)) throw error;
    return { svg: text, uses, cut: false };
  }
}
