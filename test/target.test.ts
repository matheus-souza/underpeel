import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { auditCommand } from '../src/commands/audit.ts';
import { compareCommand } from '../src/commands/compare.ts';
import { findCommand } from '../src/commands/find.ts';
import { measureCommand } from '../src/commands/measure.ts';
import { propsCommand } from '../src/commands/props.ts';
import { renderCommand } from '../src/commands/render.ts';
import { reviewCommand } from '../src/commands/review.ts';
import { screensCommand } from '../src/commands/screens.ts';
import { treeCommand } from '../src/commands/tree.ts';
import type { Command } from '../src/command.ts';
import { respond } from '../src/reply.ts';
import { parseLink, target } from '../src/target.ts';
import { pathArgument } from '../src/text.ts';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'underpeel-target-')));
// The turn of the engine stays out of the cache of the person.
process.env['XDG_CACHE_HOME'] = root;
const start = process.cwd();
after(() => {
  process.chdir(start);
  rmSync(root, { recursive: true, force: true });
});
/** An engine that fails with its arguments, so that a test reads what reached it. */
const engine = join(root, 'engine');
writeFileSync(engine, '#!/bin/sh\necho "engine: $*" >&2\nexit 1\n');
chmodSync(engine, 0o755);
process.env['UNDERPEEL_ENGINE'] = engine;

mkdirSync(join(root, 'designs'));
writeFileSync(join(root, 'designs/My App.fig'), '');
writeFileSync(join(root, 'other.fig'), '');
symlinkSync(join(root, 'designs'), join(root, 'linked'));
const write = (config: object | null) => config === null ? rmSync(join(root, 'underpeel.json'), { force: true })
  : writeFileSync(join(root, 'underpeel.json'), JSON.stringify(config));
const FILES = { files: { Key1: 'designs/My App.fig', Br2: 'other.fig', Gone3: '../gone.fig' } };
write(FILES);
process.chdir(root);

const link = (key = 'Key1', node = '1-2') => `https://www.figma.com/design/${key}/Name?node-id=${node}`;
const APP = 'designs/My App.fig';

test('every form of a Figma link gives the key and the node', () => {
  const cases: [string, string, string | undefined, boolean?][] = [
    ['https://www.figma.com/design/Key1/Name?node-id=1-2', 'Key1', '1:2'],
    ['https://figma.com/design/Key1/Name?node-id=1-2', 'Key1', '1:2'],
    ['http://www.figma.com/design/Key1?node-id=1-2', 'Key1', '1:2'],
    ['www.figma.com/design/Key1/Name?node-id=1-2', 'Key1', '1:2'],
    ['figma.com/design/Key1/Name?node-id=1-2', 'Key1', '1:2'],
    ['https://www.figma.com/file/Key1/Name?node-id=1%3A2', 'Key1', '1:2'],
    ['https://www.figma.com/proto/Key1/Name?starting-point-node-id=9-9&node-id=1-2', 'Key1', '1:2'],
    ['https://www.figma.com/board/Key1/Name?node-id=1:2', 'Key1', '1:2'],
    ['https://www.figma.com/design/Key1/Name?node-id=1-2&t=abc-1', 'Key1', '1:2'],
    ['https://www.figma.com/design/Key1/Name?t=abc-1&node-id=1-2#frag', 'Key1', '1:2'],
    ['https://www.figma.com/design/Key1/Name?node-id=I1-2%3B3-4', 'Key1', 'I1:2;3:4'],
    ['https://www.figma.com/design/Key1/branch/Br2/Name?node-id=1-2', 'Br2', '1:2', true],
    ['https://www.figma.com/file/Key1/branch/Br2?node-id=1-2', 'Br2', '1:2', true],
    ['https://www.figma.com/design/Key1/Name', 'Key1', undefined],
  ];
  for (const [text, key, node, branch = false] of cases) {
    assert.deepEqual(parseLink(text), { key, branch, ...(node ? { node } : {}) }, text);
  }
});

test('what is not a link to a Figma file is an error', () => {
  for (const text of ['https://example.com/design/k?node-id=1-2', 'https://help.figma.com/design/k?node-id=1-2', 'https://figma.com.evil.org/design/k', 'http://']) {
    assert.throws(() => parseLink(text), /^Error: not a Figma link: /, text);
  }
  for (const text of ['https://figma.com/community/file', 'https://figma.com/design', 'https://figma.com/design/%20']) {
    assert.throws(() => parseLink(text), /not a link to a Figma file, as figma\.com\/design\/<key>/, text);
  }
  assert.throws(() => parseLink('figma.com/design/k?node-id=--out'), /the node-id of the link is not a node id/);
});

test('a link alone takes the .fig of underpeel.json, from the folder of that file', async () => {
  assert.deepEqual(await target([link()]), { file: APP, asked: [{ node: '1:2' }], rest: [], linked: true, link: 'https://www.figma.com/design/Key1/Name' });
  mkdirSync(join(root, 'deep'), { recursive: true });
  process.chdir(join(root, 'deep'));
  assert.equal((await target([link()])).file, `../${APP}`);
  process.chdir(root);
});

test('a link without an entry is an error with the line to add, and no .fig is picked', async () => {
  const cases: [object | null, string, RegExp][] = [
    [null, link('Zz9'), /^no \.fig for this Figma file: give the \.fig too, or create underpeel\.json with \{"files": \{"Zz9": "path\/to\/copy\.fig"\}\}$/],
    [{ scale: [4] }, link('Zz9'), /underpeel\.json: no \.fig for this Figma file: .*add "files": \{"Zz9": "path\/to\/copy\.fig"\}$/],
    [FILES, link('Zz9'), /underpeel\.json: no \.fig for this Figma file: .*add "Zz9": "path\/to\/copy\.fig" to "files"$/],
    [FILES, 'https://figma.com/design/Key1/branch/Zz9/n?node-id=1-2', /no \.fig for this Figma branch: .*add "Zz9":/],
  ];
  for (const [config, text, message] of cases) {
    write(config);
    await assert.rejects(target([text]), (e: Error) => message.test(e.message) && !e.message.includes('\n'), text);
  }
  write(FILES);
});

test('an entry for a .fig that is not there says where to save it', async () => {
  await assert.rejects(target([link('Gone3')]), /has .*gone\.fig for this link, and it is not there: save a local copy to that path$/);
});

test('a given file and a link: another entry is an error, the same file or no entry works as before', async () => {
  await assert.rejects(target(['other.fig', link()]),
    /underpeel\.json has .*designs\/My App\.fig for this link, not other\.fig: leave out the file, or fix "files"$/);
  for (const file of [APP, join(root, APP), 'linked/My App.fig']) assert.equal((await target([file, link()])).file, file);
  assert.equal((await target(['any.fig', link('Zz9')])).file, 'any.fig');
  // The file is the copy of another Figma file.
  for (const file of [APP, 'linked/My App.fig']) {
    await assert.rejects(target([file, link('Zz9')]), /has .*My App\.fig for "Key1", and the link is of "Zz9": give the \.fig of the link, or add "Zz9" to "files"$/);
  }
  assert.deepEqual(await target(['any.fig', '1:2']), { file: 'any.fig', asked: [{ node: '1:2' }], rest: [], linked: false });
});

test('all links of a call are of one Figma file', async () => {
  const options = { nodes: 'all', labels: true } as const;
  for (const args of [[link(), link('Br2')], [APP, `A=${link()}`, `B=${link('Zz9')}`], [link(), 'https://figma.com/design/Key1/branch/Br2?node-id=1-2']]) {
    await assert.rejects(target(args, options), /^Error: one call takes links of one Figma file: run one call for each$/);
  }
  assert.deepEqual(await target([`A=${link()}`, '3:4', `B=${link('Key1', '5-6')}`], options),
    { file: APP, asked: [{ node: '1:2', label: 'A' }, { node: '3:4' }, { node: '5:6', label: 'B' }], rest: [], linked: true, link: 'https://www.figma.com/design/Key1/Name' });
});

test('a node id alone says that a .fig is needed, and a link without node-id says that too', async () => {
  await assert.rejects(target(['1:2']), /^Error: a node id needs a \.fig: give the file before 1:2, or use a Figma link$/);
  await assert.rejects(target(['https://figma.com/design/Key1/n']), /^Error: the link has no node-id: /);
  assert.deepEqual(await target([]), { file: undefined, asked: [], rest: [], linked: false });
});

const run = (command: Command, ...args: string[]) => respond(command, args).then(String, (e: Error) => e.message);

test('every command that reads a .fig takes the link alone', async () => {
  writeFileSync(join(root, 'capture.png'), '');
  const cases: [Command, string[], string | RegExp][] = [
    [treeCommand, [link()], `figlens: engine: nodes ${APP} 1:2`],
    [treeCommand, ['figma.com/design/Key1/n'], `figlens: engine: tree ${APP} --depth 1 --json`],
    [findCommand, [link(), 'Footer'], `figlens: engine: search ${APP} Footer --node 1:2 --limit 10`],
    [findCommand, ['figma.com/design/Key1/n', 'Footer'], `figlens: engine: search ${APP} Footer --limit 10`],
    [screensCommand, [link(), `B=${link('Key1', '3-4')}`], `figlens: engine: nodes ${APP} --ids 1:2 3:4`],
    [compareCommand, [link(), link('Key1', '3-4')], `figlens: engine: nodes ${APP} --ids 1:2 3:4`],
    [measureCommand, [link()], `figlens: engine: nodes ${APP} 1:2`],
    [propsCommand, [link()], `figlens: engine: nodes ${APP} 1:2`],
    [auditCommand, [link()], `figlens: engine: nodes ${APP} 1:2`],
    [renderCommand, [link(), 'o.png'], `figlens: engine: export ${APP} 1:2 o.png`],
    [reviewCommand, [link(), 'capture.png'], `figlens: engine: compare-image ${APP} 1:2 capture.png --limit 5`],
  ];
  for (const [command, args, sent] of cases) assert.equal(await run(command, ...args), sent, args.join(' '));
});

test('--config gives the files too', async () => {
  writeFileSync(join(root, 'ci.json'), JSON.stringify({ files: { Zz9: 'other.fig' } }));
  assert.equal(await run(auditCommand, link('Zz9'), '--config', 'ci.json'), 'figlens: engine: nodes other.fig 1:2');
});

test('a suggested command quotes a path that a shell would split', () => {
  assert.equal(pathArgument('designs/app.fig'), 'designs/app.fig');
  assert.equal(pathArgument(APP), `'${APP}'`);
  assert.equal(pathArgument('a (b) $x.fig'), "'a (b) $x.fig'");
  assert.equal(pathArgument("Ana's  `app`.fig"), "'Ana'\\''s  `app`.fig'");
  for (const path of ['~x.fig', '=x.fig', 'a^b.fig']) assert.equal(pathArgument(path), `'${path}'`);
});

const NOT_A_NODE = /^not a node: give an id as 12:34, or a link as https:\/\/www\.figma\.com\/design\/<key>\/\.\.\.\?node-id=1-2: /;
const BAD = ['figma://design/Zz9/n?node-id=175-4454', 'https:/www.figma.com/design/Zz9/n?node-id=175-4454',
  '//www.figma.com/design/Zz9/n?node-id=175-4454', '@https://www.figma.com/design/Zz9/n?node-id=175-4454', 'design/Zz9?node-id=1-2', 'Footer'];

test('a node is an id or a link that underpeel reads: nothing else reaches the engine', async () => {
  for (const text of BAD) {
    for (const command of [measureCommand, propsCommand, auditCommand, treeCommand]) assert.match(await run(command, APP, text), NOT_A_NODE, text);
    assert.match(await run(renderCommand, APP, text, 'o.png'), NOT_A_NODE, text);
  }
});

test('a broken link never becomes a label and an id', async () => {
  for (const text of [...BAD.slice(0, 5), 'figma://design/Zz9/n?node-id=1-2&t=3-4']) {
    assert.match(await run(screensCommand, APP, text), /^a node is an id or a Figma link, with an optional label/, text);
    assert.match(await run(screensCommand, APP, `A=${text}`), /^a node is an id or a Figma link/, text);
  }
});

test('a command without labels says that it takes none', async () => {
  for (const text of [`Footer=${link('Zz9')}`, 'Footer=1:2']) {
    assert.match(await run(measureCommand, APP, text), /^this command takes no label: give the node alone: Footer=/, text);
  }
});

test('the other forms of a Figma link give the key too', () => {
  const cases: [string, string | undefined][] = [
    ['https://www.figma.com/slides/Key1/Name?node-id=1-2', 'Key1'],
    ['https://www.figma.com/make/Key1/Name?node-id=1-2', 'Key1'],
    ['https://www.figma.com/community/file/1234/Name?node-id=1-2', '1234'],
    ['https://embed.figma.com/design/Key1/Name?node-id=1-2&embed-host=x', 'Key1'],
    [`https://embed.figma.com/?embed-host=x&url=${encodeURIComponent(link())}`, 'Key1'],
    [`https://www.figma.com/embed?embed_host=x&url=${encodeURIComponent(link())}`, 'Key1'],
    ['https://www.figma.com/deck/Key1/Name?node-id=1-2', undefined],
    ['https://embed.figma.com/?url=https%3A%2F%2Fexample.com&node-id=1-2', undefined],
  ];
  for (const [text, key] of cases) assert.deepEqual(parseLink(text), { ...(key ? { key } : {}), branch: false, node: '1:2' }, text);
});

test('an unknown form with a .fig works as before without files, and is an error with files', async () => {
  const unknown = 'https://www.figma.com/deck/Key1/Name?node-id=1-2';
  await assert.rejects(target([APP, unknown]), /underpeel\.json has "files", and this link does not say which Figma file it is: copy the link as figma\.com\/design\/<key>\/\.\.\.: https:/);
  await assert.rejects(target([APP, link(), unknown], { nodes: 'all', labels: true }), /does not say which Figma file/);
  for (const config of [{ scale: [4] }, null]) {
    write(config);
    assert.deepEqual(await target([APP, unknown]), { file: APP, asked: [{ node: '1:2' }], rest: [], linked: false });
    await assert.rejects(target([unknown]), /^Error: not a link to a Figma file, as figma\.com\/design\/<key>\/\.\.\.: https:/);
  }
  write(FILES);
});

test('--config without files still uses the files of the nearest underpeel.json', async () => {
  writeFileSync(join(root, 'scale.json'), '{"scale": [4]}');
  assert.equal(await run(auditCommand, link(), '--config', 'scale.json'), `figlens: engine: nodes ${APP} 1:2`);
  assert.match(await run(auditCommand, 'other.fig', link(), '--config', 'scale.json'), /for this link, not other\.fig/);
});

test('a folder in place of the .fig says so', async () => {
  write({ files: { Key1: 'designs' } });
  await assert.rejects(target([link()]), /has .*designs for this link, and it is a folder: give the path of the \.fig in "files"$/);
  write(FILES);
  await assert.rejects(target(['designs', '1:2']), /^Error: designs is a folder: give the \.fig$/);
});

test('a path in an error message stays on one line', async () => {
  write({ files: { Key1: 'a\nb.fig' } });
  for (const args of [[link()], ['other.fig', link()], ['other\n.fig', link('Zz9'), link()]]) {
    await assert.rejects(target(args, { nodes: 'all' }), (e: Error) => !e.message.includes('\n'), args.join(' '));
  }
  write(FILES);
});
