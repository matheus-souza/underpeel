import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { readNode } from '../engine.ts';
import { formatText } from '../format.ts';
import { isComposed, measure } from '../measure.ts';

export const measureCommand: Command = {
  usage: ['measure <file.fig> <node> [--all] [--json]   visual spacing and what it is made of'],
  async run(args) {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true, options: { all: { type: 'boolean' }, json: { type: 'boolean' } },
    });
    const [file, node, extra] = positionals;
    if (!file || !node || extra) throw new UsageError('measure needs a file and a node');
    const root = await readNode(file, node);
    const spacings = measure(root);
    if (values.json) return JSON.stringify(values.all ? spacings : spacings.filter(isComposed));
    return formatText(root, spacings, values.all);
  },
};
