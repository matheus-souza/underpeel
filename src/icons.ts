/** The icons and drawings of a node, each one once, as .svg files that code can convert to the format of its platform. */
import { join } from 'node:path';
import { assertLocal, exportSvgs, readNodeAndNames, readStyleNodes, readVariables } from './engine.ts';
import { drawingIn, isArtwork, isHidden } from './measure.ts';
import type { DesignNode } from './node.ts';
import { makeFolder, save } from './originals.ts';
import { props, type Context, type NodeProps } from './props.ts';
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
  error?: string;
}
export interface Icons { root: DesignNode; icons: Icon[] }

const num = (n: number): number => Math.round(n * 10) / 10 + 0;
const MAX_NAME = 40;
/** How many paints a line has: a logo can have many. */
const MAX_PAINTS = 3;

/** The artwork of a node, in the order of the design. What is inside a drawing is a part of it. */
export function artwork(node: DesignNode): DesignNode[] {
  if (isHidden(node)) return [];
  return isArtwork(node) ? [node] : (node.children ?? []).flatMap(artwork);
}

const paintsEffect = (n: DesignNode): boolean => !isHidden(n) && ((n.effects ?? []).some(e => e.visible !== false) || (n.children ?? []).some(paintsEffect));

/** True when the image of a node has to be its box. A bare shape can have its stroke out of its box, and so can a shadow. */
export const needsBox = (n: DesignNode): boolean => !!n.children?.length && isArtwork(n) && !paintsEffect(n);

/** A name that Android also takes: small letters, digits and `_`, with a letter first. */
function resource(name: string): string {
  const words = name.normalize('NFD').toLowerCase().replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_');
  return `ic_${words.replace(/^_*((ic|icon)_)?/, '').slice(0, MAX_NAME).replace(/_+$/, '') || 'icon'}`;
}

const painted = (l: NodeProps): string[] => [...l.attributes.filter(a => /^(fill|stroke) (?!style )/.test(a)), ...l.children.flatMap(painted)];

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
  return found.map(p => [...new Set(p.nodes.flatMap(painted))]);
}

/** The same component, or the same layer of it, with the same size and the same paints. */
function keyOf(n: DesignNode, paints: string[], size: string, drawing?: string): string {
  const inner = (l: DesignNode): unknown[] => [l.componentKey ?? null, l.type, l.visible !== false, (l.children ?? []).map(inner)];
  return JSON.stringify([n.componentKey ?? n.id.split(';').at(-1), inner(n), paints, size, drawing ?? null]);
}

/** The icons of a node. With `folder`, it writes them there. */
export async function icons(file: string, asked: string, folder?: string): Promise<Icons> {
  assertLocal(folder);
  const { document: root, styles, components } = await readNodeAndNames(file, asked);
  const nodes = artwork(root);
  const paints = await paintsOf(file, asked, nodes, { styles, components, variables: {} });
  const found = new Map<string, { icon: Icon; node: DesignNode }>(), names = new Set<string>();
  nodes.forEach((n, i) => {
    const box = n.absoluteBoundingBox!, inner = drawingIn(n);
    const size = `${num(box.width)}x${num(box.height)}`, drawing = inner && `${num(inner.width)}x${num(inner.height)}`;
    const key = keyOf(n, paints[i]!, size, drawing), known = found.get(key);
    if (known) {
      known.icon.ids.push(n.id);
      return;
    }
    const name = oneLine(n.component ?? n.name), base = resource(name);
    let own = base;
    for (let count = 2; names.has(own); count++) own = `${base}_${count}`;
    names.add(own);
    found.set(key, { node: n, icon: { file: `${own}.svg`, name, ids: [n.id], size, ...(drawing && { drawing }), paints: paints[i]! } });
  });
  const all = [...found.values()];
  if (folder !== undefined && all.length) {
    makeFolder(folder);
    const images = await exportSvgs(file, all.map(a => ({ id: a.node.id, layout: needsBox(a.node) })));
    images.forEach((image, i) => {
      const { icon, node } = all[i]!;
      if (image instanceof Error) {
        icon.error = oneLine(image.message);
        return;
      }
      const { svg, uses, cut } = cleanSvg(image);
      save(join(folder, icon.file), Buffer.from(svg));
      // A frame that clips cuts it in the design too.
      const [width, height] = ['width', 'height'].map(k => Number(new RegExp(` ${k}="([\\d.]+)"`).exec(svg)?.[1]));
      const { width: w, height: h } = node.absoluteBoundingBox!;
      // The engine rounds the size of an image up.
      if (width! - w > 1 || height! - h > 1) icon.image = `${width}x${height}`;
      Object.assign(icon, { uses, cut: cut && !node.clipsContent });
    });
  }
  return { root, icons: all.map(a => a.icon) };
}

export function formatIcons({ root, icons: all }: Icons, file: string, folder?: string): string {
  const lines = all.map(({ file: own, name, ids, size, drawing, image, paints, uses = [], cut, error }) => [
    `${own} ${size}`, ...(drawing ? [`drawing ${drawing}`] : []), ...(image ? [`file ${image}`] : []),
    ...paints.slice(0, MAX_PAINTS), ...(paints.length > MAX_PAINTS ? [`+${paints.length - MAX_PAINTS} paints`] : []),
    ...(uses.length ? [`uses ${uses.join(', ')}`] : []), ...(cut ? ['cut: it draws outside its box'] : []), ...(error ? [`not written: ${error}`] : []),
  ].join(', ') + `: ${quote(name)} [${ids[0]}]${ids.length > 1 ? ` +${ids.length - 1}` : ''}`);
  return [
    `${oneLine(root.name)} [${root.id}]: ${all.length === 1 ? '1 icon or drawing' : `${all.length} icons and drawings`}`
      + (!all.length ? '' : folder !== undefined ? ` in ${folder}` : `, write them: underpeel render ${pathArgument(file)} ${idArgument(root.id)} <folder> --icons`),
    ...lines,
  ].join('\n');
}
