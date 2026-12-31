/** The original image files that a node uses, apart from the crop and the scale that the design gives them. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertLocal, readNode } from './engine.ts';
import { systemError } from './failure.ts';
import { eachImage, kindOf } from './fig/images.ts';
import { isHidden } from './measure.ts';
import type { DesignNode, Paint } from './node.ts';
import { oneLine, quote } from './text.ts';

export interface Original {
  ref: string;
  type?: string;
  width?: number;
  height?: number;
  bytes?: number;
  /** Where it was written. */
  path?: string;
  /** The layers that use it. */
  layers: { id: string; name: string }[];
}

const NAME = 12;
/** How many layers a line names. */
const MAX_NAMED = 3;

/** The layers of each image, in the order of the design. */
export function used(root: DesignNode): Map<string, Original['layers']> {
  const found = new Map<string, Original['layers']>();
  const look = (node: DesignNode): void => {
    if (node !== root && isHidden(node)) return;
    const refs = [...node.fills ?? [], ...node.strokes ?? []].flatMap(({ type, visible, imageRef }: Paint) =>
      type === 'IMAGE' && visible !== false && imageRef ? [imageRef] : []);
    for (const ref of new Set(refs)) found.set(ref, [...found.get(ref) ?? [], { id: node.id, name: node.name }]);
    node.children?.forEach(look);
  };
  look(root);
  return found;
}

/** Writes a new file, or keeps the one that is there when it is the same image. It never writes over another one. */
function save(path: string, data: Buffer): void {
  let there = false;
  try {
    writeFileSync(path, data, { flag: 'wx' });
  } catch (error) {
    const { code = '' } = error as NodeJS.ErrnoException;
    if (code !== 'EEXIST') throw systemError(code, path) ?? error;
    there = true;
  }
  if (there && !readFileSync(path).equals(data)) throw new Error(`${path} is there, and it is another file.\nUse another folder.`);
}

/** The images that a node uses. With `folder`, it writes them there. */
export async function originals(file: string, node: string, folder?: string): Promise<{ root: DesignNode; images: Original[] }> {
  assertLocal(folder);
  const root = await readNode(file, node);
  const layers = used(root);
  const found = new Map<string, Original>();
  if (folder !== undefined && layers.size) {
    try {
      mkdirSync(folder, { recursive: true });
    } catch (error) {
      throw systemError((error as NodeJS.ErrnoException).code ?? '', folder) ?? error;
    }
  }
  if (layers.size) {
    eachImage(file, new Set(layers.keys()), (ref, data) => {
      const kind = kindOf(data);
      const path = folder === undefined ? undefined : join(folder, `${ref.slice(0, NAME)}.${kind?.type ?? 'bin'}`);
      if (path !== undefined) save(path, data);
      found.set(ref, { ref, ...kind, bytes: data.length, ...(path !== undefined && { path }), layers: layers.get(ref)! });
    });
  }
  return { root, images: [...layers].map(([ref, own]) => found.get(ref) ?? { ref, layers: own }) };
}

export function formatOriginals(root: DesignNode, images: Original[]): string {
  const lines = images.map(({ ref, type, width, height, bytes, path, layers }) => {
    const what = bytes === undefined ? 'not in the file' : `${width === undefined ? 'unknown format' : `${width}x${height} ${type}`} ${bytes} bytes`;
    // Copies of a layer have its name: the first one stands for them.
    const named = [...new Map(layers.toReversed().map(l => [l.name, l])).values()].toReversed().slice(0, MAX_NAMED);
    const names = named.map(l => `${quote(oneLine(l.name))} [${l.id}]`).join(', ');
    return `${path ?? oneLine(ref).slice(0, NAME)} ${what}: ${names}${layers.length > named.length ? ` +${layers.length - named.length}` : ''}`;
  });
  return [
    `${oneLine(root.name)} [${root.id}]: ${images.length} original image${images.length === 1 ? '' : 's'}`
      + (images.length ? '' : '. A drawing or an icon has none: write it with render to a .svg'),
    ...lines,
  ].join('\n');
}
