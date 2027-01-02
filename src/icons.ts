/** The icons and drawings of a node, each one once, as .svg files that code can convert to the format of its platform. */
import { join } from 'node:path';
import { assertLocal, exportSvgs, gather, readNodeAndNames, readStyleNodes, readVariables } from './engine.ts';
import { drawingIn, isArtwork, isHidden } from './measure.ts';
import type { DesignNode } from './node.ts';
import { makeFolder, save } from './originals.ts';
import { degreesOf, props, type Context, type NodeProps } from './props.ts';
import { cleanSvg } from './svg.ts';
import { idArgument, oneLine, pathArgument, quote } from './text.ts';

export interface Icon {
  /** The name of the file. */
  file: string;
  name: string;
  /** Every place of it in the node. */
  ids: string[];
  size: string;
  /** What it paints, when its box is larger. */
  drawing?: string;
  paints: string[];
  /** The size of the file, when what it draws is larger than its box. */
  image?: string;
  uses?: string[];
  cut?: boolean;
  /** The engine does not draw it as Figma does. */
  inexact?: boolean;
  error?: string;
}
export interface Icons { root: DesignNode; icons: Icon[]; warnings: string[] }

const num = (n: number): number => Math.round(n * 10) / 10 + 0;
const MAX_NAME = 40;
/** How many paints a line has: a logo can have many. */
const MAX_PAINTS = 3;

/** The artwork of a node, in the order of the design. What is inside a drawing is a part of it. */
export function artwork(node: DesignNode, above = 0): { node: DesignNode; turn: number }[] {
  if (isHidden(node)) return [];
  const turn = above + degreesOf(node.rotation);
  return isArtwork(node) ? [{ node, turn }] : (node.children ?? []).flatMap(c => artwork(c, turn));
}

const paintsEffect = (n: DesignNode): boolean => !isHidden(n) && ((n.effects ?? []).some(e => e.visible !== false) || (n.children ?? []).some(paintsEffect));

/** A line has no height, and its stroke is all out of its box. */
const isFlat = ({ absoluteBoundingBox: box }: DesignNode): boolean => !!box && (!num(box.width) || !num(box.height));

/** True when the image of a node has to be its box. A bare shape can have its stroke out of its box, and so can a shadow. */
export const needsBox = (n: DesignNode): boolean => !!n.children?.length && isArtwork(n) && !isFlat(n) && !paintsEffect(n);

/** A name that Android also takes: small letters, digits and `_`, with a letter first. */
function resource(name: string): string {
  const words = name.normalize('NFD').toLowerCase().replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_');
  return `ic_${words.replace(/^_*((ic|icon)_)?/, '').slice(0, MAX_NAME).replace(/_+$/, '') || 'icon'}`;
}

const painted = (l: NodeProps): string[] => [...l.attributes.filter(a => /^(fill|stroke) (?!style )/.test(a)).map(a => a.replace(/, (fill|stroke) style ".*$/, '')), ...l.children.flatMap(painted)];

async function paintsOf(file: string, node: string, nodes: DesignNode[], context: Context): Promise<string[][]> {
  const read = () => nodes.map(n => props(n, context, true, 0, true));
  let found = read();
  const missing = [...new Set(found.flatMap(p => p.missingStyles))];
  if (missing.length) {
    context.styleNodes = await readStyleNodes(file, missing);
    found = read();
  }
  if (found.some(p => p.ids.length)) {
    Object.assign(context, await readVariables(file, missing.length ? undefined : node));
    found = read();
  }
  return found.map(p => p.nodes.flatMap(painted));
}

/** The layer of the component that a layer of an instance comes from. */
const source = (n: DesignNode): string => n.id.split(';').at(-1)!;

/**
 * Equal for two places of one icon: the same layers of the same component, with the same size, turn and paints. An instance
 * keeps its id when it changes to another component, and the variants of a set have one key: the layers inside tell them apart.
 */
function keyOf(n: DesignNode, turn: number, paints: string[], size: string, drawing?: string): string {
  const inner = (l: DesignNode): unknown[] => [l.type, !isHidden(l), l.opacity ?? 1, degreesOf(l.rotation), (l.children ?? []).map(c => [source(c), inner(c)])];
  return JSON.stringify([n.componentKey ?? null, n.children?.length ? null : source(n), inner(n), turn, paints, size, drawing ?? null]);
}

/** The icons of a node. With `folder`, it writes them there. */
export async function icons(file: string, asked: string, folder?: string): Promise<Icons> {
  assertLocal(folder);
  const { document: root, styles, components } = await readNodeAndNames(file, asked);
  const places = artwork(root), nodes = places.map(p => p.node);
  const paints = await paintsOf(file, asked, nodes, { styles, components, variables: {} });
  const found = new Map<string, { icon: Icon; node: DesignNode }>(), names = new Set<string>();
  nodes.forEach((n, i) => {
    const box = n.absoluteBoundingBox!, inner = drawingIn(n);
    const size = `${num(box.width)}x${num(box.height)}`, drawing = inner && `${num(inner.width)}x${num(inner.height)}`;
    const key = keyOf(n, places[i]!.turn, paints[i]!, size, drawing), known = found.get(key);
    if (known) {
      known.icon.ids.push(n.id);
      return;
    }
    const name = oneLine(n.component ?? n.name), base = resource(name);
    let own = base;
    for (let count = 2; names.has(own); count++) own = `${base}_${count}`;
    names.add(own);
    found.set(key, { node: n, icon: { file: `${own}.svg`, name, ids: [n.id], size, ...(drawing && { drawing }), paints: [...new Set(paints[i])] } });
  });
  const all = [...found.values()], warnings: string[] = [];
  if (folder !== undefined && all.length) {
    makeFolder(folder);
    const images = await exportSvgs(file, all.map(a => ({ id: a.node.id, layout: needsBox(a.node) })));
    images.forEach((image, i) => {
      const { icon, node } = all[i]!;
      if (image instanceof Error) {
        icon.error = oneLine(image.message);
        return;
      }
      const box = needsBox(node) ? node.absoluteBoundingBox! : undefined, { svg, uses, cut } = cleanSvg(image.text, box);
      // `cut` and the size of the file say where the drawing passes its box.
      const own = image.warnings.filter(w => !w.startsWith('the drawn area differs'));
      warnings.push(...own);
      save(join(folder, icon.file), Buffer.from(svg));
      const wide = ['width', 'height'].map(k => num(Number(new RegExp(` ${k}="([\\d.]+)"`).exec(svg)?.[1]))).join('x');
      if (wide !== icon.size) icon.image = wide;
      // A frame that clips cuts it in the design too.
      Object.assign(icon, { uses, cut: cut && !node.clipsContent, inexact: own.length > 0 });
    });
  }
  return { root, icons: all.map(a => a.icon), warnings: gather(warnings) };
}

export function formatIcons({ root, icons: all, warnings }: Icons, file: string, folder?: string): string {
  const lines = all.map(({ file: own, name, ids, size, drawing, image, paints, uses = [], cut, inexact, error }) => [
    `${own} ${size}`, ...(drawing ? [`drawing ${drawing}`] : []), ...(image ? [`file ${image}`] : []),
    ...paints.slice(0, MAX_PAINTS), ...(paints.length > MAX_PAINTS ? [`+${paints.length - MAX_PAINTS} paints`] : []),
    ...(uses.length ? [`uses ${uses.join(', ')}`] : []), ...(cut ? ['cut: it draws outside its box'] : []), ...(inexact ? ['not exact: see the warning'] : []),
    ...(error ? [`not written: ${error}`] : []),
  ].join(', ') + `: ${quote(name)} [${ids[0]}]${ids.length > 1 ? ` +${ids.length - 1}` : ''}`);
  return [
    `${oneLine(root.name)} [${root.id}]: ${all.length === 1 ? '1 icon or drawing' : `${all.length} icons and drawings`}`
      + (!all.length ? '' : folder !== undefined ? ` in ${folder}` : `, write them: underpeel render ${pathArgument(file)} ${idArgument(root.id)} <folder> --icons`),
    ...lines, ...warnings.map(w => `warning: ${oneLine(w)}`),
  ].join('\n');
}
