import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { Cancelled, findNodes, MAX_RESULTS, readNodes, readOutline, type Found, type FoundNode } from '../engine.ts';
import { EngineError } from '../failure.ts';
import type { DesignNode } from '../node.ts';
import { mayBeBoard, meaningful, screenOf } from '../screens.ts';
import { oneLine, quote } from '../text.ts';
import { isFigmaLink, target } from '../target.ts';

const DEFAULT_LIMIT = 10;

/** What to say about a search that stopped early. With no result, it is an error: it never reads as "no results". */
function warningOf(found: Found): string | undefined {
  const { results, complete, deadline, skipped } = found;
  if (skipped) {
    const what = `${skipped.length} ${skipped.length === 1 ? 'page is' : 'pages are'} too large for the engine and not searched: ${skipped.join(', ')}`;
    if (!results.length) throw new Error(`no results, but ${what}.\nSearch inside one screen: give its link, or its id with find --node.`);
    const { skipped: _, ...rest } = found;
    return [what, warningOf(rest)].filter(Boolean).join('; ');
  }
  if (complete) return undefined;
  if (!results.length) {
    throw new Error(deadline ? `the search stopped after ${deadline} s: run it again`
      : 'the search is incomplete and found nothing: use a longer query');
  }
  return deadline ? `the search stopped after ${deadline} s and results can be missing: run it again`
    : 'the search is incomplete: use a longer query';
}

/** The screen that holds each result, by the id of the result. A result in no screen has none. */
async function screensOf(file: string, results: FoundNode[]): Promise<Map<string, DesignNode>> {
  const found = new Map<string, DesignNode>();
  if (!results.some(r => r.chain)) return found;
  const byId = await readOutline(file, [...new Set(results.flatMap(r => r.page ?? []))]);
  // The ids that the outline has: what is deeper than it is inside a screen, or in no screen.
  const chainOf = ({ chain = [] }: FoundNode): DesignNode[] => {
    const end = chain.findIndex(id => !byId.has(id));
    return chain.slice(0, end < 0 ? chain.length : end).map(id => byId.get(id)!);
  };
  const boards = [...new Set(results.flatMap(r => mayBeBoard(chainOf(r))?.id ?? []))];
  if (boards.length) {
    const add = (node: DesignNode): void => {
      byId.set(node.id, node);
      node.children?.forEach(add);
    };
    (await readNodes(file, boards)).forEach(add);
  }
  for (const result of results) {
    const screen = screenOf(chainOf(result));
    if (screen) found.set(result.id, screen);
  }
  return found;
}

/** `under` is how many names of the path the line of the screen already has. */
function lineOf({ id, type, name, path, text }: FoundNode, under = 0): string {
  const rest = path.slice(under);
  const said = text === undefined || oneLine(text) === oneLine(name) ? '' : ` ${quote(oneLine(text))}`;
  return `${id} ${type} ${oneLine(name)}${said}${rest.length ? ` (${rest.map(oneLine).join(' > ')})` : ''}`;
}

/**
 * In the order of the search: a result alone in its screen ends with it, and a screen with more results comes once,
 * with its results under it. A result in no screen stays as it is.
 */
function grouped(results: FoundNode[], screens: Map<string, DesignNode>): string[] {
  const groups = new Map<DesignNode | FoundNode, FoundNode[]>();
  for (const result of results) {
    const key = screens.get(result.id) ?? result;
    groups.set(key, [...groups.get(key) ?? [], result]);
  }
  return [...groups.values()].flatMap(held => {
    const [first] = held as [FoundNode];
    const screen = screens.get(first.id);
    if (!screen) return [lineOf(first)];
    if (held.length === 1) return [`${lineOf(first)} in ${screen.id}`];
    // The names of the path start at the page, and the chain at its child.
    const at = first.chain!.indexOf(screen.id) + 1;
    const name = meaningful(screen.name);
    const above = first.path.slice(0, at);
    const { width, height } = screen.absoluteBoundingBox!;
    return [
      `in ${screen.id}${name === undefined ? '' : ` ${quote(oneLine(name))}`} ${Math.round(width)}x${Math.round(height)}`
        + (above.length ? ` (${above.map(oneLine).join(' > ')})` : ''),
      ...held.map(r => `  ${lineOf(r, at + 1)}`),
    ];
  });
}

/** One line per result, after the warning of an incomplete search. The last line says how to see more. */
export function formatFound(query: string, found: Found, limit: number, node?: string, screens = new Map<string, DesignNode>(), unsaid?: string): string {
  const { results, more, excluded, excludedAbout } = found;
  const warning = warningOf(found);
  if (results.length === 0) {
    return `no results for "${oneLine(query)}"${node === undefined ? '' : ` inside ${node}`}${excluded ? ` (${excludedAbout ? 'about ' : ''}${excluded} in hidden layers or internal pages)` : ''}`;
  }
  const lines = grouped(results, screens);
  if (more) lines.push(`more results: use ${limit < MAX_RESULTS ? `--limit ${Math.min(limit * 4, MAX_RESULTS)}` : 'a longer query'}`);
  return [...[warning, unsaid].flatMap(said => said === undefined ? [] : [`warning: ${said}`]), ...lines].join('\n');
}

/** The longest reason in the warning of a failed read, in characters. */
const MAX_REASON = 200;

/** The results are the answer: without their screens they still are, with a warning. */
async function tryScreensOf(file: string, results: FoundNode[]): Promise<{ screens: Map<string, DesignNode>; unsaid?: string }> {
  try {
    return { screens: await screensOf(file, results) };
  } catch (error) {
    if (error instanceof Cancelled) throw error;
    // Our own messages give the cause in their first line.
    const { message } = error as Error;
    const cause = error instanceof EngineError && error.kind !== 'other' ? message.split('\n')[0]! : message;
    const reason = oneLine(cause).slice(0, MAX_REASON);
    return { screens: new Map(), unsaid: `the screens of the results are not said: ${reason}` };
  }
}

export const findCommand: Command<string> = {
  usage: ['find <file.fig> <query> [--node <node>] [--type component] [--limit N] [--json]   nodes by name or text'],
  async run(args) {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true,
      options: { node: { type: 'string' }, type: { type: 'string' }, limit: { type: 'string' }, json: { type: 'boolean' } },
    });
    // The query never goes to `target`, which would read an id or a link in it as a node.
    const before = positionals.slice(0, -1);
    const query = positionals.at(-1);
    const [first] = before;
    // The search is inside --node, or else inside the node-id of the link.
    const nodes = values.node === undefined ? before : [...before, values.node];
    const scoped = values.node !== undefined || (first !== undefined && isFigmaLink(first));
    const { file, asked } = await target(nodes, scoped ? { whole: true } : { nodes: 0 });
    const id = asked[0]?.node.replaceAll('-', ':');
    // 0:0 is the whole file.
    const node = id === '0:0' ? undefined : id;
    if (!file || !query?.trim() || before.length > 1 || (values.node !== undefined && first !== undefined && !isFigmaLink(first) && isFigmaLink(query))) {
      throw new UsageError('find needs a file and a query');
    }
    const limit = Number(values.limit ?? DEFAULT_LIMIT);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_RESULTS) throw new UsageError(`--limit takes 1 to ${MAX_RESULTS}`);
    const { type } = values;
    if (type !== undefined && type !== 'component') throw new UsageError('--type takes component');
    const found = await findNodes(file, query, limit, type, node);
    const { screens, unsaid } = await tryScreensOf(file, found.results);
    if (!values.json) return formatFound(query, found, limit, node, screens, unsaid);
    const warning = [warningOf(found), unsaid].filter(Boolean).join('; ');
    const { deadline: _, skipped, results, ...reply } = found;
    return JSON.stringify({
      ...(warning && { warning }), ...(node !== undefined && { node }),
      results: results.map(({ chain: _chain, page: _page, rank: _rank, ...result }) => {
        const screen = screens.get(result.id)?.id;
        return { ...result, ...(screen !== undefined && { screen }) };
      }),
      ...reply,
      complete: reply.complete && !skipped,
    });
  },
};
