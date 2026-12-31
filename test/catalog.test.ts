import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { treeCommand } from '../src/commands/tree.ts';
import { respond } from '../src/reply.ts';

const dir = mkdtempSync(join(tmpdir(), 'underpeel-catalog-'));
// The turn of the engine stays out of the cache of the person.
process.env['XDG_CACHE_HOME'] = dir;
after(() => rmSync(dir, { recursive: true, force: true }));

const component = (id: string, name: string, children: object[] = []) => ({ id, type: 'COMPONENT', name, children });
const icons = { id: '3:0', type: 'CANVAS', name: 'Icons', children: Array.from({ length: 41 }, (_, i) => component(`3:${i + 1}`, `Icon ${i}`)) };
const buttons = { id: '1:0', type: 'CANVAS', name: 'Buttons', children: [
  { id: '1:1', type: 'SECTION', name: 'Main', children: [
    { id: '1:2', type: 'COMPONENT_SET', name: 'Button', children: [component('1:3', 'Size=Big, State=On'), component('1:4', 'Size=Small, State=On')] },
    component('1:5', 'Card\nTwo', [component('1:6', 'Inner')]),
    { id: '1:7', type: 'INSTANCE', name: 'Button', children: [{ id: 'I1:7;1:1', type: 'FRAME', name: 'Inside' }] },
  ] },
  { id: '1:8', type: 'COMPONENT_SET', name: 'Card\nTwo', children: [component('1:9', 'Loose')] },
] };
const DOCUMENT = { id: '0:0', type: 'DOCUMENT', name: 'Document', children: [
  buttons, icons, { id: '4:0', type: 'CANVAS', name: 'Notes', children: [{ id: '4:1', type: 'SECTION', name: 'Old', visible: false, children: [component('4:2', 'Draft')] }] },
  { id: '0:2', type: 'CANVAS', name: 'Internal Only Canvas', visible: false, children: [component('9:1', 'Copy')] },
] };
const engine = join(dir, 'engine'), log = join(dir, 'log');
writeFileSync(join(dir, 'engine.mjs'), `
import { appendFileSync } from 'node:fs';
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(log)}, args.join(' ') + '\\n');
const document = ${JSON.stringify(DOCUMENT)};
const find = node => node.id === args[2] ? node : (node.children ?? []).map(find).find(Boolean);
const found = args[2].startsWith('--') ? document : find(document);
console.log(JSON.stringify(args[0] === 'nodes' ? { document: found } : found));
`);
writeFileSync(engine, `#!/bin/sh\nexec "${process.execPath}" "${join(dir, 'engine.mjs')}" "$@"\n`);
chmodSync(engine, 0o755);
process.env['UNDERPEEL_ENGINE'] = engine;
// This engine is a Node.js, which takes more address space than the real one.
process.env['UNDERPEEL_MEMORY'] = '100000';
const tree = (...args: string[]) => respond(treeCommand, ['a.fig', ...args, '--components']);

test('without a node, each page has its components, a set is one line, and a page with many has its number', async () => {
  const whole = [
    'a.fig: 46 components in 3 pages. Ask one: underpeel props a.fig <id>',
    '1:0 CANVAS Buttons',
    '  1:2 Button: 2 variants by Size, State',
    '  1:5 Card Two',
    '  1:6 Inner',
    '  1:8 Card Two: 1 variant',
    '3:0 CANVAS Icons: 41, list them: underpeel tree a.fig 3:0 --components',
    '4:0 CANVAS Notes',
    '  4:2 Draft (hidden)',
  ].join('\n');
  assert.equal(await tree(), whole);
  assert.equal(await tree('0:0'), whole);
  const { total, pages } = JSON.parse(await tree('--json')) as { total: number; pages: { count: number; components?: object[] }[] };
  assert.deepEqual([total, pages.map(p => p.count), pages[1]!.components], [46, [4, 41, 1], undefined]);
  assert.deepEqual(pages[0]!.components![0], { id: '1:2', name: 'Button', variants: 2, by: ['Size', 'State'] });
});

test('with a node, only its components, and all of them', async () => {
  const page = (await tree('3:0')).split('\n');
  assert.deepEqual([page.length, page[0], page[1]], [42, 'Icons [3:0]: 41 components', '3:1 Icon 0']);
  assert.match(readFileSync(log, 'utf8').trimEnd().split('\n').at(-1)!, /^tree a\.fig 3:0 --depth 60 --json$/);
  assert.equal(await tree('1:2'), 'Button [1:2]: 1 component\n1:2 Button: 2 variants by Size, State');
  // The engine has no tree of a layer inside an instance.
  assert.equal(await tree('I1:7;1:1'), 'Inside [I1:7;1:1]: 0 components');
  assert.deepEqual(JSON.parse(await tree('4:0', '--json')), { id: '4:0', name: 'Notes', components: [{ id: '4:2', name: 'Draft', hidden: true }] });
  assert.deepEqual(JSON.parse(await tree('1:8', '--json')), { id: '1:8', name: 'Card\nTwo', components: [{ id: '1:8', name: 'Card\nTwo', variants: 1 }] });
});

test('--components takes no --depth', async () => {
  await assert.rejects(tree('1:0', '--depth', '2'), /--components takes no --depth/);
});
