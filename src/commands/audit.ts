import { parseArgs } from 'node:util';
import { audit, formatAudit } from '../audit.ts';
import { UsageError, type Command } from '../command.ts';
import { loadConfig } from '../config.ts';
import { readNode } from '../engine.ts';
import { measure } from '../measure.ts';

export const auditCommand: Command = {
  usage: ['audit <file.fig> <node> [--config FILE] [--json]   spacings off the scale in underpeel.json'],
  async run(args) {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true, options: { config: { type: 'string' }, json: { type: 'boolean' } },
    });
    const [file, node, extra] = positionals;
    if (!file || !node || extra) throw new UsageError('audit needs a file and a node');
    if (values.config === '') throw new UsageError('--config needs a file');
    // The config comes first: reading the .fig is the slow step.
    const { path, config } = await loadConfig(values.config);
    if (!config.scale) throw new Error(`${path}: no "scale". Add one like "scale": [0, 4, 8, 16, 24, 32]`);
    const root = await readNode(file, node);
    const result = audit(measure(root), config.scale);
    return values.json ? JSON.stringify(result) : formatAudit(root, result);
  },
};
