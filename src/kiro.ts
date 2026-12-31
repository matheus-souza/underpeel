import { isUtf8 } from 'node:buffer';
import { lstat, readdir, readFile, stat } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

/** The page with the setup of each agent. An installed copy does not have it. */
export const GUIDE = 'https://github.com/matheus-souza/underpeel/blob/main/docs/guide/agents.md';

/**
 * The custom agents of Kiro. Their files are data of a repository or of a person: underpeel reads only what it needs,
 * and adds only one entry to "resources". Formats: kiro.dev/docs/custom-agents/configuration-reference
 */
export interface KiroAgent {
  /** The path below `.kiro/agents`, without the extension. Kiro takes the name from the file. */
  name: string;
  file: string;
  /** The path to show: relative to the project, or from `~`. */
  shown: string;
  /** The agent is in the home folder. */
  home: boolean;
  link: boolean;
  /** The reason why underpeel cannot read the agent. */
  problem?: string;
  /** The `skill://` entries of "resources". */
  skills: string[];
  /** The agent limits tools or commands, so it must also allow underpeel. */
  limits: boolean;
  /** The whole file with one more entry, or null when this format does not take it safely. */
  add(entry: string): string | null;
}

interface Parsed { skills: string[]; limits: boolean; add(entry: string): string | null }

const MAX_BYTES = 1024 * 1024;
const MAX_DEPTH = 4;
const UNKNOWN = 'the format is not known';
const isSkill = (value: unknown): value is string => typeof value === 'string' && value.startsWith('skill://');
const LIMITS = ['permissions', 'toolsSettings', 'allowedTools'];

/** The end of the JSON value that starts at `at`. The text is valid JSON. */
function skip(text: string, at: number): number {
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    const c = text[i]!;
    if (c === '"') {
      for (i++; text[i] !== '"'; i++) if (text[i] === '\\') i++;
      if (!depth) return i + 1;
    } else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') {
      if (!depth) return i;
      if (!--depth) return i + 1;
    } else if (!depth && /[\s,]/.test(c)) return i;
  }
  return text.length;
}

interface Item { key: string; from: number; start: number; end: number; before: string }

/** The members of the object, or the elements of the array, that opens at `open`. */
function items(text: string, open: number): Item[] {
  const found: Item[] = [];
  const space = (i: number) => i + /^\s*/.exec(text.slice(i))![0].length;
  for (let at = open + 1; ;) {
    const from = space(at);
    if (text[from] === '}' || text[from] === ']') return found;
    let start = from, key = '';
    if (text[open] === '{') {
      const keyEnd = skip(text, from);
      key = JSON.parse(text.slice(from, keyEnd)) as string;
      start = space(space(keyEnd) + 1);
    }
    const end = skip(text, start);
    found.push({ key, from, start, end, before: text.slice(at, from) });
    at = space(end);
    if (text[at] === ',') at++;
  }
}

/** `text` with `value` as one more item of the object or array at `open`, in the style of the last one. */
function append(text: string, open: number, value: string): string {
  const last = items(text, open).at(-1);
  if (!last) {
    const close = open + 1 + /^\s*/.exec(text.slice(open + 1))![0].length;
    return text.slice(0, open + 1) + value + text.slice(close);
  }
  const gap = last.before.includes('\n') ? last.before : ' ';
  return `${text.slice(0, last.end)},${gap}${value}${text.slice(last.end)}`;
}

function parseJson(content: string): Parsed | string {
  const bom = content.startsWith('\uFEFF') ? '\uFEFF' : '';
  const text = content.slice(bom.length);
  let agent: Record<string, unknown>;
  try {
    agent = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return 'invalid JSON';
  }
  if (typeof agent !== 'object' || agent === null || Array.isArray(agent)) return UNKNOWN;
  const resources = agent['resources'] ?? [];
  if (!Array.isArray(resources) || ('resources' in agent && agent['resources'] === null)) return UNKNOWN;
  const tools = agent['tools'];
  return {
    skills: resources.filter(isSkill),
    limits: LIMITS.some(key => key in agent) || (Array.isArray(tools) && !tools.includes('*')),
    add(entry) {
      const root = text.indexOf('{');
      // With two "resources", JSON takes the last one.
      const member = items(text, root).findLast(item => item.key === 'resources');
      const added = member
        ? append(text, member.start, JSON.stringify(entry))
        : append(text, root, `"resources": [${JSON.stringify(entry)}]`);
      const wanted = { ...agent, resources: [...resources, entry] };
      return isDeepStrictEqual(JSON.parse(added), wanted) ? bom + added : null;
    },
  };
}

/** The text of one YAML scalar, or null when the item is something else, such as a map. */
function scalar(value: string): string | null {
  const quoted = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*')[ \t]*(?:#.*)?$/.exec(value)?.[1];
  if (quoted?.startsWith('\'')) return quoted.slice(1, -1).replaceAll('\'\'', '\'');
  if (quoted) return quoted.slice(1, -1).replace(/\\(.)/g, '$1');
  // `search` for one space before `#`: a run of spaces with no `#` must not make it slow.
  const comment = value.search(/[ \t]#/);
  const plain = (comment < 0 ? value : value.slice(0, comment)).trim();
  return /^["'[{&*!|>]|:(\s|$)/.test(plain) ? null : plain;
}

interface Resources { values: string[]; insert(entry: string): void }

/** The quoted text that starts at `at`, or null. */
function quotedAt(line: string, at: number): string | null {
  const quote = line[at];
  for (let i = at + 1; i < line.length; i++) {
    if (quote === '"' && line[i] === '\\') i++;
    else if (line[i] === quote) {
      // In single quotes, two of them are one.
      if (quote === '\'' && line[i + 1] === quote) i++;
      else return line.slice(at, i + 1);
    }
  }
  return null;
}

const space = (line: string, at: number): number => {
  while (line[at] === ' ' || line[at] === '\t') at++;
  return at;
};

/**
 * A list of scalars in one line, as `resources: ["a", b]`, read from left to right. `close` is the place of the `]`.
 * Anything else is null.
 */
function flowList(line: string): { values: string[]; open: number; close: number } | null {
  const open = space(line, 'resources:'.length);
  if (line[open] !== '[') return null;
  const values: string[] = [];
  for (let at = space(line, open + 1); ;) {
    if (line[at] === ']') {
      const rest = line.slice(space(line, at + 1));
      return rest === '' || rest.startsWith('#') ? { values, open, close: at } : null;
    }
    let token: string;
    if (line[at] === '"' || line[at] === '\'') {
      const quoted = quotedAt(line, at);
      if (quoted === null) return null;
      token = quoted;
    } else {
      let end = at;
      while (end < line.length && !',[]{}"\'#'.includes(line[end]!)) end++;
      token = line.slice(at, end);
      if (!token || '&*!|>'.includes(token[0]!)) return null;
    }
    const value = scalar(token);
    if (value !== null) values.push(value);
    at = space(line, at + token.length);
    if (line[at] === ',') at = space(line, at + 1);
    else if (line[at] !== ']') return null;
  }
}

/** A list with one item for each line, after the line `at`. */
function blockList(lines: string[], at: number, eol: string): Resources | null {
  const values: string[] = [];
  let last = at, indent: number | undefined;
  for (let i = at + 1; i < lines.length; i++) {
    const line = lines[i]!.trimEnd();
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const spaces = line.length - line.trimStart().length;
    if (!spaces && !line.startsWith('-')) break;
    indent ??= spaces;
    const text = line.trimStart();
    const item = /^-([ \t]|$)/.test(text);
    // A block of text could take the new line into it.
    if (spaces < indent || (spaces === indent && !item) || /(^-|:)[ \t]+[|>][+\-0-9]*([ \t]+#.*)?$/.test(line.trim())) return null;
    if (spaces === indent) {
      const value = text.slice(1).trimStart();
      if (/^[[{&*]/.test(value)) return null;
      const one = scalar(value);
      if (one !== null) values.push(one);
    }
    last = i;
  }
  return {
    values,
    insert(entry) {
      if (!lines[last]!.endsWith('\n')) lines[last] += eol;
      const added = `${' '.repeat(indent ?? 2)}- ${JSON.stringify(entry)}`;
      lines.splice(last + 1, 0, last + 1 < lines.length ? added + eol : added);
    },
  };
}

/**
 * A Markdown agent. underpeel has no YAML parser, so it takes only the usual shapes of "resources": a list with one
 * item for each line, a list in one line, or nothing.
 */
function parseMarkdown(content: string): Parsed | string {
  const front = /^(\uFEFF?---\r?\n)([\s\S]*?)(\r?\n---[ \t]*(?:\r?\n[\s\S]*)?)$/.exec(content);
  if (!front) return UNKNOWN;
  const [, open, body, rest] = front as unknown as [string, string, string, string];
  const eol = open.endsWith('\r\n') ? '\r\n' : '\n';
  const lines = body.split(/(?<=\n)/);
  // At the margin: only keys, comments and the items of a list. Anything else is YAML that this code cannot follow.
  if (lines.some(line => !/^([A-Za-z_][\w-]*:(\s|$)|-(\s|$)|#| +|\r?\n?$)/.test(line))) return UNKNOWN;
  const keys = lines.flatMap((line, i) => line.startsWith('resources:') ? [i] : []);
  if (keys.length > 1) return UNKNOWN;
  const at = keys[0];
  let resources: Resources | null;
  if (at === undefined) {
    resources = {
      values: [],
      insert(entry) {
        lines.push(`${eol}resources:${eol}  - ${JSON.stringify(entry)}`);
      },
    };
  } else {
    const line = lines[at]!.trimEnd();
    const flow = flowList(line);
    if (/^resources:[ \t]*(#.*)?$/.test(line)) resources = blockList(lines, at, eol);
    else if (flow) {
      const { values, open: from, close } = flow;
      resources = {
        values,
        insert(entry) {
          const kept = line.slice(from + 1, close).trimEnd().replace(/,$/, '');
          const added = `${kept}${kept ? ', ' : ''}${JSON.stringify(entry)}`;
          lines[at] = line.slice(0, from + 1) + added + lines[at]!.slice(close);
        },
      };
    } else resources = null;
  }
  if (!resources) return UNKNOWN;
  const tools = lines.find(line => line.startsWith('tools:'));
  return {
    skills: resources.values.filter(isSkill),
    limits: lines.some(line => LIMITS.some(key => line.startsWith(`${key}:`))) || (tools !== undefined && !tools.includes('*')),
    add(entry) {
      resources.insert(entry);
      return open + lines.join('') + rest;
    },
  };
}

const errorCode = (error: unknown): string => `it cannot be read (${(error as NodeJS.ErrnoException).code ?? 'error'})`;

/** The agents below `.kiro/agents` of one folder. Nothing in it is followed through a symbolic link. */
async function scan(base: string, home: boolean): Promise<KiroAgent[]> {
  const found: KiroAgent[] = [];
  const show = (parts: string[]) => `${home ? '~/' : ''}${['.kiro', 'agents', ...parts].join('/')}`;
  const push = (parts: string[], more: Partial<KiroAgent>) => found.push({
    name: parts.join('/').replace(/\.(json|md)$/, ''), file: join(base, '.kiro', 'agents', ...parts), shown: show(parts),
    home, link: false, skills: [], limits: false, add: () => null, ...more,
  });
  const read = async (parts: string[], link: boolean) => {
    const file = join(base, '.kiro', 'agents', ...parts);
    try {
      const stats = await (link ? stat : lstat)(file);
      if (!stats.isFile()) return push(parts, { problem: 'it is not a file' });
      if (stats.size > MAX_BYTES) return push(parts, { problem: 'the file is too large' });
      const bytes = await readFile(file);
      // To write the text of another encoding back would change its letters.
      if (!isUtf8(bytes)) return push(parts, { link, problem: 'it is not UTF-8' });
      const content = bytes.toString('utf8');
      const parsed = file.endsWith('.json') ? parseJson(content) : parseMarkdown(content);
      push(parts, { link, ...(typeof parsed === 'string' ? { problem: parsed } : parsed) });
    } catch (error) {
      push(parts, { problem: errorCode(error) });
    }
  };
  const walk = async (parts: string[]) => {
    const entries = await readdir(join(base, '.kiro', 'agents', ...parts), { withFileTypes: true });
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const path = [...parts, entry.name];
      if (entry.isDirectory()) {
        if (path.length < MAX_DEPTH) await walk(path);
        continue;
      }
      const agent = /\.(json|md)$/.test(entry.name);
      const link = entry.isSymbolicLink();
      // In the home, people link their files: underpeel reads one, and never writes over it.
      if (agent && (home || !link)) await read(path, link);
      else if (link) push(path, { link: true, problem: 'it is a symbolic link' });
    }
  };
  try {
    // In a project, the repository is not trusted: no part of the path may be a link.
    if (!home) {
      for (const parts of [['.kiro'], ['.kiro', 'agents']]) {
        if ((await lstat(join(base, ...parts))).isSymbolicLink()) {
          push([], { name: '', shown: parts.join('/'), link: true, problem: 'it is a symbolic link' });
          return found;
        }
      }
    }
    await walk([]);
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code !== 'ENOENT' && code !== 'ENOTDIR') push([], { name: '', shown: show([]), problem: errorCode(error) });
  }
  return found;
}

/** The custom agents of the project, then those of the home. */
export async function listAgents(home: string, cwd: string): Promise<KiroAgent[]> {
  const project = resolve(cwd) === resolve(home) ? [] : await scan(cwd, false);
  return [...project, ...await scan(home, true)];
}

/** A `*` stays in one folder, `**` crosses folders, and `{a,b}` is one of them. */
function matcher(pattern: string): RegExp | null {
  // A pattern from a repository must not make the match run for a long time.
  if (pattern.length > 300 || pattern.split('*').length > 9) return null;
  const source = pattern.replace(/\*\*\/|\*\*|\*|\?|\{[^{}]*\}|[.+^$()|[\]\\{}]/g, token => {
    if (token === '**/') return '(?:[^/]*/)*';
    if (token === '**') return '.*';
    if (token === '*') return '[^/]*';
    if (token === '?') return '[^/]';
    if (token.length === 1) return `\\${token}`;
    return `(?:${token.slice(1, -1).split(',').map(one => one.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')).join('|')})`;
  });
  return new RegExp(`^${source}$`);
}

/**
 * True when one of the `skill://` entries names one of these files. A relative entry starts at the project: the
 * documentation of Kiro does not say it.
 */
export function loads(skills: string[], files: string[], home: string, cwd: string): boolean {
  return skills.some(skill => {
    const path = skill.slice('skill://'.length).replace(/^(~|\$HOME|\$\{HOME\})(?=\/)/, () => home);
    const pattern = matcher(isAbsolute(path) ? path : join(cwd, path));
    return pattern !== null && files.some(file => pattern.test(file));
  });
}
