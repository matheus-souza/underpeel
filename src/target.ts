/** What a command reads, from its arguments: the .fig and the nodes. A Figma link alone is enough with underpeel.json. */
import { stat } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { findConfig } from './config.ts';
import { UsageError } from './command.ts';

const ID = /^I?\d+[:-]\d+(;\d+[:-]\d+)*$/;
/** A Figma link, also without `https://`. */
const FIGMA = /^(https?:\/\/)?([\w-]+\.)?figma\.com\//i;
const URL_START = /^https?:\/\//i;
const isLink = (text: string): boolean => FIGMA.test(text) || URL_START.test(text);
/** The kinds of link that name a file: `figma.com/<kind>/<key>`. */
const KINDS = ['design', 'file', 'proto', 'board'];

export interface Link {
  /** The key of the file in Figma, or of the branch. */
  key: string;
  branch: boolean;
  /** The node of `node-id`, as `12:34`. */
  node?: string;
}

export function parseLink(link: string): Link {
  const wrong = (why: string): Error => new Error(`${why}: ${link}`);
  const url = URL.parse(URL_START.test(link) ? link : `https://${link}`);
  if (!url || !/^(www\.)?figma\.com$/.test(url.hostname)) throw wrong('not a Figma link');
  const [kind, main, part, other] = url.pathname.split('/').filter(Boolean);
  const branch = part === 'branch' && other !== undefined;
  const key = branch ? other : main;
  if (!KINDS.includes(kind!) || !key || !/^[A-Za-z0-9]+$/.test(key)) {
    throw wrong(`not a link to a Figma file, as figma.com/design/<key>/...`);
  }
  const given = url.searchParams.get('node-id');
  if (given === null) return { key, branch };
  // The id goes to the engine as an argument: only an id passes.
  if (!ID.test(given)) throw wrong('the node-id of the link is not a node id');
  return { key, branch, node: given.replaceAll('-', ':') };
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
    if ((isLink(node) && isNode(node)) || (at === whole.lastIndexOf('=') && ID.test(node))) {
      const label = whole.slice(0, at).trim();
      return { node: plain(node), ...(label ? { label } : {}) };
    }
  }
  throw new UsageError(`a node is an id or a Figma link, with an optional label as "Name=1:23": ${argument}`);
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
}

/** The .fig that underpeel.json has for the file of `link`. A given file must be that one. */
async function mapped(link: Link, given: string | undefined, explicit?: string): Promise<string> {
  const loaded = await findConfig(explicit);
  const files = loaded?.config.files;
  if (files && Object.hasOwn(files, link.key)) {
    const path = resolve(dirname(loaded.path), files[link.key]!);
    if (given !== undefined) {
      if (resolve(given) === path || await sameFile(given, path)) return given;
      throw new Error(`${loaded.path} has ${path} for this link, not ${given}: leave out the file, or fix "files"`);
    }
    if (!(await stat(path).catch(() => undefined))?.isFile()) {
      throw new Error(`${loaded.path} has ${path} for this link, and it is not there: save a local copy to that path`);
    }
    const near = relative(process.cwd(), path);
    return near.startsWith('-') ? `./${near}` : near;
  }
  if (given !== undefined) {
    // The .fig is known as the copy of another Figma file: an answer from it would be about the wrong design.
    for (const [key, path] of Object.entries(files ?? {})) {
      const known = resolve(dirname(loaded!.path), path);
      if (resolve(given) !== known && !await sameFile(given, known)) continue;
      throw new Error(`${loaded!.path} has ${given} for "${key}", and the link is of ${link.branch ? 'the branch ' : ''}"${link.key}": `
        + `give the .fig of the link, or add "${link.key}" to "files"`);
    }
    return given;
  }
  const what = `no .fig for this Figma ${link.branch ? 'branch' : 'file'}: give the .fig too, or`;
  const entry = `"${link.key}": "path/to/copy.fig"`;
  if (!loaded) throw new Error(`${what} create underpeel.json with {"files": {${entry}}}`);
  throw new Error(`${loaded.path}: ${what} add ${files ? `${entry} to "files"` : `"files": {${entry}}`}`);
}

/** The one rule for `<file.fig> <node>...`, `<link>...` and `<file.fig> <link>...`, for every command and for MCP. */
export async function target(positionals: string[], options: Options = {}): Promise<Target> {
  const { nodes = 1, labels, whole, config } = options;
  const [first] = positionals;
  if (first === undefined) return { file: undefined, asked: [], rest: [], linked: false };
  const linkFirst = FIGMA.test(first.trim()) || (labels === true && /=\s*(https?:\/\/(www\.)?|(www\.)?)figma\.com\//i.test(first));
  if (!linkFirst && nodes !== 0 && /^I?\d+:\d+(;\d+:\d+)*$/.test(first)) {
    throw new Error(`a node id needs a .fig: give the file before ${first}, or use a Figma link`);
  }
  const given = linkFirst ? undefined : first;
  const after = linkFirst ? positionals : positionals.slice(1);
  const count = nodes === 'all' ? after.length : nodes;
  const links: Link[] = [];
  // A command without a node takes the link only as the name of the file.
  if (nodes === 0 && linkFirst) links.push(parseLink(first.trim()));
  const asked = after.slice(0, count).flatMap(argument => {
    const one = labels ? labelled(argument) : { node: argument };
    const text = one.node.trim();
    if (!isLink(text)) return [one];
    const link = parseLink(text);
    links.push(link);
    if (link.node !== undefined) return [{ ...one, node: link.node }];
    if (whole) return [];
    throw new Error(`the link has no node-id: copy the link of a frame or a section: ${text}`);
  });
  const rest = after.slice(nodes === 0 && linkFirst ? 1 : count);
  const [link] = links;
  if (!link) return { file: given, asked, rest, linked: false };
  if (links.some(other => other.key !== link.key)) throw new Error('one call takes links of one Figma file: run one call for each');
  return { file: await mapped(link, given, config), asked, rest, linked: given === undefined };
}
