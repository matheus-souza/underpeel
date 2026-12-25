import { parseArgs } from 'node:util';
import { audit, formatAudit, formatValues, survey } from '../audit.ts';
import { UsageError, type Command } from '../command.ts';
import { findConfig } from '../config.ts';
import { readGapVariables, readNode } from '../engine.ts';
import { measure } from '../measure.ts';

export const auditCommand: Command = {
  usage: ['audit <file.fig> <node> [--config FILE] [--all] [--json]   spacings off the scale in underpeel.json, or the values used'],
  async run(args) {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true, options: { all: { type: 'boolean' }, config: { type: 'string' }, json: { type: 'boolean' } },
    });
    const [file, node, extra] = positionals;
    if (!file || !node || extra) throw new UsageError('audit needs a file and a node');
    if (values.config === '') throw new UsageError('--config needs a file');
    // The config comes first: reading the .fig is the slow step.
    const scale = (await findConfig(values.config))?.config.scale;
    const root = await readNode(file, node);
    if (scale) {
      const result = audit(measure(root), scale);
      return values.json ? JSON.stringify(result) : formatAudit(root, result);
    }
    const found = survey(measure(root));
    // After the node, never together: each read holds the whole file in memory.
    const variables = await readGapVariables(file);
    return values.json ? JSON.stringify({ ...found, variables }) : formatValues(root, found, variables, values.all);
  },
};
