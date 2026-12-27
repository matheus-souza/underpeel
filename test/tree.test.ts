import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { after, test } from 'node:test';
import { treeCommand } from '../src/commands/tree.ts';
import { respond } from '../src/reply.ts';
import { useFakeEngine } from './fake-engine.ts';

const dir = useFakeEngine();
after(() => rmSync(dir, { recursive: true, force: true }));
const tree = (...args: string[]) => respond(treeCommand, ['a.fig', ...args]);
const name = (id: string) => `Column ${id}`;

test('without a node, tree lists the pages, without the internal ones', async () => {
  assert.equal(await tree(), 'a.fig: 1 page\n1:0 CANVAS Page');
  assert.equal(await tree('0:0'), 'a.fig: 1 page\n1:0 CANVAS Page');
  assert.deepEqual(JSON.parse(await tree('--json')), { pages: [{ id: '1:0', name: 'Page' }] });
});

test('with a node, tree lists the children with type, size and the nodes inside', async () => {
  assert.equal(await tree('1:0'), [
    'Page [1:0]: CANVAS, 307 nodes inside, 1 hidden left out',
    `2:1 FRAME ${name('2:1')} 100x2553, 150 inside`,
    `2:2 FRAME ${name('2:2')} 100x2553, 150 inside`,
    `2:3 FRAME ${name('2:3')} 100x54, 3 inside`,
    '2:5 TEXT Two lines 10x10, 0 inside',
  ].join('\n'));
});

test('--depth shows more levels, indented', async () => {
  const text = await tree('2:3', '--depth', '2');
  assert.match(text, /^Column 2:3 \[2:3\]: FRAME 100x54, 3 nodes inside\n2:3;0 TEXT Layer 0 é+ 90x10, 0 inside\n/);
  assert.match(await tree('1:0', '--depth=2'), /\n2:1 FRAME .+\n {2}2:1;0 TEXT /);
});

test('--json has the same fields, with the depth of each node', async () => {
  const reply = JSON.parse(await tree('2:3', '--json')) as { id: string; nodes: number; children: object[] };
  assert.deepEqual([reply.id, reply.nodes], ['2:3', 3]);
  assert.deepEqual(reply.children[0], { id: '2:3;0', type: 'TEXT', name: `Layer 0 ${'é'.repeat(60)}`, width: 90, height: 10, nodes: 0, depth: 1 });
});

test('a long tree comes in parts', async () => {
  assert.match(await tree('2:1'), /incomplete: lines 1 to \d+ of 150: add --from \d+$/);
});

test('tree needs a file, and --depth a positive number', async () => {
  await assert.rejects(respond(treeCommand, []), /tree needs a file/);
  await assert.rejects(tree('1:0', '--depth', '0'), /--depth takes/);
  await assert.rejects(tree('--depth', '2'), /--depth needs a node/);
});
