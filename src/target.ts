/** What a command reads, from its arguments: the .fig and the nodes. A Figma link alone is enough with underpeel.json. */
import { stat } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { findConfig } from './config.ts';
import { UsageError } from './command.ts';
import { oneLine } from './text.ts';

export const ID = /^I?\d+[:-]\d+(;\d+[:-]\d+)*$/;
/** A node id as underpeel writes it. */
export const PLAIN_ID = /^I?\d+:\d+(;\d+:\d+)*$/;
/** A Figma link, also without `https://`. */
const FIGMA = /^(https?:\/\/)?([\w-]+\.)?figma\.com\//i;
const URL_START = /^https?:\/\//i;
const isLink = (text: string): boolean => FIGMA.test(text) || URL_START.test(text);
const LABELLED_LINK = /=\s*(https?:\/\/)?([\w-]+\.)?figma\.com\//i;
/** True when the argument is a Figma link, also with a label: it is not the path of a file. */
export const isFigmaLink = (text: string): boolean => FIGMA.test(text.trim()) || LABELLED_LINK.test(text);
/** The kinds of link that name a file: `figma.com/<kind>/<key>`, also after `community/`. */
const KINDS = ['design', 'file', 'proto', 'board', 'slides', 'make'];

export interface Link {
  /** The key of the file in Figma, or of the branch. Undefined for a form of link that underpeel does not know. */
  key?: string;
  branch: boolean;
  /** The node of `node-id`, as `12:34`. */
  node?: string;
}

/** The URL of a text on a host of Figma, or null. */
function figmaUrl(text: string): URL | null {
  const url = URL.parse(URL_START.test(text) ? text : `https://${text}`);
  return url && /^((www|embed)\.)?figma\.com$/.test(url.hostname) ? url : null;
}

function fileOf({ pathname }: URL): Pick<Link, 'key' | 'branch'> {
  const parts = pathname.split('/').filter(Boolean);
  const [kind, main, part, other] = parts[0] === 'community' ? parts.slice(1) : parts;
  const branch = part === 'branch' && other !== undefined;
  const key = branch ? other : main;
  return KINDS.includes(kind!) && key && /^[A-Za-z0-9]+$/.test(key) ? { key, branch } : { branch: false };
}

const NOT_A_FILE = 'not a link to a Figma file, as figma.com/design/<key>/...';

/** The URL of the link, and the one that names the file: an embed link has the link of the file in `url`. */
function urlsOf(link: string): { url: URL; shown: URL } {
  const url = figmaUrl(link);
  if (!url) throw new Error(`not a Figma link: ${oneLine(link)}`);
  const inner = /^\/(embed\/?)?$/.test(url.pathname) ? url.searchParams.get('url') : null;
  return { url, shown: (inner === null ? null : figmaUrl(inner)) ?? url };
}

/** The link of the file, without its node-id and the rest of the query. */
export function fileLink(link: string): string {
  const { shown } = urlsOf(link);
  return `${shown.origin}${shown.pathname}`;
}

export function parseLink(link: string): Link {
  const wrong = (why: string): Error => new Error(`${why}: ${oneLine(link)}`);
  const { url, shown } = urlsOf(link);
  const { key, branch } = fileOf(shown);
  const given = shown.searchParams.get('node-id') ?? url.searchParams.get('node-id');
  if (given === null) {
    if (key === undefined) throw wrong(NOT_A_FILE);
    return { key, branch };
  }
  // The id goes to the engine as an argument: only an id passes.
  if (!ID.test(given)) throw wrong('the node-id of the link is not a node id');
  return { ...(key === undefined ? {} : { key }), branch, node: given.replaceAll('-', ':') };
}

export interface Asked { node: string; label?: string }

/**
 * A node with an optional label, as `Success with photo=1:23`. A link has `=` too: the label ends before a whole
 * link, or before an id after the last `=`.
 */
export function labelled(argument: string): Asked {
  const whole = argument.trim();
  const isNode = (text: string): boolean => ID.test(text) || (isLink(text) && !/\s/.test(text));
  // A link goes with its scheme and without what follows `#`.
  const plain = (node: string): string => !isLink(node) ? node
    : `${URL_START.test(node) ? '' : 'https://'}${node.replace(/#.*$/, '')}`;
  if (isNode(whole)) return { node: plain(whole) };
  for (let at = whole.indexOf('='); at >= 0; at = whole.indexOf('=', at + 1)) {
    const node = whole.slice(at + 1).trim();
    const label = whole.slice(0, at).trim();
    // A broken link also ends with `=` and an id: it is not a label.
    const id = at === whole.lastIndexOf('=') && ID.test(node) && !/node-id|figma(\.com|:)/i.test(label);
    if ((isLink(node) && isNode(node)) || id) {
      return { node: plain(node), ...(label ? { label } : {}) };
    }
  }
  throw new UsageError(`a node is an id or a Figma link, with an optional label as "Name=1:23": ${oneLine(argument)}`);
}

/** The node of an argument: an id, or a link that `parseLink` reads. No other text reaches the engine. */
function nodeOf(argument: string, labels: boolean): Asked {
  if (labels) return labelled(argument);
  const text = argument.trim();
  if (ID.test(text) || isLink(text)) return { node: text };
  let label: string | undefined;
  try {
    label = labelled(text).label;
  } catch {
    // Not a node with a label: the message below says what a node is.
  }
  if (label !== undefined) throw new Error(`this command takes no label: give the node alone: ${oneLine(argument)}`);
  throw new Error(`not a node: give an id as 12:34, or a link as https://www.figma.com/design/<key>/...?node-id=1-2: ${oneLine(argument)}`);
}

const isFolder = (path: string): Promise<boolean> => stat(path).then(found => found.isDirectory(), () => false);

/** The underpeel.json that has the files: the one of `--config`, or the nearest one when that has none. */
async function withFiles(explicit?: string) {
  const loaded = await findConfig(explicit);
  if (explicit === undefined || loaded?.config.files) return loaded;
  const near = await findConfig();
  return near?.config.files ? near : loaded;
}

/** True when both paths reach one file, through symbolic links, hard links or linked folders. */
export async function sameFile(a: string, b: string): Promise<boolean> {
  const [first, second] = await Promise.all([a, b].map(path => stat(path).catch(() => undefined)));
  return first !== undefined && first.dev === second?.dev && first.ino === second.ino;
}

export interface Options {
  /** The node arguments that the command takes: none, one (the default) or all of them. */
  nodes?: 0 | 1 | 'all';
  /** A node can be `Name=<node>`. */
  labels?: boolean;
  /** A link without node-id is the whole file. */
  whole?: boolean;
  /** The file of `--config`, in place of the nearest underpeel.json. */
  config?: string | undefined;
}

export interface Target {
  /** Undefined only when there is no argument. */
  file: string | undefined;
  asked: Asked[];
  /** The arguments after the nodes. */
  rest: string[];
  /** The person gave no file: underpeel.json did, from the link. */
  linked: boolean;
  /** Then this is the link of the file, without node-id: a suggested command has it in place of the .fig. */
  link?: string;
}

/** The .fig that underpeel.json has for the file of `link`. A given file must be that one. */
async function mapped(link: Link & { key: string }, given: string | undefined, explicit?: string): Promise<string> {
  const loaded = await withFiles(explicit);
  const files = loaded?.config.files;
  const where = oneLine(loaded?.path ?? '');
  if (files && Object.hasOwn(files, link.key)) {
    const path = resolve(dirname(loaded.path), files[link.key]!);
    if (given !== undefined) {
      if (resolve(given) === path || await sameFile(given, path)) return given;
      throw new Error(`${where} has ${oneLine(path)} for this link, not ${oneLine(given)}: leave out the file, or fix "files"`);
    }
    const found = await stat(path).catch(() => undefined);
    if (!found?.isFile()) {
      throw new Error(`${where} has ${oneLine(path)} for this link, and ${found?.isDirectory()
        ? 'it is a folder: give the path of the .fig in "files"' : 'it is not there: save a local copy to that path'}`);
    }
    const near = relative(process.cwd(), path);
    return near.startsWith('-') ? `./${near}` : near;
  }
  if (given !== undefined) {
    // The .fig is known as the copy of another Figma file: an answer from it would be about the wrong design.
    for (const [key, path] of Object.entries(files ?? {})) {
      const known = resolve(dirname(loaded!.path), path);
      if (resolve(given) !== known && !await sameFile(given, known)) continue;
      throw new Error(`${where} has ${oneLine(given)} for "${key}", and the link is of ${link.branch ? 'the branch ' : ''}"${link.key}": `
        + `give the .fig of the link, or add "${link.key}" to "files"`);
    }
    return given;
  }
  const what = `no .fig for this Figma ${link.branch ? 'branch' : 'file'}: give the .fig too, or`;
  const entry = `"${link.key}": "path/to/copy.fig"`;
  if (!loaded) throw new Error(`${what} create underpeel.json with {"files": {${entry}}}`);
  throw new Error(`${where}: ${what} add ${files ? `${entry} to "files"` : `"files": {${entry}}`}`);
}

/** The one rule for `<file.fig> <node>...`, `<link>...` and `<file.fig> <link>...`, for every command and for MCP. */
export async function target(positionals: string[], options: Options = {}): Promise<Target> {
  const { nodes = 1, labels, whole, config } = options;
  const [first] = positionals;
  if (first === undefined) return { file: undefined, asked: [], rest: [], linked: false };
  const linkFirst = isFigmaLink(first);
  if (!linkFirst && nodes !== 0 && PLAIN_ID.test(first)) {
    throw new Error(`a node id needs a .fig: give the file before ${first}, or use a Figma link`);
  }
  const given = linkFirst ? undefined : first;
  if (given !== undefined && await isFolder(given)) throw new Error(`${oneLine(given)} is a folder: give the .fig`);
  // A first link is only the file when the nodes come after it: it has no node-id, or the command takes one node.
  const second = positionals[1]?.trim();
  const fileOnly = linkFirst && nodes !== 0 && second !== undefined && isLink(first.trim())
    && (parseLink(first.trim()).node === undefined || (nodes === 1 && (ID.test(second) || isFigmaLink(second))));
  const after = linkFirst && !fileOnly ? positionals : positionals.slice(1);
  const count = nodes === 'all' ? after.length : nodes;
  const links: (Link & { text: string })[] = [];
  const read = (text: string): Link => {
    const link = parseLink(text);
    links.push({ ...link, text });
    return link;
  };
  // A command without a node takes the link only as the name of the file.
  if ((nodes === 0 && linkFirst) || fileOnly) read(first.trim());
  const asked = after.slice(0, count).flatMap(argument => {
    const one = nodeOf(argument, labels === true);
    const text = one.node.trim();
    if (!isLink(text)) return [one];
    const link = read(text);
    if (link.node !== undefined) return [{ ...one, node: link.node }];
    if (whole) return [];
    throw new Error(`the link has no node-id: copy the link of a frame or a section: ${oneLine(text)}`);
  });
  const rest = after.slice(nodes === 0 && linkFirst ? 1 : count);
  const [link] = links;
  if (!link) return { file: given, asked, rest, linked: false };
  if (new Set(links.flatMap(one => one.key ?? [])).size > 1) {
    throw new Error('one call takes links of one Figma file: run one call for each');
  }
  const unknown = links.find(one => one.key === undefined);
  if (!unknown) {
    const file = await mapped(link as Link & { key: string }, given, config);
    return { file, asked, rest, linked: given === undefined, ...(given === undefined && { link: fileLink(link.text) }) };
  }
  // A form of link that underpeel does not know: it cannot be checked against "files".
  const loaded = await withFiles(config);
  if (loaded?.config.files) {
    throw new Error(`${oneLine(loaded.path)} has "files", and this link does not say which Figma file it is: `
      + `copy the link as figma.com/design/<key>/...: ${oneLine(unknown.text)}`);
  }
  if (given === undefined) throw new Error(`${NOT_A_FILE}: ${oneLine(unknown.text)}`);
  return { file: given, asked, rest, linked: false };
}
