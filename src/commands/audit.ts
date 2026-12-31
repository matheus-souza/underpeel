import { parseArgs } from 'node:util';
import { audit, formatAudit, formatValues, survey } from '../audit.ts';
import { UsageError, type Command } from '../command.ts';
import { findConfig } from '../config.ts';
import { readGapVariables, readNode } from '../engine.ts';
import { measure } from '../measure.ts';
import { oneLine } from '../text.ts';
import { target } from '../target.ts';

export const auditCommand: Command<string> = {
  usage: ['audit <file.fig> <node> [--config FILE] [--all] [--json]   spacings off the scale in underpeel.json, or the values used'],
  async run(args) {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true, options: { all: { type: 'boolean' }, config: { type: 'string' }, json: { type: 'boolean' } },
    });
    const { file, asked, rest } = await target(positionals, { config: values.config || undefined });
    const node = asked[0]?.node;
    if (!file || !node || rest.length) throw new UsageError('audit needs a file and a node');
    if (values.config === '') throw new UsageError('--config needs a file');
    // The config comes first: reading the .fig is the slow step.
    const scale = (await findConfig(values.config))?.config.scale;
    const root = await readNode(file, node, !scale);
    if (scale) {
      const result = audit(measure(root), scale);
      return values.json ? JSON.stringify(result) : formatAudit(root, result);
    }
    const found = survey(measure(root));
    // After the node, never together: each read holds the whole file in memory.
    // They only add to the list: when the read fails, the list still goes out.
    const variables = await readGapVariables(file).catch((e: Error) => oneLine(e.message.split('\n')[0]!));
    if (!values.json) return formatValues(root, found, variables, values.all);
    const read = typeof variables === 'string' ? { variables: null, variablesError: variables } : { variables };
    return JSON.stringify({ ...found, ...read });
  },
};
