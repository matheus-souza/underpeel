import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { readNodes } from '../engine.ts';
import { formatScreens, screens } from '../screens.ts';

const ID = /^I?\d+[:-]\d+(;\d+[:-]\d+)*$/;
const LINK = /^https?:\/\/\S*[?&]node-id=/;
const isNode = (text: string): boolean => ID.test(text) || LINK.test(text);

/**
 * A node with an optional label, as `Success with photo=1:23`. A link has `=` too: the label ends before a whole
 * link, or before an id after the last `=`.
 */
export function labelled(argument: string): { node: string; label?: string } {
  if (isNode(argument)) return { node: argument };
  for (let at = argument.indexOf('='); at >= 0; at = argument.indexOf('=', at + 1)) {
    const node = argument.slice(at + 1);
    if (LINK.test(node) || (at === argument.lastIndexOf('=') && ID.test(node))) {
      const label = argument.slice(0, at).trim();
      return { node, ...(label ? { label } : {}) };
    }
  }
  throw new UsageError(`a node is an id or a Figma link, with an optional label as "Name=1:23": ${argument}`);
}

export const screensCommand: Command<string> = {
  usage: ['screens <file.fig> <node>... [--json]   the screens of sections, or of a list; a node can be "Name=<node>"'],
  async run(args) {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { json: { type: 'boolean' } } });
    const [file, ...given] = positionals;
    if (!file || !given.length) throw new UsageError('screens needs a file and a node');
    const asked = given.map(labelled);
    // One read of the file for every node.
    const documents = await readNodes(file, asked.map(a => a.node));
    const answer = screens(documents.map((document, i) => {
      const { label } = asked[i]!;
      return { document, ...(label === undefined ? {} : { label }) };
    }));
    return values.json ? JSON.stringify(answer) : formatScreens(answer, file);
  },
};
