import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { loadConfig } from '../config.ts';
import { readNode } from '../engine.ts';
import { formatText, isShown } from '../format.ts';
import { measure, withApply, type Chains } from '../measure.ts';
import { applyProfile, sharedNames, type Profile } from '../profile.ts';
import { oneLine } from '../text.ts';

async function loadProfile(platform: string, explicit?: string): Promise<Profile> {
  const { path, config } = await loadConfig(explicit);
  const { profiles } = config;
  if (!profiles || !Object.keys(profiles).length) {
    throw new Error(`${path}: no "profiles". Add one like "profiles": {"android": {"Button": {"top": 4}}}`);
  }
  if (!Object.hasOwn(profiles, platform)) {
    const available = Object.keys(profiles).map(oneLine).join(', ');
    throw new Error(`${path}: no profile for platform "${platform}". Available: ${available}`);
  }
  return profiles[platform]!;
}

export const measureCommand: Command = {
  usage: [
    'measure <file.fig> <node> [--all] [--json]   visual spacing and what it is made of',
    'measure <file.fig> <node> --platform NAME [--config FILE] [--all] [--json]   what to apply in code',
  ],
  async run(args) {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true,
      options: { all: { type: 'boolean' }, json: { type: 'boolean' }, platform: { type: 'string' }, config: { type: 'string' } },
    });
    const [file, node, extra] = positionals;
    if (!file || !node || extra) throw new UsageError('measure needs a file and a node');
    if (values.platform === '') throw new UsageError('--platform needs a name');
    if (values.config === '') throw new UsageError('--config needs a file');
    if (values.config !== undefined && values.platform === undefined) throw new UsageError('--config needs --platform');
    // The profile comes first: reading the .fig is the slow step.
    const profile = values.platform === undefined ? undefined : await loadProfile(values.platform, values.config);
    const root = await readNode(file, node);
    const chains: Chains = new Map();
    const spacings = measure(root, profile && chains);
    const result = profile && { ...applyProfile(spacings, chains, profile), sameName: sharedNames(root, profile) };
    if (values.json) {
      const all = result?.spacings ?? spacings.map(withApply);
      const listed = values.all ? all : all.filter(isShown);
      return JSON.stringify(result ? { ...result, spacings: listed } : listed);
    }
    return formatText(root, result?.spacings ?? spacings, values.all, result);
  },
};
