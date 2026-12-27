import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { compare, formatComparison } from '../compare.ts';
import { readNodesAndNames, readStyleNodes, readVariables } from '../engine.ts';
import { props, type Context } from '../props.ts';
import { target } from '../target.ts';

export const compareCommand: Command<string> = {
  usage: ['compare <file.fig> <base> <other>... [--json]   what changes from the base in each other screen or part'],
  async run(args) {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { json: { type: 'boolean' } } });
    const { file, asked } = await target(positionals, { nodes: 'all', labels: true });
    if (!file || asked.length < 2) throw new UsageError('compare needs a file, a base and one or more others');
    // One read of the file for every node.
    const { documents, styles, components } = await readNodesAndNames(file, asked.map(a => a.node));
    const context: Context = { styles, components, variables: {} };
    // As in `props`: more reads only when something is not there, the values of the styles and the names of variables.
    const read = () => documents.map(document => props(document, context, true));
    const missing = [...new Set(read().flatMap(a => a.missingStyles))];
    if (missing.length) context.styleNodes = await readStyleNodes(file, missing);
    if (read().some(a => a.ids.length)) Object.assign(context, await readVariables(file));
    const [base, ...others] = documents.map((document, i) => {
      const { label } = asked[i]!;
      return { document, ...(label === undefined ? {} : { label }) };
    });
    const answer = compare(base!, others, context);
    return values.json ? JSON.stringify(answer) : formatComparison(answer);
  },
};
