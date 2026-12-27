import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { findNodes, MAX_RESULTS, type Found } from '../engine.ts';
import { oneLine } from '../text.ts';
import { target } from '../target.ts';

const DEFAULT_LIMIT = 10;

/** What to say about a search that stopped early. With no result, it is an error: it never reads as "no results". */
function warningOf({ results, complete, deadline }: Found): string | undefined {
  if (complete) return undefined;
  if (!results.length) {
    throw new Error(deadline ? `the search stopped after ${deadline} s: run it again`
      : 'the search is incomplete and found nothing: use a longer query');
  }
  return deadline ? `the search stopped after ${deadline} s and results can be missing: run it again`
    : 'the search is incomplete: use a longer query';
}

/** One line per result, after the warning of an incomplete search. The last line says how to see more. */
export function formatFound(query: string, found: Found, limit: number): string {
  const { results, more, excluded } = found;
  const warning = warningOf(found);
  if (results.length === 0) {
    return `no results for "${oneLine(query)}"${excluded ? ` (${excluded} in hidden layers or internal pages)` : ''}`;
  }
  const lines = results.map(r => {
    const path = r.path.length ? ` (${r.path.map(oneLine).join(' > ')})` : '';
    return `${r.id} ${r.type} ${oneLine(r.name)}${path}`;
  });
  if (more) lines.push(`more results: use ${limit < MAX_RESULTS ? `--limit ${Math.min(limit * 4, MAX_RESULTS)}` : 'a longer query'}`);
  return [...(warning ? [`warning: ${warning}`] : []), ...lines].join('\n');
}

export const findCommand: Command<string> = {
  usage: ['find <file.fig> <query> [--type component] [--limit N] [--json]   nodes by name or text'],
  async run(args) {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true, options: { type: { type: 'string' }, limit: { type: 'string' }, json: { type: 'boolean' } },
    });
    const { file, rest: [query, extra] } = await target(positionals, { nodes: 0 });
    if (!file || !query?.trim() || extra !== undefined) throw new UsageError('find needs a file and a query');
    const limit = Number(values.limit ?? DEFAULT_LIMIT);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_RESULTS) throw new UsageError(`--limit takes 1 to ${MAX_RESULTS}`);
    const { type } = values;
    if (type !== undefined && type !== 'component') throw new UsageError('--type takes component');
    const found = await findNodes(file, query, limit, type);
    if (!values.json) return formatFound(query, found, limit);
    const warning = warningOf(found);
    const { deadline: _, ...reply } = found;
    return JSON.stringify({ ...(warning && { warning }), ...reply });
  },
};
