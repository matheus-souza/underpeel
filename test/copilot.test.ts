/** The calls that Copilot CLI made by instinct in a real test: each one works, or its error has the right call. */
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { compareCommand } from '../src/commands/compare.ts';
import { findCommand } from '../src/commands/find.ts';
import { measureCommand } from '../src/commands/measure.ts';
import type { Command } from '../src/command.ts';
import { stopEngines } from '../src/engine.ts';
import { createServer } from '../src/mcp.ts';
import { respond } from '../src/reply.ts';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'underpeel-copilot-')));
// The turn of the engine stays out of the cache of the person.
process.env['XDG_CACHE_HOME'] = root;
const start = process.cwd();
/** A section with three dialogs of one structure and one other screen, and an engine that reads them. */
const engine = join(root, 'engine');
writeFileSync(join(root, 'engine.mjs'), `
const box = (x, y, width, height) => ({ x, y, width, height });
const text = (id, characters, x, y) => ({ id, name: characters, type: 'TEXT', characters, absoluteBoundingBox: box(x, y, 100, 20) });
const dialog = (id, x, title) => ({ id, name: 'Frame ' + x, type: 'FRAME', layoutMode: 'VERTICAL', itemSpacing: 8,
  absoluteBoundingBox: box(x, 0, 768, 480),
  children: [text(id + '1', title, x, 0), text(id + '2', 'Accept', x, 30), text(id + '3', 'Cancel', x, 60), text(id + '4', 'Settings', x, 90), text(id + '5', 'Privacy', x, 120)] });
const section = { id: '227:17739', name: 'Examples', type: 'SECTION', absoluteBoundingBox: box(0, 0, 4000, 1000),
  children: [dialog('321:9427', 0, 'Cookies'), dialog('321:9718', 900, 'Cookies policy')] };
const page = { id: '1:1', name: 'Only notes', type: 'SECTION', children: [text('1:2', 'note', 0, 0)] };
// Two screens side by side in a frame without Auto Layout: a board, which holds screens as a section does.
const board = { id: '5:1', name: 'Board', type: 'FRAME', absoluteBoundingBox: box(0, 2000, 1700, 800),
  children: [dialog('5:2', 0, 'Left'), dialog('5:3', 900, 'Right')].map(d => ({ ...d, name: 'Screen ' + d.id,
    absoluteBoundingBox: box(d.absoluteBoundingBox.x, 2000, 768, 600) })) };
// What \`search\` gives: the ids from the document to the layer, and the snippet of the text.
const hit = (ids, name, type, words) => ({ ref: { nodeId: ids.at(-1) }, type, name,
  path: ['0:0', '9:9', ...ids].map(id => ({ id, name: id === '9:9' ? 'Dialog' : id === ids.at(-1) ? name : id })),
  matches: words ? [{ field: 'text', span: { start: words.indexOf('Cookie') }, snippet: { text: words, sourceStart: 0 } }] : [] });
const hits = [
  hit(['227:17739', '321:9427', 'I321:9429;1:1', 'I321:9429;1:2'], 'Button', 'TEXT', 'Reject Cookie policy'),
  hit(['227:17739', '321:9718', 'I321:9720;1:2'], 'Button', 'TEXT', 'Accept\\nCookie policy'),
  hit(['227:17739', '321:9427', 'I321:9429;1:3'], 'Button', 'TEXT', 'x'.repeat(200) + ' Cookie ' + 'y'.repeat(200)),
  hit(['5:1', '5:3', '5:31'], 'Cookie', 'TEXT'),
  hit(['227:17739'], 'Cookie section', 'SECTION'),
];
const outline = node => ({ id: node.id, name: node.name, type: node.type, ...(node.layoutMode ? { layoutMode: node.layoutMode } : {}),
  ...(node.absoluteBoundingBox ? { size: [node.absoluteBoundingBox.width, node.absoluteBoundingBox.height] } : {}),
  ...(node.children ? { children: node.children.map(outline) } : {}) });
const all = node => [node, ...(node.children ?? []).flatMap(all)];
const get = id => all(section).concat(all(page), all(board)).find(n => n.id === id.replaceAll('-', ':'));
const args = process.argv.slice(2);
if (args[0] === 'nodes' && args[2] === '--ids') for (const id of args.slice(3)) console.log(JSON.stringify({ document: get(id) }));
else if (args[0] === 'nodes') console.log(JSON.stringify({ document: get(args[2]) }));
else if (args[0] === 'search' && args[2] === 'Cookie') console.log(JSON.stringify({ results: hits }));
else if (args[0] === 'tree') console.log(JSON.stringify({ id: '0:0', children: [{ id: '9:9', name: 'Dialog', type: 'CANVAS',
  children: [outline(section), outline(board)] }] }));
else { console.error('engine: ' + args.join(' ')); process.exit(1); }
`);
// Node does not start under the memory limit of the engine.
writeFileSync(engine, `#!/bin/sh\nulimit -S -v unlimited\nexec '${process.execPath}' '${join(root, 'engine.mjs')}' "$@"\n`);
chmodSync(engine, 0o755);
process.env['UNDERPEEL_ENGINE'] = engine;
writeFileSync(join(root, 'app.fig'), '');
writeFileSync(join(root, 'underpeel.json'), '{"files": {"SdsKey1": "app.fig"}}');
process.chdir(root);

const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
const client = new Client({ name: 'test', version: '1.0.0' });
await createServer().connect(serverSide);
await client.connect(clientSide);
after(async () => {
  await client.close();
  process.chdir(start);
  rmSync(root, { recursive: true, force: true });
});

const FILE = 'https://www.figma.com/design/SdsKey1/App';
const link = (node: string) => `${FILE}?node-id=${node}`;
const SECTION = link('227-17739');

async function mcp(name: string, args: Record<string, unknown>): Promise<string> {
  const [first] = (await client.callTool({ name, arguments: args })).content;
  assert.ok(first?.type === 'text');
  return first.text;
}
const cli = (command: Command, ...args: string[]) => respond(command, args).then(String, (e: Error) => e.message);

test('1: tree with the link as "file" and the node works, and sends a section to screens', async () => {
  const output = await mcp('tree', { file: FILE, node: '227-17739', depth: 3 });
  assert.equal(output.split('\n')[0], `first: underpeel screens '${SECTION}'   (compares these screens and shows their texts: a tree does not)`);
  assert.match(output, /\nExamples \[227:17739\]: SECTION /);
});

test('2: tree with the link of a section as the node sends to screens, also with a .fig and in JSON', async () => {
  assert.match(await mcp('tree', { node: SECTION, depth: 3 }), /^first: underpeel screens 'https:/);
  assert.match(await mcp('tree', { file: 'app.fig', node: '227:17739' }), /^first: underpeel screens app\.fig 227:17739 /);
  assert.doesNotMatch(await mcp('tree', { file: 'app.fig', node: '321:9427' }), /first:/);
  assert.doesNotMatch(await mcp('tree', { file: 'app.fig', node: '1:1' }), /first:/);
});

test('3 and 4: find searches inside the node, with the link as "file" or as the node', async () => {
  const inside = 'figlens: engine: search app.fig Dialog --node 227:17739 --type COMPONENT,COMPONENT_SET --limit 20';
  assert.equal(await mcp('find', { file: FILE, node: '227-17739', query: 'Dialog', type: 'component', limit: 20 }), inside);
  assert.equal(await mcp('find', { node: SECTION, query: 'cookie', limit: 20 }), 'figlens: engine: search app.fig cookie --node 227:17739 --limit 20');
  assert.equal(await cli(findCommand, 'app.fig', 'cookie', '--node', '227-17739'), 'figlens: engine: search app.fig cookie --node 227:17739 --limit 10');
  assert.equal(await cli(findCommand, 'cookie', '--node', SECTION), 'figlens: engine: search app.fig cookie --node 227:17739 --limit 10');
  // The document is the whole file.
  assert.equal(await cli(findCommand, link('0-0'), 'cookie'), 'figlens: engine: search app.fig cookie --limit 10');
  assert.match(await cli(findCommand, 'cookie', '--node', '1:2'), /^a node id needs a \.fig/);
});

test('5 and 6: screens names the argument that it does not take, and ids without a file give the call', async () => {
  assert.match(await mcp('screens', { node: '227-17739', nodes: ['227:18235'] }), /unknown argument "node", did you mean "nodes"\?/);
  assert.match(await mcp('screens', { nodes: ['227:18235', '315:30280'] }), /call screens \{"file":"<\.fig path or Figma link>","nodes":\["227:18235","315:30280"\]\}/);
});

test('7 to 10: links, and a relative .fig as "file", work', async () => {
  const links = ['321-9427', '321-9718', '321-9427', '321-9718'].map(link);
  assert.match(await mcp('screens', { nodes: links }), /^321:9427, 321:9718, /);
  assert.match(await mcp('compare', { file: 'app.fig', base: '321:9427', others: ['321:9718'] }), /^base 321:9427 /);
  assert.match(await mcp('props', { file: 'app.fig', node: '321:9427' }), /spaces: underpeel measure app\.fig 321:9427 --all/);
  assert.match(await mcp('measure', { file: 'app.fig', node: '321:9427' }), /^321:9427|Frame 0/);
});

test('rule 5: with the file from a link, the next commands have the link and never the path', async () => {
  const screens = await mcp('screens', { nodes: [SECTION] });
  assert.ok(screens.endsWith(`\nnext: underpeel compare '${link('321-9427')}' 321:9718; `
    + `underpeel props '${link('321-9427')}'; underpeel measure '${link('321-9427')}' --all`), screens);
  const props = await mcp('props', { node: link('321-9427') });
  assert.ok(props.split('\n')[0]!.endsWith(`spaces: underpeel measure '${link('321-9427')}' --all`), props);
  assert.doesNotMatch(`${screens}\n${props}`, /app\.fig/);
});

test('a: compare with the link of a section before the ids gives the whole command', async () => {
  const said = await cli(compareCommand, SECTION, '321:9427', '321:9718');
  const command = `underpeel compare '${link('321-9427')}' 321:9718`;
  assert.equal(said, `the base is one screen, not a section. For the link as the file and 321:9427 as the base, run: ${command}`);
  assert.match(await cli(compareCommand, link('321-9427'), '321:9718'), /^base 321:9427 /);
  assert.match(await cli(compareCommand, SECTION, 'A=321:9427', 'B=321:9718'),
    /run: underpeel compare 'A=https:\/\/www\.figma\.com\/design\/SdsKey1\/App\?node-id=321-9427' B=321:9718$/);
});

test('a section as the base gives the base that screens suggests', async () => {
  const suggests = (command: string) => `the base is one screen, not a section. \`screens\` suggests the base 321:9427 (guess), run: underpeel compare ${command}`;
  assert.equal(await cli(compareCommand, SECTION, '321:9718'), suggests(`'${link('321-9427')}' 321:9718`));
  assert.equal(await cli(compareCommand, SECTION, '321:9427'), suggests(`'${link('321-9427')}' 321:9718`));
  assert.equal(await cli(compareCommand, 'app.fig', '227:17739', 'B=321:9718'), suggests('app.fig 321:9427 B=321:9718'));
  assert.equal(await mcp('compare', { file: FILE, base: '227:17739', others: ['321:9718'] }), suggests(`'${link('321-9427')}' 321:9718`));
  assert.equal(await cli(compareCommand, 'app.fig', '1:1', '321:9718'), 'the base is one screen, not a section: '
    + '`screens` finds no group with 321:9718. Choose the base with `underpeel screens app.fig 1:1`');
});

test('b: a link without node-id, or before the node of a command with one node, is the file', async () => {
  assert.match(await cli(compareCommand, FILE, '321:9427', '321:9718'), /^base 321:9427 /);
  assert.equal(await cli(measureCommand, SECTION, '321:9427'), await cli(measureCommand, 'app.fig', '321:9427'));
  assert.equal(await cli(measureCommand, FILE, '321:9427'), await cli(measureCommand, 'app.fig', '321:9427'));
});

test('the text of a search is never read as a node', async () => {
  assert.equal(await cli(findCommand, link('175-4454'), '9:41'), 'figlens: engine: search app.fig 9:41 --node 175:4454 --limit 10');
  assert.equal(await cli(findCommand, FILE, '9:41'), 'figlens: engine: search app.fig 9:41 --limit 10');
  assert.equal(await cli(findCommand, 'app.fig', '9:41', '--node', '1:2'), 'figlens: engine: search app.fig 9:41 --node 1:2 --limit 10');
  assert.equal(await mcp('find', { node: FILE, query: 'Cookies' }), 'figlens: engine: search app.fig Cookies --limit 10');
  assert.equal(await mcp('find', { file: FILE, query: '9:41' }), 'figlens: engine: search app.fig 9:41 --limit 10');
});

test('compare with a section suggests the base of screens, when the link is not the base', async () => {
  const suggested = `underpeel compare '${link('321-9427')}' 321:9718`;
  const expected = `the base is one screen, not a section. \`screens\` suggests the base 321:9427 (guess), run: ${suggested}`;
  assert.equal(await cli(compareCommand, FILE, '227:17739', '321:9718', '321:9427'), expected);
  assert.equal(await mcp('compare', { base: SECTION, others: ['321:9718', '321:9427'] }), expected);
});

test('a section and a node of no group say so, and no base is suggested', async () => {
  assert.equal(await cli(compareCommand, 'app.fig', '227:17739', '5:2'), 'the base is one screen, not a section: '
    + '`screens` finds no group with 5:2. Choose the base with `underpeel screens app.fig 227:17739`');
});

test('without "file", the link of any node gives the file, and no argument moves', async () => {
  const [one, two] = [link('321-9427'), link('321-9718')];
  for (const base of ['321:9427', '321-9427', 'A=321:9427']) {
    assert.match(await mcp('compare', { base, others: [two] }), /^base 321:9427 /, base);
  }
  assert.match(await mcp('compare', { base: 'other.fig', others: [one, two] }), /other\.fig/);
  assert.doesNotMatch(await mcp('compare', { base: 'other.fig', others: [one, two] }), /^base/);
  assert.match(await mcp('screens', { nodes: ['321:9427', two] }), /^321:9427, 321:9718: /);
  assert.match(await mcp('compare', { base: 'A=321:9427', others: ['321:9718'] }), /^a node id needs a \.fig: call compare /);
});

test('find shows the text that matched, and the screen that holds each result, once', async () => {
  const output = await mcp('find', { file: 'app.fig', query: 'Cookie' });
  assert.equal(output, [
    'in 321:9427 768x480 (Dialog > 227:17739)',
    '  I321:9429;1:2 TEXT Button "Reject Cookie policy" (I321:9429;1:1)',
    `  I321:9429;1:3 TEXT Button "…${'x'.repeat(29)} Cookie ${'y'.repeat(43)}…"`,
    'I321:9720;1:2 TEXT Button "Accept Cookie policy" (Dialog > 227:17739 > 321:9718) in 321:9718',
    '5:31 TEXT Cookie (Dialog > 5:1 > 5:3) in 5:3',
    '227:17739 SECTION Cookie section (Dialog)',
  ].join('\n'));
  const json = JSON.parse(await cli(findCommand, 'app.fig', 'Cookie', '--json')) as { results: { screen?: string; text?: string }[] };
  assert.deepEqual(json.results.map(r => r.screen), ['321:9427', '321:9718', '321:9427', '5:3', undefined]);
  assert.equal(json.results[0]!.text, 'Reject Cookie policy');
});

test('tree of a section says the text that tells each screen apart', async () => {
  const output = await mcp('tree', { file: 'app.fig', node: '227:17739' });
  assert.match(output, /\n321:9427 FRAME Frame 0 768x480, 5 inside, text "Cookies"\n321:9718 FRAME Frame 900 768x480, 5 inside, text "Cookies policy"$/);
});

test('screens with the link of a node as "file" takes one name as its label', async () => {
  const file = link('321-9427');
  assert.match(await mcp('screens', { file, nodes: ['Cookie screens'] }), /^321:9427 "Cookie screens": 1 screen/);
  assert.equal(await mcp('screens', { file, nodes: ['Cookie', 'Login'] }),
    `not a node: "Cookie", "Login". For the node of the link, call screens {"file":"${file}"}, or give ids or links in "nodes"`);
});

test('a platform without profiles says to leave it out', async () => {
  assert.match(await mcp('measure', { file: 'app.fig', node: '321:9427', platform: 'web' }),
    /underpeel\.json: no "profiles"\. Add .*leave out platform/);
  rmSync(join(root, 'underpeel.json'));
  assert.equal(await mcp('measure', { file: 'app.fig', node: '321:9427', platform: 'web' }),
    'no underpeel.json in this folder or above, so no "profiles": leave out platform');
  writeFileSync(join(root, 'underpeel.json'), '{"files": {"SdsKey1": "app.fig"}}');
});

test('an empty search as JSON says the node that it searched', async () => {
  writeFileSync(join(root, 'none'), '#!/bin/sh\necho \'{"results": []}\'\n');
  chmodSync(join(root, 'none'), 0o755);
  process.env['UNDERPEEL_ENGINE'] = join(root, 'none');
  const reply = await cli(findCommand, SECTION, 'zzz', '--json');
  process.env['UNDERPEEL_ENGINE'] = engine;
  assert.equal((JSON.parse(reply) as { node?: string }).node, '227:17739');
});

/** An engine that answers `search` with one hit, and does `rest` for every other command. */
function searchThen(name: string, words: string, at: number, rest: string): void {
  const reply = { results: [{ ref: { nodeId: '1:2' }, type: 'TEXT', name: 'Button',
    path: ['0:0', '9:9', '227:17739', '1:2'].map(id => ({ id, name: id })),
    matches: [{ field: 'text', span: { start: at }, snippet: { text: words, sourceStart: 0 } }] }] };
  writeFileSync(join(root, `${name}.json`), JSON.stringify(reply));
  writeFileSync(join(root, name), `#!/bin/sh\n[ "$1" = search ] && exec cat '${join(root, `${name}.json`)}'\n${rest}\n`);
  chmodSync(join(root, name), 0o755);
  process.env['UNDERPEEL_ENGINE'] = join(root, name);
}

test('find keeps its results when the read of the screens fails, and warns in one line', async () => {
  searchThen('broken', 'Cookie', 0, "printf 'no\\nmemory\\n' >&2; exit 1");
  const text = await mcp('find', { file: 'app.fig', query: 'Cookie' });
  const json = JSON.parse(await cli(findCommand, 'app.fig', 'Cookie', '--json')) as { warning?: string; results: object[] };
  process.env['UNDERPEEL_ENGINE'] = engine;
  assert.equal(text, 'warning: the screens of the results are not said: figlens: no memory\n1:2 TEXT Button "Cookie" (9:9 > 227:17739)');
  assert.equal(json.warning, 'the screens of the results are not said: figlens: no memory');
  assert.equal(json.results.length, 1);
});

test('find that is cancelled while it reads the screens is an error', async () => {
  const mark = join(root, 'reading');
  searchThen('slow', 'Cookie', 0, `: > '${mark}'; exec sleep 30`);
  const running = respond(findCommand, ['app.fig', 'Cookie']);
  while (!existsSync(mark)) await new Promise(done => setTimeout(done, 20));
  stopEngines();
  await assert.rejects(running, /cancelled/);
  process.env['UNDERPEEL_ENGINE'] = engine;
});

test('the snippet of a text never cuts an emoji in half', async () => {
  const words = `x${'🍪'.repeat(40)} Cookie ${'🍪'.repeat(40)}`;
  searchThen('emoji', words, words.indexOf('Cookie'), "echo '{}'");
  const output = await cli(findCommand, 'app.fig', 'Cookie');
  process.env['UNDERPEEL_ENGINE'] = engine;
  assert.match(output, /"…🍪+ Cookie 🍪+…"/u);
  assert.doesNotMatch(output, /\\ud[0-9a-f]{3}|\p{Surrogate}/u);
});

test('screens never takes a wrong id for the label of the node of "file"', async () => {
  const file = link('321-9427');
  for (const value of ['227;17739', '227.17739', '227/17739', '#227:17739', 'Cookie=', 'A=227;17739', '321:9427,321:9718', 'app.fig', '',
    'node 227;17739', 'Home.FIG']) {
    assert.doesNotMatch(await mcp('screens', { file, nodes: [value] }), /^321:9427/, value);
  }
  assert.match(await mcp('screens', { file, nodes: ['Step 2 - empty'] }), /^321:9427 "Step 2 - empty": /);
});
