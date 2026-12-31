import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { catalog, catalogLine } from '../catalog.ts';
import { listPages, readNames, readNode, readPages } from '../engine.ts';
import { isHidden } from '../measure.ts';
import type { DesignNode } from '../node.ts';
import { screens } from '../screens.ts';
import { nodeArguments, oneLine, pathArgument, quote } from '../text.ts';
import { target } from '../target.ts';

/** The document: its pages are listed without reading the whole file. */
const DOCUMENT = '0:0';

interface Row { id: string; type: string; name: string; width?: number; height?: number; /** Visible nodes inside. */ nodes: number }

const round = (n: number): number => Math.round(n * 10) / 10 + 0;
const visible = (node: DesignNode): DesignNode[] => (node.children ?? []).filter(c => !isHidden(c));
const inside = (node: DesignNode): number => visible(node).reduce((sum, child) => sum + 1 + inside(child), 0);
const hidden = (node: DesignNode): number =>
  (node.children ?? []).reduce((sum, child) => sum + (isHidden(child) ? 1 : hidden(child)), 0);

function row(node: DesignNode): Row {
  const box = node.absoluteBoundingBox;
  return {
    id: node.id, type: node.type, name: node.name,
    ...(box ? { width: round(box.width), height: round(box.height) } : {}),
    nodes: inside(node),
  };
}

/** The children down to `depth`, each before its own children. */
const rows = (node: DesignNode, depth: number, level = 1): (Row & { depth: number })[] =>
  visible(node).flatMap(child => [{ ...row(child), depth: level }, ...(level < depth ? rows(child, depth, level + 1) : [])]);

const size = ({ width, height }: Row): string => width === undefined ? '' : ` ${width}x${height}`;
const count = (n: number, thing: string): string => `${n} ${thing}${n === 1 ? '' : 's'}`;

/** The most components of one page in the list of the file: a page of icons can have thousands. */
const MAX_IN_PAGE = 40;

/** The components of a node, or of each page. */
async function components(file: string, node: string | undefined, json: boolean | undefined, link: string | undefined): Promise<string> {
  if (node !== undefined) {
    const root = await readNames(file, node);
    const held = catalog(root);
    if (json) return JSON.stringify({ id: root.id, name: root.name, components: held });
    return [`${oneLine(root.name)} [${root.id}]: ${count(held.length, 'component')}`, ...held.map(catalogLine)].join('\n');
  }
  const { pages: read, skipped } = await readPages(file);
  const pages = read.map(page => ({ id: page.id, name: page.name, held: catalog(page) })).filter(page => page.held.length);
  const total = pages.reduce((sum, page) => sum + page.held.length, 0);
  if (json) {
    return JSON.stringify({ total, ...(skipped.length && { skipped }), pages: pages.map(({ held, ...page }) =>
      ({ ...page, count: held.length, ...(held.length <= MAX_IN_PAGE && { components: held }) })) });
  }
  return [
    `${oneLine(file)}: ${count(total, 'component')} in ${count(pages.length, 'page')}. Ask one: underpeel props ${pathArgument(link ?? file)} <id>`,
    ...(skipped.length ? [`warning: too large for the engine, components not listed: ${skipped.map(page => `${oneLine(page.name)} [${page.id}]`).join(', ')}`] : []),
    ...pages.flatMap(({ id, name, held }) => held.length > MAX_IN_PAGE
      ? [`${id} CANVAS ${oneLine(name)}: ${held.length}, list them: underpeel tree ${nodeArguments(file, id, link)} --components`]
      : [`${id} CANVAS ${oneLine(name)}`, ...held.map(one => `  ${catalogLine(one)}`)]),
  ].join('\n');
}

export const treeCommand: Command<string> = {
  usage: ['tree <file.fig> [node] [--depth N | --components] [--json]   the pages, or the children of a node, or the components there'],
  async run(args) {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true, options: { depth: { type: 'string' }, components: { type: 'boolean' }, json: { type: 'boolean' } },
    });
    const { file, asked, rest, link } = await target(positionals, { whole: true });
    const node = asked[0]?.node;
    if (!file || rest.length) throw new UsageError('tree needs a file');
    if (values.components) {
      if (values.depth !== undefined) throw new UsageError('--components takes no --depth');
      return components(file, node === DOCUMENT ? undefined : node, values.json, link);
    }
    const depth = Number(values.depth ?? 1);
    if (!Number.isInteger(depth) || depth < 1) throw new UsageError('--depth takes a number of 1 or more');
    if (node === undefined || node === DOCUMENT) {
      if (values.depth !== undefined) throw new UsageError('--depth needs a node, from the list of pages');
      const pages = await listPages(file);
      if (values.json) return JSON.stringify({ pages });
      return [`${oneLine(file)}: ${count(pages.length, 'page')}`, ...pages.map(p => `${p.id} CANVAS ${oneLine(p.name)}`)].join('\n');
    }
    const root = await readNode(file, node);
    // With all the screens of the section, as \`screens\` reads them: a text tells a screen apart from the others.
    const held = root.type === 'SECTION' ? screens([{ document: root }]).screens : [];
    const texts = new Map(held.flatMap(s => s.text === undefined ? [] : [[s.id, s.text] as const]));
    const found = rows(root, depth).map(r => texts.has(r.id) ? { ...r, text: texts.get(r.id)! } : r);
    const top = row(root), left = hidden(root);
    // A tree has no text: an agent that goes on from here picks a screen by its size.
    const first = held.length
      ? `underpeel screens ${nodeArguments(file, root.id, link)}` : undefined;
    if (values.json) return JSON.stringify({ ...(first && { first }), ...top, ...(left ? { hidden: left } : {}), children: found });
    return [
      ...(first ? [`first: ${first}   (compares these screens and shows their texts: a tree does not)`] : []),
      `${oneLine(root.name)} [${root.id}]: ${root.type}${size(top)}, ${count(top.nodes, 'node')} inside${left ? `, ${left} hidden left out` : ''}`,
      ...found.map(r => `${'  '.repeat(r.depth - 1)}${r.id} ${r.type} ${oneLine(r.name)}${size(r)}, ${r.nodes} inside${'text' in r ? `, text ${quote(oneLine(r.text))}` : ''}`),
    ].join('\n');
  },
};
