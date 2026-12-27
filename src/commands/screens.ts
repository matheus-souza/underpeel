import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { readNodes } from '../engine.ts';
import { savedOn } from '../saved.ts';
import { formatScreens, screens } from '../screens.ts';
import { target } from '../target.ts';

export const screensCommand: Command<string> = {
  usage: ['screens <file.fig> <node>... [--json]   the screens of sections, or of a list; a node can be "Name=<node>"'],
  async run(args) {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { json: { type: 'boolean' } } });
    const { file, asked, link } = await target(positionals, { nodes: 'all', labels: true });
    if (!file || !asked.length) throw new UsageError('screens needs a file and a node');
    // One read of the file for every node.
    const documents = await readNodes(file, asked.map(a => a.node));
    const answer = screens(documents.map((document, i) => {
      const { label } = asked[i]!;
      return { document, ...(label === undefined ? {} : { label }) };
    }));
    // After the engine, which says what is wrong with a file that it cannot read.
    const copy = await savedOn(file);
    return values.json ? JSON.stringify({ ...(copy && { copy }), ...answer }) : formatScreens(answer, file, copy, link);
  },
};
