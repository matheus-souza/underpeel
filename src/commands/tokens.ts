import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { readNodeAndNames, readTokens } from '../engine.ts';
import { pathArgument } from '../text.ts';
import { target } from '../target.ts';
import { formatCollection, formatCollections, formatUsed, label, looseColors, pick, resolve, usedBy } from '../tokens.ts';

/** The document: all of the file, as without a node. */
const DOCUMENT = '0:0';

export const tokensCommand: Command<string> = {
  usage: ['tokens <file.fig> [node] [--collection NAME] [--json]   the variables and their value in each mode, or those of a node'],
  async run(args) {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true, options: { collection: { type: 'string' }, json: { type: 'boolean' } },
    });
    const { file, asked, rest, link } = await target(positionals, { whole: true });
    if (!file || rest.length) throw new UsageError('tokens needs a file');
    if (values.collection === '') throw new UsageError('--collection needs the name of a collection');
    const node = asked[0]?.node === DOCUMENT ? undefined : asked[0]?.node;
    const all = await readTokens(file, node);
    const collection = values.collection === undefined ? undefined : pick(all.collections, values.collection);
    const extended = all.extended ? { extended: all.extended } : {};
    const chosen = (used?: Set<string>) => resolve(all, used).filter(g => !collection || g.collection === collection);
    if (node === undefined) {
      if (!collection) {
        if (!values.json) return formatCollections(file, all, `underpeel tokens ${pathArgument(link ?? file)}`);
        return JSON.stringify({ collections: all.collections.map(({ id, name, modes }) =>
          ({ id, name, modes, variables: all.tokens.filter(t => t.collection === id).length })), ...extended });
      }
      const [group] = chosen();
      return values.json ? JSON.stringify({ ...group, ...extended }) : formatCollection(group!, all.extended);
    }
    // After the variables, never together: each read holds the file in memory.
    const { document, styles } = await readNodeAndNames(file, node);
    const groups = chosen(usedBy(document, all));
    const colors = collection ? undefined : looseColors(document, styles);
    if (!values.json) return formatUsed(document, groups, all, colors);
    return JSON.stringify({
      id: document.id, name: document.name,
      collections: groups.map(g => ({ id: g.collection.id, name: g.collection.name, modes: g.collection.modes })),
      tokens: groups.flatMap(g => g.tokens.map(t => ({ collection: label(g.collection, all.collections), ...t }))),
      ...(all.missing.length ? { missing: all.missing } : {}),
      ...extended,
      ...(colors ? { colors } : {}),
    });
  },
};
