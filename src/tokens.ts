/** The variables of a file with their value in each mode, and the colors that have none. Pure: no file or process. */
import { isHidden } from './measure.ts';
import type { Color, DesignNode, Paint } from './node.ts';
import { color } from './props.ts';
import { oneLine, quote } from './text.ts';

export type RawValue = number | string | boolean | Partial<Color> | { alias: string };

export interface Mode { id: string; name: string; default: boolean }
export interface Collection { id: string; name: string; modes: Mode[] }
export interface Token {
  id: string;
  name: string;
  type: string;
  collection: string;
  /** The name of the variable in code, by platform, as the design declares it. */
  code: Record<string, string>;
  /** By mode id. */
  values: Record<string, RawValue>;
}
export interface TokenFile {
  collections: Collection[];
  tokens: Token[];
  /** The ids that something uses and the file does not have, as of a library. */
  missing: string[];
  /** How many collections extend one of these with values of their own, which the engine does not read. */
  extended: number;
}

/** The value of a token in one mode of its collection. */
export interface ModeValue {
  mode: string;
  /** Absent when the file has none: `why` says the reason. */
  value?: string | number | boolean;
  /** The variable that this one points at. */
  alias?: string;
  /** The mode taken in another collection that has more than one: which one applies depends on the screen. */
  aliasMode?: string;
  why?: string;
}
export interface Resolved { name: string; type: string; code?: Record<string, string>; values: ModeValue[] }
export interface Group { collection: Collection; tokens: Resolved[] }
export interface LooseColor { color: string; count: number; /** The first node that has it. */ node: string; style?: string }

const num = (n: number): number => Math.round(n * 100) / 100 + 0;
const count = (n: number, thing: string): string => `${n} ${thing}${n === 1 ? '' : 's'}`;

function plain(value: Exclude<RawValue, { alias: string }>): string | number | boolean {
  if (typeof value === 'number') return num(value);
  return typeof value === 'object' ? color(value) : value;
}

/** Follows the aliases of a token to its value in `mode`. */
function follow(token: Token, mode: Mode, tokens: Map<string, Token>, collections: Map<string, Collection>): ModeValue {
  const asked = mode.name;
  const result: ModeValue = { mode: asked };
  const seen = new Set<string>();
  let at = token, value = token.values[mode.id];
  while (typeof value === 'object' && 'alias' in value) {
    seen.add(at.id);
    const next = tokens.get(value.alias);
    if (!next) return { ...result, why: 'points at a variable that is not in the file' };
    result.alias ??= next.name;
    if (seen.has(next.id)) return { ...result, why: 'the variables point at each other' };
    if (next.collection !== at.collection) {
      // The file does not tie the modes of two collections. The one with the same name is the likely one.
      const modes = collections.get(next.collection)?.modes ?? [];
      const picked = modes.find(m => m.name === asked) ?? modes.find(m => m.default) ?? modes[0];
      // The first one that is not of the same name is what makes the value uncertain.
      if (modes.length > 1 && (result.aliasMode ?? asked) === asked) result.aliasMode = picked!.name;
      mode = picked ?? mode;
    }
    at = next;
    value = next.values[mode.id];
  }
  return value === undefined ? { ...result, why: 'no value' } : { ...result, value: plain(value) };
}

/** The tokens of each collection, with their values. `only` limits them to these ids. */
export function resolve(file: TokenFile, only?: Set<string>): Group[] {
  const tokens = new Map(file.tokens.map(t => [t.id, t]));
  const collections = new Map(file.collections.map(c => [c.id, c]));
  return file.collections.flatMap(collection => {
    const own = file.tokens.filter(t => t.collection === collection.id && (!only || only.has(t.id)));
    if (only && !own.length) return [];
    return [{
      collection,
      tokens: own.map(token => ({
        name: token.name, type: token.type,
        ...(Object.keys(token.code).length ? { code: token.code } : {}),
        values: collection.modes.map(mode => follow(token, mode, tokens, collections)),
      })),
    }];
  });
}

/** The collection of a name or an id. The error lists the names, so that the next call is right. */
export function pick(collections: Collection[], asked: string): Collection {
  const lower = asked.toLowerCase();
  const byName = collections.filter(c => c.name === asked);
  const found = collections.find(c => c.id === asked) ? collections.filter(c => c.id === asked)
    : byName.length ? byName : collections.filter(c => c.name.toLowerCase() === lower);
  if (found.length === 1) return found[0]!;
  const names = (found.length ? found : collections).map(c => found.length ? c.id : quote(c.name)).join(', ');
  throw new Error(found.length ? `${found.length} collections have the name ${quote(asked)}: use an id: ${names}`
    : `no collection ${quote(asked)}. The collections: ${names || 'none'}`);
}

const everyAlias = (value: unknown, into: Set<string>): void => {
  if (value === null || typeof value !== 'object') return;
  const { type, id } = value as { type?: unknown; id?: unknown };
  if (type === 'VARIABLE_ALIAS' && typeof id === 'string') into.add(id);
  for (const inside of Object.values(value)) everyAlias(inside, into);
};

/**
 * The variables that a node uses. The engine also gives those that they point at: one of these counts only when the
 * node uses it too.
 */
export function usedBy(node: DesignNode, file: TokenFile): Set<string> {
  const bound = new Set<string>();
  everyAlias(node, bound);
  const pointed = new Set(file.tokens.flatMap(t => Object.values(t.values))
    .flatMap(v => typeof v === 'object' && 'alias' in v ? [v.alias] : []));
  return new Set(file.tokens.map(t => t.id).filter(id => bound.has(id) || !pointed.has(id)));
}

/** The colors of the visible layers that no variable sets, the most used first. A style has its name on them. */
export function looseColors(root: DesignNode, styles: Record<string, { name: string }>): LooseColor[] {
  const found = new Map<string, LooseColor>();
  const see = (paints: Paint[] | undefined, node: string, styleId: string | undefined): void => {
    const style = styles[styleId ?? '']?.name;
    for (const paint of paints ?? []) {
      if (paint.visible === false) continue;
      const colors = paint.color ? [paint] : paint.gradientStops ?? [];
      for (const one of colors) {
        if (!one.color || (one as Paint).boundVariables?.color) continue;
        const text = color(one.color, paint.opacity);
        const key = JSON.stringify([text, style]);
        const known = found.get(key);
        if (known) known.count++;
        else found.set(key, { color: text, count: 1, node, ...(style !== undefined && { style }) });
      }
    }
  };
  const walk = (node: DesignNode): void => {
    if (isHidden(node)) return;
    const ids = node.styles ?? {};
    see(node.fills, node.id, ids['fill'] ?? ids['fills']);
    if (node.strokeWeight !== 0) see(node.strokes, node.id, ids['stroke'] ?? ids['strokes']);
    see(node.effects, node.id, ids['effect'] ?? ids['effects']);
    // Only the runs that some character uses.
    const runs = new Set(node.characterStyleOverrides ?? []);
    for (const [key, run] of Object.entries(node.styleOverrideTable ?? {})) {
      if (runs.has(Number(key))) see((run as { fills?: Paint[] }).fills, node.id, undefined);
    }
    node.children?.forEach(walk);
  };
  walk(root);
  return [...found.values()].sort((a, b) => b.count - a.count);
}

/** The name of a collection, with its id when another one has the same name. */
export const label = ({ id, name }: Collection, all: Collection[]): string =>
  all.filter(c => c.name === name).length > 1 ? `${oneLine(name)} [${id}]` : oneLine(name);

const extendedText = (extended: number): string[] => extended
  ? [`${count(extended, 'collection')} ${extended === 1 ? 'extends' : 'extend'} these with other values, which underpeel does not read: check them in Figma`] : [];

const modesText = ({ modes }: Collection): string =>
  `${modes.length === 1 ? 'mode' : 'modes'} ${modes.map(m => `${oneLine(m.name)}${m.default && modes.length > 1 ? ' (default)' : ''}`).join(' | ')}`;

function valueText({ value, alias, aliasMode, why }: ModeValue): string {
  const text = why ?? (typeof value === 'string' && !/^#[\da-f]{6}(\/[\d.]+)?$/.test(value) ? quote(value) : String(value));
  return `${text}${alias === undefined ? '' : ` (${oneLine(alias)}${aliasMode === undefined ? '' : ` in ${oneLine(aliasMode)}`})`}`;
}

/** `Name: value | value`, in the order of the modes. */
function tokenText({ name, code = {}, values }: Resolved): string {
  const all = values.map(valueText);
  const same = all.length > 1 && all.every(text => text === all[0]);
  const names = Object.entries(code).map(([platform, text]) => `; ${platform.toLowerCase()} ${oneLine(text)}`).join('');
  return `${oneLine(name)}: ${same ? `${all[0]} in all modes` : all.join(' | ')}${names}`;
}

/** The collections of the file, one for each line. */
export function formatCollections(file: string, { collections, tokens, extended }: TokenFile, command: string): string {
  if (!collections.length) return `${oneLine(file)}: no local variables. With a node, the variables of a library that it uses show too`;
  return [
    `${oneLine(file)}: ${count(collections.length, 'collection')}, ${count(tokens.length, 'variable')}. Ask one: ${command} --collection ${quote(collections[0]!.name)}`,
    ...collections.map(c => {
      const own = tokens.filter(t => t.collection === c.id);
      const types = [...new Set(own.map(t => t.type))].map(type => `${own.filter(t => t.type === type).length} ${type}`);
      return `${label(c, collections)}: ${types.join(', ') || 'empty'}; ${modesText(c)}`;
    }),
    ...extendedText(extended),
  ].join('\n');
}

export const formatCollection = ({ collection, tokens }: Group, extended: number): string => [
  `${oneLine(collection.name)}: ${count(tokens.length, 'variable')}; ${modesText(collection)}`,
  ...extendedText(extended),
  ...tokens.map(tokenText),
].join('\n');

/** The variables that a node uses, by collection, then its colors without a variable. */
export function formatUsed(node: { id: string; name: string }, groups: Group[], { missing, extended }: TokenFile, colors?: LooseColor[]): string {
  const total = groups.reduce((sum, g) => sum + g.tokens.length, 0);
  return [
    `${oneLine(node.name)} [${node.id}]: ${count(total, 'variable')}${colors ? `, ${count(colors.length, 'color')} without a variable` : ''}`,
    ...(missing.length ? [`${count(missing.length, 'variable')} not in the file, as of a library: no name and no value`] : []),
    ...extendedText(extended),
    ...groups.flatMap(g => [`${label(g.collection, groups.map(one => one.collection))}; ${modesText(g.collection)}`, ...g.tokens.map(t => `  ${tokenText(t)}`)]),
    ...(colors?.length ? ['colors without a variable', ...colors.map(c =>
      `  ${c.color} x${c.count}${c.style === undefined ? '' : `, style ${quote(c.style)}`}, first in ${c.node}`)] : []),
  ].join('\n');
}
