import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { DesignNode } from './node.ts';

const MAX_OUTPUT = 512 * 1024 * 1024;

function command(): [string, string[]] {
  const custom = process.env['UNDERPEEL_ENGINE'];
  if (custom) return [custom, []];
  const manifest = createRequire(import.meta.url).resolve('@runkids/figlens/package.json');
  return [process.execPath, [join(dirname(manifest), 'bin', 'figlens.js')]];
}

function run(args: string[]): Promise<string> {
  const [bin, prefix] = command();
  return new Promise((resolve, reject) => {
    execFile(bin, [...prefix, ...args], { maxBuffer: MAX_OUTPUT }, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr.trim() || error.message));
      else resolve(stdout);
    });
  });
}

interface EngineNode extends DesignNode { componentId?: string | null; children?: EngineNode[] }
interface EngineReply {
  document?: EngineNode;
  components?: Record<string, { name: string; componentSetId?: string }>;
  componentSets?: Record<string, { name: string }>;
}

/** Puts on each instance the name its component has in the design system. */
function nameComponents(node: EngineNode, { components = {}, componentSets = {} }: EngineReply): void {
  const component = components[node.componentId ?? ''];
  if (component) node.component = componentSets[component.componentSetId ?? '']?.name ?? component.name;
  else if (node.type === 'INSTANCE') node.component = null;
  for (const child of node.children ?? []) nameComponents(child, { components, componentSets });
}

/** Reads one node with its instances expanded and its final geometry. */
export async function readNode(file: string, node: string): Promise<DesignNode> {
  const reply = JSON.parse(await run(['nodes', file, node])) as EngineReply;
  if (!reply.document?.id) throw new Error('the engine returned no document for this node');
  nameComponents(reply.document, reply);
  return reply.document;
}

export interface FoundNode { id: string; type: string; name: string; /** Names from the page to the parent. */ path: string[] }
export interface Found {
  results: FoundNode[];
  more: boolean;
  /** Matches left out because the layer is hidden or is on an internal page. */
  excluded: number;
  /** False when the engine stopped before it read everything. */
  complete: boolean;
}

/** The highest limit that `findNodes` takes. */
export const MAX_RESULTS = 200;

/** Finds nodes by name or text, with instances expanded. */
export async function findNodes(file: string, query: string, limit: number): Promise<Found> {
  // The engine reads a query that starts with a dash as an option. It ignores spaces around the query.
  const text = query.startsWith('-') ? ` ${query}` : query;
  const reply = JSON.parse(await run(['search', file, text, '--limit', String(limit)])) as {
    results?: { ref: { nodeId: string }; type: string; name: string; path: { name: string }[] }[];
    hasMore?: boolean;
    coverage?: { complete?: boolean; excluded?: { hidden?: number; internal?: number } };
  };
  if (!reply.results) throw new Error('the engine returned no search results');
  return {
    // The engine path goes from the document to the node itself.
    results: reply.results.map(r => ({ id: r.ref.nodeId, type: r.type, name: r.name, path: r.path.slice(1, -1).map(p => p.name) })),
    more: reply.hasMore === true,
    excluded: (reply.coverage?.excluded?.hidden ?? 0) + (reply.coverage?.excluded?.internal ?? 0),
    complete: reply.coverage?.complete !== false,
  };
}

export interface RenderedImage { path: string; width: number; height: number; warnings: string[] }

/** Writes the image of one node. The extension of `out` sets the format. */
export async function renderNode(file: string, node: string, out: string, scale?: number): Promise<RenderedImage> {
  const args = ['export', file, node, out, ...(scale === undefined ? [] : ['--scale', String(scale)])];
  const { path, width, height, warnings = [] } = JSON.parse(await run(args)) as Partial<RenderedImage>;
  if (!path || !width || !height) throw new Error('the engine returned no image');
  return { path, width, height, warnings };
}
