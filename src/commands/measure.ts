import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { findConfig } from '../config.ts';
import { readNode } from '../engine.ts';
import { formatText, isShown } from '../format.ts';
import { bytes, isOver, MAX_BYTES } from '../limit.ts';
import { formatMap, split, type Part } from '../map.ts';
import { measure, withApply, type Chains } from '../measure.ts';
import type { DesignNode } from '../node.ts';
import { applyProfile, sharedNames, type Profile } from '../profile.ts';
import { oneLine, pathArgument } from '../text.ts';
import { target } from '../target.ts';

async function loadProfile(platform: string, explicit?: string): Promise<Profile> {
  const loaded = await findConfig(explicit);
  if (!loaded) throw new Error('no underpeel.json in this folder or above, so no "profiles": leave out platform');
  const { path, config: { profiles } } = loaded;
  if (!profiles || !Object.keys(profiles).length) {
    throw new Error(`${path}: no "profiles". Add one only with the real insets of the components, else leave out platform. `
      + 'Example: "profiles": {"android": {"Button": {"top": 4}}}');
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
    'measure ... --own | --part [--own]   one line of the map that a response too large gives: the node, or a child',
  ],
  async run(args) {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true,
      options: {
        all: { type: 'boolean' }, json: { type: 'boolean' }, platform: { type: 'string' }, config: { type: 'string' },
        own: { type: 'boolean' }, part: { type: 'boolean' },
      },
    });
    const { file, asked, rest, link } = await target(positionals, { config: values.config || undefined });
    const node = asked[0]?.node;
    if (!file || !node || rest.length) throw new UsageError('measure needs a file and a node');
    if (values.platform === '') throw new UsageError('--platform needs a name');
    if (values.config === '') throw new UsageError('--config needs a file');
    if (values.config !== undefined && values.platform === undefined) throw new UsageError('--config needs --platform');
    // The profile comes first: reading the .fig is the slow step.
    const profile = values.platform === undefined ? undefined : await loadProfile(values.platform, values.config);
    const root = await readNode(file, node);
    const chains: Chains = new Map();
    const measured = measure(root, profile && chains, values.part);
    const spacings = values.own ? measured.filter(s => s.container.id === root.id) : measured;
    const result = profile && { ...applyProfile(spacings, chains, profile), sameName: sharedNames(root, profile) };
    const lines = result?.spacings ?? spacings;
    const render = (at: DesignNode, list: typeof lines): string => {
      if (!values.json) return formatText(at, list, values.all, result);
      const all = result ? list : list.map(withApply);
      const listed = values.all ? all : all.filter(isShown);
      return JSON.stringify(result ? { ...result, spacings: listed } : listed);
    };
    const full = render(root, lines);
    if (values.own || !isOver(full)) return full;
    const parts = split(root, lines);
    // Nothing below the node to ask for: the response comes in parts.
    if (parts.every(p => p.own)) return full;
    const rows = parts.map(({ node: at, own, spacings: list }): Part => ({
      id: at.id,
      name: at.name,
      args: own ? [...(values.part ? ['--part'] : []), '--own'] : ['--part'],
      spacings: list.length,
      bytes: bytes(`${render(at, list)}\n`),
    }));
    const reason = `the detail is ${bytes(full)} bytes, over ${MAX_BYTES}`;
    if (values.json) {
      const { spacings: _, ...names } = result ?? { spacings: [] };
      return { full, map: JSON.stringify({ incomplete: { reason }, ...(link !== undefined && { file: link }), node: { id: root.id, name: root.name }, parts: rows, ...names }) };
    }
    return { full, map: formatMap(formatText(root, lines, values.all, result), formatText(root, [], false, result), reason, rows, link === undefined ? undefined : `measure ${pathArgument(link)} <id> <flags>`) };
  },
};
