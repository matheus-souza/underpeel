import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { UsageError } from '../src/command.ts';
import { tokensCommand } from '../src/commands/tokens.ts';
import type { DesignNode } from '../src/node.ts';
import { looseColors, pick, type Collection } from '../src/tokens.ts';

const dir = mkdtempSync(join(tmpdir(), 'underpeel-tokens-'));
// The turn of the engine stays out of the cache of the person.
process.env['XDG_CACHE_HOME'] = dir;
after(() => rmSync(dir, { recursive: true, force: true }));

const to = (id: string) => ({ type: 'VARIABLE_ALIAS', id });
const rgb = (c: number, a = 1) => ({ r: c, g: c, b: c, a });
const variable = (id: string, name: string, variableCollectionId: string, resolvedType: string, valuesByMode: object, codeSyntax = {}) =>
  ({ id, name, variableCollectionId, resolvedType, valuesByMode, codeSyntax });
const variables = {
  collections: [
    { id: 'theme', name: 'Theme', defaultModeId: 'l', modes: [{ modeId: 'l', name: 'Light' }, { modeId: 'd', name: 'Dark' }] },
    { id: 'base', name: 'Base', defaultModeId: 'b', modes: [{ modeId: 'b', name: 'Value' }] },
    { id: 'device', name: 'Device', defaultModeId: 'p', modes: [{ modeId: 't', name: 'Tablet' }, { modeId: 'p', name: 'Phone' }] },
    { id: 'empty', name: 'Empty', defaultModeId: 'e', modes: [{ modeId: 'e', name: 'Only' }] },
  ],
  variables: [
    variable('v:bg', 'bg/page', 'theme', 'COLOR', { l: to('v:white'), d: rgb(0, 0.5) }, { WEB: 'var(--bg)', iOS: 'Color.bg' }),
    variable('v:gap', 'gap', 'theme', 'FLOAT', { l: to('v:step'), d: to('v:step') }),
    variable('v:far', 'far', 'theme', 'COLOR', { l: to('library'), d: to('v:loop') }),
    variable('v:loop', 'loop', 'theme', 'COLOR', { l: to('v:loop'), d: to('v:far2') }),
    variable('v:far2', 'far2', 'theme', 'COLOR', { d: to('v:loop') }),
    variable('v:font', 'font\nfamily', 'theme', 'STRING', { l: 'Inter', d: 'A | B' }),
    variable('v:white', 'white', 'base', 'COLOR', { b: rgb(1) }),
    variable('v:step', 'step', 'device', 'FLOAT', { t: 24.004, p: 16 }),
    variable('v:on', 'on', 'device', 'BOOLEAN', { t: true, p: false }),
  ],
  missingVariables: ['library'],
};
const solid = (c: number, more = {}) => ({ type: 'SOLID', color: rgb(c), ...more });
const document = {
  id: '1:1', name: 'Card', type: 'FRAME', fills: [solid(1, { boundVariables: { color: to('v:bg') } })],
  boundVariables: { itemSpacing: to('v:gap') },
  children: [
    { id: '1:2', name: 'A', type: 'TEXT', fills: [solid(0)], styles: { fill: 's:1' }, characterStyleOverrides: [0, 2],
      styleOverrideTable: { 2: { fills: [solid(0.2)] }, 3: { fills: [solid(0.4)] } } },
    { id: '1:3', name: 'B', type: 'RECTANGLE', fills: [solid(0), solid(0.6, { visible: false })], strokes: [solid(0)],
      effects: [{ type: 'DROP_SHADOW', color: rgb(0, 0.25) }] },
    { id: '1:4', name: 'C', type: 'RECTANGLE', visible: false, fills: [solid(0.8)] },
    { id: '1:5', name: 'D', type: 'RECTANGLE', fills: [{ type: 'GRADIENT_LINEAR', opacity: 0.5,
      gradientStops: [{ color: rgb(1), position: 0 }, { color: rgb(1), position: 1, boundVariables: { color: to('v:bg') } }] }] },
  ],
};
const engine = join(dir, 'engine');
writeFileSync(engine, `#!/bin/sh\necho "$@" >> '${dir}/log'\ncat '${dir}'/"$1".json\n`);
chmodSync(engine, 0o755);
process.env['UNDERPEEL_ENGINE'] = engine;
const engineSays = (answer: object): void => writeFileSync(join(dir, 'variables.json'), JSON.stringify(answer));
engineSays(variables);
writeFileSync(join(dir, 'nodes.json'), JSON.stringify({ document, styles: { 's:1': { name: 'Ink' } } }));

const tokens = (...args: string[]): Promise<string> => tokensCommand.run(['a.fig', ...args]);

test('without a collection, it lists the collections with their modes and the number of variables', async () => {
  assert.deepEqual((await tokens()).split('\n'), [
    'a.fig: 4 collections, 9 variables. Ask one: underpeel tokens a.fig --collection "Theme"',
    'Theme: 4 color, 1 number, 1 string; modes Light (default) | Dark',
    'Base: 1 color; mode Value',
    'Device: 1 number, 1 boolean; modes Tablet | Phone (default)',
    'Empty: empty; mode Only',
  ]);
  assert.equal(await tokens('0:0'), await tokens());
  const json = JSON.parse(await tokens('--json')) as { collections: { variables: number }[] };
  assert.deepEqual(json.collections.map(c => c.variables), [6, 1, 2, 0]);
});

test('a collection has one line per variable: an alias shows its name and the final value, and nothing is left out', async () => {
  const lines = [
    'Theme: 6 variables; modes Light (default) | Dark',
    'bg/page: #ffffff (white) | #000000/0.5; web var(--bg); ios Color.bg',
    // The file does not say which mode of "Device" goes with "Light".
    'gap: 16 (step in Phone) in all modes',
    'far: points at a variable that is not in the file | the variables point at each other (loop)',
    'loop: the variables point at each other (loop) | the variables point at each other (far2)',
    'far2: no value | the variables point at each other (loop)',
    'font family: "Inter" | "A | B"',
  ];
  assert.deepEqual((await tokens('--collection', 'Theme')).split('\n'), lines);
  assert.deepEqual((await tokens('--collection', 'theme')).split('\n'), lines);
  assert.match(await tokens('--collection=Device'), /^step: 24 \| 16\non: true \| false$/m);
  const json = JSON.parse(await tokens('--collection=Theme', '--json')) as { tokens: { values: object[] }[] };
  assert.deepEqual(json.tokens[1]!.values, [
    { mode: 'Light', alias: 'step', aliasMode: 'Phone', value: 16 }, { mode: 'Dark', alias: 'step', aliasMode: 'Phone', value: 16 },
  ]);
});

test('with a node, it shows the variables that the node uses, and its colors without a variable', async () => {
  const used = {
    ...variables,
    variables: variables.variables.filter(v => ['v:bg', 'v:gap', 'v:white', 'v:step'].includes(v.id)),
  };
  engineSays(used);
  assert.deepEqual((await tokens('1:1')).split('\n'), [
    'Card [1:1]: 2 variables, 5 colors without a variable',
    '1 variable not in the file, as of a library: no name and no value',
    'Theme; modes Light (default) | Dark',
    '  bg/page: #ffffff (white) | #000000/0.5; web var(--bg); ios Color.bg',
    '  gap: 16 (step in Phone) in all modes',
    'colors without a variable',
    '  #000000 x2, first in 1:3',
    '  #000000 x1, style "Ink", first in 1:2',
    '  #333333 x1, first in 1:2',
    '  #000000/0.25 x1, first in 1:3',
    '  #ffffff/0.5 x1, first in 1:5',
  ]);
  assert.match(readFileSync(join(dir, 'log'), 'utf8'), /^variables a\.fig 1:1\nnodes a\.fig 1:1$/m);
  // Of one collection, the colors are not the question.
  assert.match(await tokens('1:1', '--collection=Theme'), /^Card \[1:1\]: 2 variables\n/);
  const json = JSON.parse(await tokens('1:1', '--json')) as { tokens: { name: string }[]; missing: string[]; colors: object[] };
  assert.deepEqual([json.tokens.map(t => t.name), json.missing, json.colors.length], [['bg/page', 'gap'], ['library'], 5]);
  engineSays(variables);
});

test('a file without variables says so, and a wrong question says what is right', async () => {
  engineSays({ variables: [], collections: [] });
  assert.match(await tokens(), /^a\.fig: no local variables\. With a node/);
  await assert.rejects(tokens('--collection=Theme'), /no collection "Theme"\. The collections: none/);
  engineSays({});
  await assert.rejects(tokens(), /the engine returned no variables/);
  engineSays(variables);
  await assert.rejects(tokens('--collection=Nope'), /no collection "Nope"\. The collections: "Theme", "Base", "Device", "Empty"/);
  await assert.rejects(tokens('--collection='), UsageError);
  await assert.rejects(tokensCommand.run([]), UsageError);
});

test('a chain of variables keeps the mode that was asked, and says which other mode it took', async () => {
  const mode = (modeId: string, name = modeId) => ({ modeId, name });
  engineSays({
    collections: [
      { id: 'theme', name: 'Theme', defaultModeId: 'l', modes: [mode('l', 'Light'), mode('d', 'Dark')] },
      { id: 'alias', name: 'Same', defaultModeId: 'a', modes: [mode('a', 'Value')] },
      { id: 'palette', name: 'Same', defaultModeId: 'pl', modes: [mode('pl', 'Light'), mode('pd', 'Dark')] },
      { id: 'device', name: 'Device', defaultModeId: 'ph', modes: [mode('ph', 'Phone'), mode('ta', 'Tablet')] },
    ],
    variables: [
      variable('t:1', 'page', 'theme', 'COLOR', { l: to('a:1'), d: to('a:1') }),
      variable('a:1', 'surface', 'alias', 'COLOR', { a: to('p:1') }),
      variable('p:1', 'paper', 'palette', 'COLOR', { pl: rgb(1), pd: rgb(0) }),
      variable('t:2', 'pad', 'theme', 'FLOAT', { l: to('d:1'), d: to('d:1') }),
      variable('d:1', 'space', 'device', 'FLOAT', { ph: to('a:2'), ta: 24 }),
      variable('a:2', 'base', 'alias', 'FLOAT', { a: 16 }),
      variable('t:3', 'odd', 'theme', 'FLOAT', { l: null, d: 1 }),
    ],
    _figlens: { extendedCollections: [{}] },
  });
  const note = '1 collection extends these with other values, which underpeel does not read: check them in Figma';
  assert.deepEqual((await tokens('--collection=Theme')).split('\n'), [
    'Theme: 3 variables; modes Light (default) | Dark', note,
    'page: #ffffff (surface in Light) | #000000 (surface in Dark)',
    'pad: 16 (space in Phone) in all modes',
    'odd: no value | 1',
  ]);
  const all = await tokens();
  assert.match(all, /^Same \[alias\]: 1 color, 1 number; mode Value\nSame \[palette\]: 1 color/m);
  assert.ok(all.endsWith(note));
  assert.equal((JSON.parse(await tokens('--json')) as { extended: number }).extended, 1);
  engineSays(variables);
});

test('two collections with one name need an id', () => {
  const same: Collection[] = [{ id: 'a', name: 'Size', modes: [] }, { id: 'b', name: 'Size', modes: [] }];
  assert.throws(() => pick(same, 'Size'), /2 collections have the name "Size": use an id: a, b/);
  assert.equal(pick(same, 'b'), same[1]);
});

test('a layer without paints has no color', () => {
  assert.deepEqual(looseColors({ id: '1', name: '', type: 'FRAME' } as DesignNode, {}), []);
});
