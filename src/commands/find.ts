import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { findNodes, MAX_RESULTS, type Found } from '../engine.ts';
import { oneLine } from '../text.ts';

const DEFAULT_LIMIT = 10;

/** One line per result. The last line says how to see more. */
export function formatFound(query: string, { results, more, excluded, complete }: Found, limit: number): string {
  const partial = complete ? [] : ['warning: the search is incomplete: use a longer query'];
  if (results.length === 0) {
    return [`no results for "${oneLine(query)}"${excluded ? ` (${excluded} in hidden layers or internal pages)` : ''}`, ...partial].join('\n');
  }
  const lines = results.map(r => {
    const path = r.path.length ? ` (${r.path.map(oneLine).join(' > ')})` : '';
    return `${r.id} ${r.type} ${oneLine(r.name)}${path}`;
  });
  if (more) lines.push(`more results: use ${limit < MAX_RESULTS ? `--limit ${Math.min(limit * 4, MAX_RESULTS)}` : 'a longer query'}`);
  return [...lines, ...partial].join('\n');
}

export const findCommand: Command<string> = {
  usage: ['find <file.fig> <query> [--type component] [--limit N] [--json]   nodes by name or text'],
  async run(args) {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true, options: { type: { type: 'string' }, limit: { type: 'string' }, json: { type: 'boolean' } },
    });
    const [file, query, extra] = positionals;
    if (!file || !query?.trim() || extra !== undefined) throw new UsageError('find needs a file and a query');
    const limit = Number(values.limit ?? DEFAULT_LIMIT);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_RESULTS) throw new UsageError(`--limit takes 1 to ${MAX_RESULTS}`);
    const { type } = values;
    if (type !== undefined && type !== 'component') throw new UsageError('--type takes component');
    const found = await findNodes(file, query, limit, type);
    return values.json ? JSON.stringify(found) : formatFound(query, found, limit);
  },
};
