import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { propsCommand } from '../src/commands/props.ts';
import { respond } from '../src/reply.ts';

const dir = mkdtempSync(join(tmpdir(), 'underpeel-props-'));
// The turn of the engine stays out of the cache of the person.
process.env['XDG_CACHE_HOME'] = dir;
after(() => rmSync(dir, { recursive: true, force: true }));
const log = join(dir, 'log');

const fill = (id?: string) => [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, ...(id ? { boundVariables: { color: { id } } } : {}) }];
const texts = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => (
  { id: `${prefix};${i}`, type: 'TEXT', name: 't', characters: `Label ${prefix} ${i} ${'é'.repeat(i % 7)}`, fills: fill(), style: { fontFamily: 'Inter', fontSize: i } }));
const column = (id: string, count: number) => ({ id, type: 'FRAME', name: `Column ${id}`, layoutMode: 'VERTICAL', children: texts(id, count) });
const NODES: Record<string, object> = {
  '1:1': { id: '1:1', type: 'INSTANCE', name: 'x', componentId: 'c:1', fills: fill('v:1'), styles: { fill: 's:1' } },
  '2:1': { id: '2:1', type: 'FRAME', name: 'Plain', fills: fill() },
  '10:1': { id: '10:1', type: 'FRAME', name: 'Big', layoutMode: 'VERTICAL', children: [column('3:1', 150), column('3:2', 150), column('3:3', 1)] },
  '3:1': column('3:1', 150),
  '14:1': { id: '14:1', type: 'FRAME', name: 'Free', absoluteBoundingBox: { x: 5, y: 5, width: 400, height: 900 }, children: [5, 300].map((y, i) => (
    { ...column(`15:${i}`, 150), absoluteBoundingBox: { x: 5, y, width: 100, height: 200 } })) },
  '12:1': { id: '12:1', type: 'COMPONENT_SET', name: 'Icon', componentPropertyDefinitions: { Name: { type: 'VARIANT' } }, children: Array.from({ length: 900 }, (_, i) => (
    { id: `13:${i}`, type: 'COMPONENT', name: `Name=icon ${i}`, absoluteBoundingBox: { x: i * 20, y: 0, width: 16, height: 16 } })) },
  '11:1': { id: '11:1', type: 'FRAME', name: 'Many', layoutMode: 'VERTICAL', children: Array.from({ length: 90 }, (_, i) => (
    { id: `8:${i}`, type: 'FRAME', name: 'Row', layoutMode: 'HORIZONTAL', children: [{ id: `9:${i}`, type: 'TEXT', name: 't', characters: `${i} ${'é'.repeat(100)}` }] })) },
  '4:1': { id: '4:1', type: 'FRAME', name: 'Card', effects: [], styles: { effect: '7:1' } },
  '4:2': { id: '4:2', type: 'FRAME', name: 'Far', effects: [], styles: { effect: '7:2' } },
  '4:3': { id: '4:3', type: 'FRAME', name: 'Night', fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, boundVariables: { color: { id: 'v:2' } } }] },
  '6:1': { id: '6:1', type: 'INSTANCE', name: 'Turned', rotation: Math.PI / 2, children: [{ id: 'I6:1;2:1', type: 'VECTOR', name: 'v', fills: fill(), layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED', absoluteBoundingBox: { x: 0, y: 0, width: 1, height: 12 } }] },
  'I6:1;2:1': { id: 'I6:1;2:1', type: 'VECTOR', name: 'v', fills: fill(), absoluteBoundingBox: { x: 0, y: 0, width: 1, height: 12 } },
  '7:1': { id: '7:1', type: 'RECTANGLE', effects: [{ type: 'DROP_SHADOW', color: { r: 0, g: 0, b: 0, a: 1 }, offset: { x: 0, y: 4 }, radius: 4, boundVariables: { color: { id: 'v:1' } } }] },
};
const engine = join(dir, 'engine');
writeFileSync(join(dir, 'engine.mjs'), `
import { appendFileSync } from 'node:fs';
const [command, , id, ...rest] = process.argv.slice(2);
appendFileSync(${JSON.stringify(log)}, [command, id ?? 'all', ...rest].join(' ') + '\\n');
const NODES = ${JSON.stringify(NODES)};
if (id === '--ids') {
  for (const nodeId of rest) console.log(JSON.stringify(NODES[nodeId] ? { nodeId, document: NODES[nodeId] } : { nodeId, error: 'not found' }));
} else {
const value = (r) => ({ r, g: r, b: r, a: 1 });
console.log(JSON.stringify(command === 'variables' ? {
  collections: [{ id: 'c', defaultModeId: 'l', modes: [{ modeId: 'l', name: 'Light' }, { modeId: 'd', name: 'Dark' }] },
    { id: 'p', defaultModeId: 'only', modes: [{ modeId: 'only', name: 'Value' }] }],
  variables: [{ id: 'v:1', name: 'Text/Default' },
    { id: 'v:2', name: 'Back', resolvedType: 'COLOR', variableCollectionId: 'c', valuesByMode: { l: { type: 'VARIABLE_ALIAS', id: 'v:3' }, d: value(1) } },
    { id: 'v:3', name: 'Black', resolvedType: 'COLOR', variableCollectionId: 'p', valuesByMode: { only: value(0) } }],
} : {
  document: NODES[id], components: { 'c:1': { name: 'Type=A', componentSetId: 'set' } }, componentSets: { set: { name: 'Button' } },
  styles: { 's:1': { name: 'Brand' }, '7:1': { name: 'Brand' }, '7:2': { name: 'Brand' } },
}));
}
`);
// Node does not start under the memory limit of the engine.
writeFileSync(engine, `#!/bin/sh\nulimit -S -v unlimited\nexec '${process.execPath}' '${join(dir, 'engine.mjs')}' "$@"\n`);
chmodSync(engine, 0o755);
process.env['UNDERPEEL_ENGINE'] = engine;

const ask = (...args: string[]) => respond(propsCommand, ['a.fig', ...args]);
const calls = () => {
  const all = readFileSync(log, 'utf8');
  writeFileSync(log, '');
  return all;
};

test('the names of components, styles and variables come from the engine', async () => {
  writeFileSync(log, '');
  assert.equal(await ask('1:1'), [
    '1:1: 1 line; spaces: underpeel measure a.fig 1:1 --all',
    '1:1 INSTANCE "Button" fill #000000 (Text/Default), fill style "Brand"',
    'variables used:', '  Text/Default', 'components used:', '  "Button"',
  ].join('\n'));
  assert.equal(calls(), 'nodes 1:1\nvariables 1:1\n');
});

test('a node without variables reads the file once', async () => {
  await ask('2:1');
  assert.equal(calls(), 'nodes 2:1\n');
});

test('rule 11: --json has the same data', async () => {
  assert.deepEqual(JSON.parse(await ask('1:1', '--json')), {
    id: '1:1',
    nodes: [{ id: '1:1', type: 'INSTANCE', name: 'Button', instance: true, attributes: ['fill #000000 (Text/Default), fill style "Brand"'], children: [] }],
    styles: [],
    variables: ['Text/Default'],
    components: [['Button', 1]],
  });
});

test('rule 11: an answer over the limit is a map, with one part for each child and the size of its answer', async () => {
  const map = await ask('10:1');
  assert.match(map, /^10:1: 305 lines; spaces: underpeel measure a\.fig 10:1 --all\nincomplete: the detail is \d+ bytes, over 16000\. Ask one part at a time: props a\.fig <id>\n10:1 FRAME "Big" column\n/);
  const part = /^\[3:1\] FRAME "Column 3:1": 151 lines, (\d+) bytes$/m.exec(map);
  assert.ok(part, map);
  assert.equal(Buffer.byteLength(`${await ask('3:1')}\n`), Number(part[1]));
  const json = JSON.parse(await ask('10:1', '--json')) as { incomplete: object; parts: { id: string }[] };
  assert.deepEqual(json.parts.map(p => p.id), ['3:1', '3:2', '3:3']);
  // A part asked alone does not know its place in the whole: the map says it.
  assert.match(await ask('14:1'), /^\[15:0\] FRAME "Column 15:0": .*\n\[15:1\] FRAME "Column 15:1" at 0 295: 151 lines/m);
  assert.deepEqual((JSON.parse(await ask('14:1', '--json')) as { parts: { at?: string }[] }).parts.map(p => p.at), [undefined, '0 295']);
});

test('the map of a large set has the properties, with the first options, and most of its room for the parts', async () => {
  assert.match(await ask('12:1'), /^incomplete: .*\nproperties:\n {2}Name: icon 0 \(default\) \| .* \| icon 19 \+880\n12:1 COMPONENT_SET/m);
  const json = JSON.parse(await ask('12:1', '--json')) as { contract: { definitions: object[] }; parts: object[] };
  assert.deepEqual({ ...json.contract.definitions[0], options: [] }, { name: 'Name', type: 'variant', default: 'icon 0', options: [], more: 880 });
  assert.ok(json.parts.length > 100, String(json.parts.length));
});

test('props needs a file and a node', async () => {
  await assert.rejects(respond(propsCommand, ['a.fig']), /props needs a file and a node/);
});

test('a style without values on the node is read once, and then every variable', async () => {
  writeFileSync(log, '');
  const text = await ask('4:1');
  assert.match(text, /^4:1 FRAME "Card" shadow 0 4 4 #000000 \(Text\/Default\), effect style "Brand"$/m);
  assert.equal(calls(), 'nodes 4:1\nnodes --ids 7:1\nvariables all\n');
  assert.match(await ask('4:2'), /^4:2 FRAME "Far" effect style "Brand" \(values not in the file\)$/m);
});

test('rule 11: the map has one line for each sibling, also for those that the detail joins', async () => {
  const map = await ask('11:1');
  assert.equal(map.match(/^\[8:\d+\] FRAME "Row": 2 lines, \d+ bytes$/gm)?.length, 90, map.slice(0, 600));
  const json = JSON.parse(await ask('11:1', '--json')) as { parts: { id: string }[] };
  assert.equal(json.parts.length, 90);
});

test('the mode comes from the values that the variables have in each mode, also through an alias', async () => {
  assert.match(await ask('4:3'), /^4:3 FRAME "Night" fill #ffffff \(Back\), colors match mode "Dark"$/m);
});

test('a child of a turned instance, asked alone, has its own sides', async () => {
  writeFileSync(log, '');
  assert.match(await ask('I6:1;2:1'), /^I6:1;2:1 VECTOR "v" w 12, h 1, fill #000000$/m);
  assert.equal(calls(), 'nodes I6:1;2:1\nnodes 6:1\n');
});
