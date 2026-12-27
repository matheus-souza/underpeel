import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { renderNode, type RenderedImage } from '../engine.ts';
import { oneLine } from '../text.ts';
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
  usage: ['render <file.fig> <node> <out.png|jpg|webp|svg> [--scale N]   image of a node'],
  async run(args) {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { scale: { type: 'string' } } });
    const { file, asked, rest: [out, extra] } = await target(positionals);
    const node = asked[0]?.node;
    if (!file || !node || !out || extra !== undefined) throw new UsageError('render needs a file, a node and an output path');
    if (!/\.(png|jpg|webp|svg)$/i.test(out)) throw new UsageError('the output must end in .png, .jpg, .webp or .svg');
    const scale = parseScale(values.scale);
    if (scale !== undefined && /\.svg$/i.test(out)) throw new UsageError('--scale does not apply to .svg');
    return formatRendered(await renderNode(file, node, out, scale));
  },
};
