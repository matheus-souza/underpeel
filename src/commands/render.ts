import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { readFileSync, writeFileSync } from 'node:fs';
import { readNode, renderNode, type RenderedImage } from '../engine.ts';
import { formatIcons, icons, needsBox } from '../icons.ts';
import { formatOriginals, originals } from '../originals.ts';
import { oneLine } from '../text.ts';
import { cleanSvg } from '../svg.ts';
import { target } from '../target.ts';

const MAX_SCALE = 8;

export function parseScale(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const scale = Number(value);
  if (!(scale > 0 && scale <= MAX_SCALE)) throw new UsageError(`--scale takes a number above 0, up to ${MAX_SCALE}`);
  return scale;
}

export function formatRendered({ path, width, height, warnings }: RenderedImage): string {
  return [`${path} ${width}x${height}`, ...warnings.map(w => `warning: ${oneLine(w)}`)].join('\n');
}

export const renderCommand: Command<string> = {
  plain: true,
  long: args => args.includes('--originals') || args.includes('--icons'),
  usage: [
    'render <file.fig> <node> <out.png|jpg|webp|svg> [--scale N]   image of a node',
    'render <file.fig> <node> [folder] --originals [--from N]   the image files that a node uses, as they came to the design',
    'render <file.fig> <node> [folder] --icons [--from N]   the icons and drawings of a node, each as a .svg with its box',
  ],
  async run(args) {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { scale: { type: 'string' }, originals: { type: 'boolean' }, icons: { type: 'boolean' } } });
    const { file, asked, link, rest: [out, extra] } = await target(positionals);
    const node = asked[0]?.node;
    if (values.icons) {
      if (!file || !node || extra !== undefined) throw new UsageError('render --icons needs a file and a node, and takes a folder');
      if (values.scale !== undefined || values.originals) throw new UsageError('--icons takes no --scale and no --originals');
      return formatIcons(await icons(file, node, out), link ?? file, out);
    }
    if (values.originals) {
      if (!file || !node || extra !== undefined) throw new UsageError('render --originals needs a file and a node, and takes a folder');
      if (values.scale !== undefined) throw new UsageError('--originals takes no --scale');
      const { root, images } = await originals(file, node, out);
      return formatOriginals(root, images);
    }
    if (!file || !node || !out || extra !== undefined) throw new UsageError('render needs a file, a node and an output path');
    if (!/\.(png|jpg|webp|svg)$/i.test(out)) throw new UsageError('the output must end in .png, .jpg, .webp or .svg');
    const scale = parseScale(values.scale);
    if (scale !== undefined && /\.svg$/i.test(out)) throw new UsageError('--scale does not apply to .svg');
    if (!/\.svg$/i.test(out)) return formatRendered(await renderNode(file, node, out, scale));
    // An icon keeps its box: the empty part of it is a part of the icon.
    const root = await readNode(file, node), box = needsBox(root) ? root.absoluteBoundingBox! : undefined;
    const image = await renderNode(file, node, out, undefined, box !== undefined);
    const { svg, uses } = cleanSvg(readFileSync(image.path, 'utf8'), box);
    writeFileSync(image.path, svg);
    return `${formatRendered(image)}${uses.length ? `\nuses: ${uses.join(', ')}` : ''}`;
  },
};
