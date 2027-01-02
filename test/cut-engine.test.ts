import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { chmodSync, closeSync, existsSync, linkSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { after, afterEach, beforeEach, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { treeCommand } from '../src/commands/tree.ts';
import { findCommand } from '../src/commands/find.ts';
import { removeCuts, sweepCuts } from '../src/cuts.ts';
import { NATIVE, nativeCut } from '../src/fig/entry.ts';
import { Cancelled, compareImage, findNodes, listPages, readGapVariables, readNode, readNodesAndNames, readOutline, readTokens, readVariables, renderNode, stopEngines } from '../src/engine.ts';
import { acquire, orphanIn } from '../src/lock.ts';
import { canvasBytes, encode, entry, node, writeFig } from './fig-fixture.ts';

// The real path, which the engine gets: on macOS the temporary folder is behind a link.
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'underpeel-cuts-test-')));
/** The folders of the cuts, apart from those of the other tests. */
const temp = join(dir, 'tmp');
mkdirSync(temp);
// A saved answer calls no engine, and these tests count the calls.
Object.assign(process.env, { XDG_CACHE_HOME: dir, TMPDIR: temp, UNDERPEEL_CACHE: 'off' });
// These tests stop and delay the program in Node. The Rust one has its own tests at the end.
process.env['UNDERPEEL_CUT'] = 'node';
const inherited = { ...process.env };
/** A server that a failed test leaves open keeps this file running with no end. */
const servers: ChildProcess[] = [];
after(() => {
  for (const server of servers) server.kill('SIGKILL');
  rmSync(dir, { recursive: true, force: true });
});

/** A canvas.fig large enough to be worth a cut. */
const PADDING = Buffer.alloc(800_000);
const nodes = [node('0:0', 'DOCUMENT'), node('0:1', 'CANVAS', '0:0'), node('1:1', 'FRAME', '0:1'), node('2:1', 'FRAME', '0:1')];
const fig = (name: string, message = encode({ nodeChanges: nodes }), padding = PADDING): string =>
  writeFig(join(dir, name), [entry('canvas.fig', canvasBytes(message, { extra: [padding] }))]);
const file = fig('design.fig');

const log = join(dir, 'engine.log');
const REPLY = `'{"document":{"id":"1:1","name":"A","type":"FRAME"}}'`;
/** An engine that writes the command and the file of each call, and then runs `body`, with the file as `$2`. */
function engine(body = `echo ${REPLY}`): void {
  const path = join(dir, 'engine');
  writeFileSync(path, `#!/bin/sh\nprintf '%s %s\\n' "$1" "$2" >> '${log}'\n${body}\n`);
  chmodSync(path, 0o755);
  process.env['UNDERPEEL_ENGINE'] = path;
}

/** The files that the engine read, since the start of the test. */
const read = (): string[] => existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map(line => line.slice(line.indexOf(' ') + 1)) : [];
const isCut = (path: string, of = file): boolean => path.startsWith(join(temp, `underpeel-cut-${process.pid}-`)) && basename(path) === basename(of);
const left = (): string[] => readdirSync(temp);

beforeEach(() => {
  rmSync(log, { force: true });
  engine();
});
// In place: from Node 24.23, a child process does not see a `process.env` that another object replaced.
afterEach(() => {
  removeCuts();
  assert.deepEqual(left(), []);
  for (const key of Object.keys(process.env)) if (!(key in inherited)) delete process.env[key];
  Object.assign(process.env, inherited);
});

async function until(condition: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 500 && !condition(); i++) await sleep(20);
  assert.ok(condition(), what);
}

/** Makes each cut process wait, so that a test can act while it runs. The fake engine is a shell. */
const slowCut = (): void => {
  process.env['NODE_OPTIONS'] = `--import=data:text/javascript,${encodeURIComponent('setInterval(()=>{},1000);await new Promise(()=>{})')}`;
};

test('the engine reads a cut, with the name of the file, that only the person can read', async () => {
  engine(`stat -c %a "$2" "$(dirname "$2")" > '${join(dir, 'modes')}'\necho ${REPLY}`);
  await readNode(file, '1:1');
  const [path] = read();
  assert.ok(isCut(path!), path);
  assert.ok(statSync(path!).size < statSync(file).size + 1000);
  if (process.platform === 'linux') assert.equal(readFileSync(join(dir, 'modes'), 'utf8'), '600\n700\n');
});

test('the same file and nodes are cut once, and another node or another time of the file cuts again', async () => {
  await readNode(file, '1:1');
  await readNode(file, '1-1');
  await readNode(file, '2:1');
  utimesSync(file, new Date(), new Date(Date.now() + 5000));
  await readNode(file, '1:1');
  const [first, again, other, changed] = read();
  assert.equal(again, first);
  assert.notEqual(other, first);
  assert.notEqual(changed, first);
  assert.equal(left().length, 3);
});

test('the reads of the whole file that need little of it take a cut, and a search does not', async () => {
  engine(`case $1 in\n  tree) echo '{"children":[]}' ;;\n  variables) echo '{"variables":[]}' ;;\n  *) echo '{"results":[]}' ;;\nesac`);
  await listPages(file);
  await readGapVariables(file);
  await findNodes(file, 'a', 1);
  await findNodes(file, 'a', 1, undefined, '1:1');
  const [pages, variables, search, inside] = read();
  assert.ok(isCut(pages!) && isCut(variables!) && isCut(inside!));
  assert.equal(search, file);
});

test('a cut with the variables serves for the read of the variables, and a cut of two nodes does not serve for one', async () => {
  engine(`case $1 in\n  variables) echo '{"variables":[]}' ;;\n  *) echo ${REPLY} ;;\nesac`);
  await readNodesAndNames(file, ['1:1'], true);
  await readVariables(file);
  assert.equal(new Set(read()).size, 1);
  assert.equal(left().length, 1);
  await readNodesAndNames(file, ['1:1', '2:1']);
  await readNode(file, '2:1');
  assert.equal(new Set(read()).size, 3);
});

test('when a cut with the variables fails, the variables have a cut of their own', async () => {
  engine(`case "$1 $2" in\n  variables*) echo '{"variables":[]}' ;;\n  "nodes ${file}") echo ${REPLY} ;;\n  *) exit 1 ;;\nesac`);
  await readNodesAndNames(file, ['1:1'], true);
  await readVariables(file);
  const [cut, whole, variables] = read();
  assert.ok(isCut(cut!) && isCut(variables!));
  assert.equal(whole, file);
  assert.notEqual(variables, cut);
});

test('when the variables make a cut too large, each read takes its own cut, also when the whole file does not fit', async () => {
  // Only the first cut and the whole file do not fit.
  const only = (first: string): void => engine(`if [ "$2" = '${file}' ] || { [ "$1" = ${first} ] && [ "$(grep -c "^${first}" '${log}')" = 1 ]; }; then ${TOO_MANY}; fi
case $1 in variables) echo '{"variables":[]}' ;; *) echo ${REPLY} ;; esac`);
  only('nodes');
  assert.equal((await readNodesAndNames(file, ['1:1'], true)).documents[0]?.id, '1:1');
  assert.deepEqual([read().length, new Set(read()).size], [2, 2]);
  removeCuts();
  rmSync(log);
  only('variables');
  await readNodesAndNames(file, ['1:1'], true);
  await readVariables(file);
  const [first, shared, own] = read();
  assert.equal(shared, first);
  assert.ok(isCut(own!) && own !== first);
  assert.equal(read().length, 3);
});

const TOO_MANY = 'echo "figlens: $2: parse budget exceeded: decoded items (limit 16777216)" >&2; exit 1';
/** A match in a page. The engine sees the same matches in each cut, as when the pages use one another. */
const match = (page: number, reason: string, name = `P${page}`): object => ({
  ref: { nodeId: `9:${page}` }, type: 'TEXT', name, matches: [{ field: 'name', reason }],
  path: [{ id: '0:0', name: 'D' }, { id: `0:${page}`, name: `Page ${page}` }, { id: `9:${page}`, name }],
});
/** An engine that cannot read the whole file, with four pages. `cut` runs before the answer to a search in a cut. */
function fourPages(cut: string, results: object[], hasMore = false): void {
  const pages = JSON.stringify({ children: [1, 2, 3, 4].map(n => ({ id: `0:${n}`, name: `Page ${n}` })) });
  engine(`case "$1 $2" in
  "tree ${file}") ${TOO_MANY} ;;
  tree*) echo '${pages}'; exit ;;
  "search ${file}") ${TOO_MANY} ;;
esac
${cut}
echo '${JSON.stringify({ results, hasMore, coverage: { complete: true, excluded: { hidden: 1, internal: 0 } } })}'`);
}
const searches = (): string[] => readFileSync(log, 'utf8').split('\n').filter(line => line.startsWith('search'));

test('when the whole file does not fit, the search goes by groups of pages, and gives each match once', async () => {
  fourPages('', [match(4, 'exact'), match(3, 'terms'), match(2, 'phrase'), match(1, 'terms')]);
  const found = await findNodes(file, 'a', 10);
  assert.deepEqual(found.results.map(r => r.id), ['9:4', '9:2', '9:1', '9:3']);
  assert.equal(found.more, false);
  assert.equal(found.skipped, undefined);
  // The whole file, and then two halves.
  assert.equal(searches().length, 3);
  assert.ok(searches().slice(1).every(line => isCut(line.slice('search '.length))));
  const few = await findNodes(file, 'a', 2);
  assert.deepEqual([few.results.map(r => r.id), few.more], [['9:4', '9:2'], true]);
});

test('a group that does not fit, or whose matches other pages hide, is halved', async () => {
  const all = [match(1, 'exact'), match(2, 'exact'), match(3, 'exact'), match(4, 'exact')];
  fourPages(`case "$*" in *--node*) ;; *) ${TOO_MANY} ;; esac`, all);
  assert.deepEqual((await findNodes(file, 'a', 10)).results.map(r => r.id), ['9:1', '9:2', '9:3', '9:4']);
  assert.equal(searches().length, 7);
  rmSync(log);
  fourPages('', all, true);
  assert.equal((await findNodes(file, 'a', 10)).results.length, 4);
  assert.equal(searches().length, 7);
});

test('a group is not halved when it has the results that the person asked for, past the matches of other pages', async () => {
  // The matches of other pages come first, and take every place of a short list.
  const none = JSON.stringify({ results: [], hasMore: true });
  fourPages(`case "$*" in *"--limit 200"*) ;; *) echo '${none}'; exit ;; esac`, [match(1, 'exact'), match(2, 'exact'), match(3, 'exact'), match(4, 'exact')], true);
  const found = await findNodes(file, 'a', 2);
  assert.deepEqual([found.results.map(r => r.id), found.more], [['9:1', '9:2'], true]);
  // The whole file, and then two halves.
  assert.equal(searches().length, 3);
});

test('a page that does not fit even alone is said, and it is never "no results"', async () => {
  const third = `case "$*" in *"--node 0:3"*) ${TOO_MANY} ;; *--node*) ;; *) ${TOO_MANY} ;; esac`;
  fourPages(third, [match(1, 'exact')]);
  assert.match(await findCommand.run([file, 'a']) as string, /^warning: 1 page is too large for the engine and not searched: 0:3\n.*9:1 TEXT P1/);
  const reply = JSON.parse(await findCommand.run([file, 'a', '--json']) as string) as { warning: string; complete: boolean; results: object[] };
  assert.match(reply.warning, /not searched: 0:3$/);
  assert.equal(reply.complete, false);
  assert.deepEqual(Object.keys(reply.results[0]!).sort(), ['id', 'name', 'path', 'type']);
  fourPages(third, []);
  await assert.rejects(findCommand.run([file, 'a']) as Promise<string>, /^Error: no results, but 1 page is too large .*0:3\.\nSearch inside one screen/);
  // Each kind of node is a search of its own, and none of them loses the warning.
  await assert.rejects(findCommand.run([file, 'a', '--type', 'component']) as Promise<string>, /^Error: no results, but 1 page is too large/);
  // No page fits: the error of the whole file.
  fourPages(TOO_MANY, []);
  await assert.rejects(findNodes(file, 'a', 1), /too large for the engine to read whole/);
});

test('a cut of a group that cannot be made is said with what failed and what helps', async () => {
  const pages = JSON.stringify({ children: [1, 2].map(n => ({ id: `0:${n}`, name: `Page ${n}` })) });
  engine(`case $1 in tree) echo '${pages}' ;; *) ${TOO_MANY} ;; esac`);
  process.env['TMPDIR'] = join(dir, 'none');
  await assert.rejects(findNodes(file, 'a', 1),
    /^Error: the whole file does not fit in the engine, and a cut of a part of its pages failed: underpeel could not write it in the temporary folder\.\nFree space in the temporary folder/);
});

test('a small file, which has no cut, is searched page by page: that needs less memory', async () => {
  const small = fig('small.fig', undefined, Buffer.alloc(0));
  const pages = JSON.stringify({ children: [1, 2].map(n => ({ id: `0:${n}`, name: `Page ${n}` })) });
  engine(`case "$*" in
  *"--depth 1 "*) echo '${pages}' ;;
  *--node*) echo '${JSON.stringify({ results: [match(1, 'exact')] })}' ;;
  *) ${TOO_MANY} ;;
esac`);
  assert.deepEqual((await findNodes(small, 'a', 5)).results.map(r => r.id), ['9:1']);
  // The whole file, the pages, and one search in each page.
  assert.equal(read().length, 4);
  rmSync(log);
  await assert.rejects(readOutline(small, ['0:1', '0:2']), /too large for the engine to read whole/);
  assert.equal(read().length, 1);
});

test('when the list of pages fails too, the error keeps why its cut failed', async () => {
  engine(TOO_MANY);
  process.env['TMPDIR'] = join(dir, 'none');
  await assert.rejects(findNodes(file, 'a', 1), /too large for the engine to read whole.*\nA cut .* also failed: underpeel could not write it in the temporary folder/);
});

test('one cut at a time is on the disk while the groups are halved', async () => {
  const counts = join(dir, 'counts');
  fourPages(`ls '${temp}' | grep -c . >> '${counts}'\ncase "$*" in *--node*) ;; *) ${TOO_MANY} ;; esac`, [match(1, 'exact')]);
  await findNodes(file, 'a', 10);
  assert.deepEqual(readFileSync(counts, 'utf8').trim().split('\n'), Array(6).fill('1'));
});

test('the screens of the results also come by groups, each page from its own cut', async () => {
  const page = (n: number): object => ({ id: `0:${n}`, type: 'CANVAS', name: `Page ${n}`,
    children: [{ id: `8:${n}`, type: 'FRAME', name: 'Home', size: [360, 640], children: [{ id: `9:${n}`, type: 'TEXT', name: `P${n}` }] }] });
  const inside = (n: number): object => ({ ...match(n, 'exact'), path: [{ id: '0:0', name: 'D' }, { id: `0:${n}`, name: `Page ${n}` },
    { id: `8:${n}`, name: 'Home' }, { id: `9:${n}`, name: `P${n}` }] });
  const pages = (...all: object[]): string => `'${JSON.stringify({ children: all })}'`;
  const part = (n: number): object => ({ id: `0:${n}`, type: 'CANVAS', name: `Page ${n}`,
    children: [{ id: `8:${n}`, type: 'FRAME', name: 'Home' }] });
  const outlines = join(dir, 'outlines');
  // The first outline is the one of page 1, and the second of page 4. Each has a part of the other page.
  engine(`case "$1 $2 $4" in
  *" ${file} "*) ${TOO_MANY} ;;
  tree*6) echo x >> '${outlines}'
    if [ "$(grep -c . '${outlines}')" = 1 ]; then echo ${pages(page(1), part(4))}; else echo ${pages(part(1), page(4))}; fi ;;
  tree*) echo ${pages(part(1), part(4))} ;;
  *) echo '${JSON.stringify({ results: [inside(1), inside(4)] })}' ;;
esac`);
  const reply = JSON.parse(await findCommand.run([file, 'P', '--json']) as string) as { warning?: string; results: { screen?: string }[] };
  assert.equal(reply.warning, undefined);
  assert.deepEqual(reply.results.map(r => r.screen), ['8:1', '8:4']);
});

test('the components also come by groups, and a page that does not fit alone is named', async () => {
  const page = (n: number): object => ({ id: `0:${n}`, type: 'CANVAS', name: `Page ${n}`, children: [{ id: `8:${n}`, type: 'COMPONENT', name: `C${n}` }] });
  const pages = `'${JSON.stringify({ children: [page(1), page(4)] })}'`;
  const calls = join(dir, 'catalogs');
  const catalogs = (fits: string): void => {
    rmSync(calls, { force: true });
    engine(`case "$1 $2 $4" in
  *" ${file} "*) ${TOO_MANY} ;;
  tree*60) echo x >> '${calls}'
    if [ "$(grep -c . '${calls}')" = ${fits} ]; then echo ${pages}; else ${TOO_MANY}; fi ;;
  *) echo ${pages} ;;
esac`);
  };
  catalogs('1');
  assert.equal(await treeCommand.run([file, '--components']), [
    `${file}: 1 component in 1 page. Ask one: underpeel props ${file} <id>`,
    'warning: too large for the engine, components not listed: Page 4 [0:4]',
    '0:1 CANVAS Page 1', '  8:1 C1',
  ].join('\n'));
  catalogs('1');
  const reply = JSON.parse(await treeCommand.run([file, '--components', '--json']) as string) as { skipped: object[] };
  assert.deepEqual(reply.skipped, [{ id: '0:4', name: 'Page 4' }]);
  catalogs('none');
  await assert.rejects(treeCommand.run([file, '--components']) as Promise<string>, /too large for the engine to read whole/);
});

test('a search that is not about room, and UNDERPEEL_CUT=off, do not go by pages', async () => {
  engine('echo "figlens: broken" >&2; exit 1');
  await assert.rejects(findNodes(file, 'a', 1), /broken/);
  assert.equal(read().length, 1);
  fourPages('', []);
  process.env['UNDERPEEL_CUT'] = 'off';
  rmSync(log);
  await assert.rejects(findNodes(file, 'a', 1), /too large for the engine to read whole/);
  assert.equal(read().length, 1);
});

test('a small file, and UNDERPEEL_CUT=off, give the engine the whole file', async () => {
  const small = fig('small.fig', encode({ nodeChanges: nodes }), Buffer.alloc(0));
  await readNode(small, '1:1');
  process.env['UNDERPEEL_CUT'] = 'off';
  await readNode(file, '1:1');
  assert.deepEqual(read(), [small, file]);
  process.env['UNDERPEEL_CUT'] = 'no';
  await assert.rejects(readNode(file, '1:1'), { message: 'UNDERPEEL_CUT takes only "off" or "node", not "no"' });
  assert.equal(read().length, 2);
});

test('the list of the variables of a small file comes from a cut too, which leaves out the deleted ones, and the names do not', async () => {
  const small = fig('small.fig', encode({ nodeChanges: nodes }), Buffer.alloc(0));
  engine(`echo '{"variables":[],"collections":[]}'`);
  await readTokens(small);
  await readVariables(small);
  assert.deepEqual(read().map(path => isCut(path, small)), [true, false]);
});

test('a cut with the names of the variables does not serve for their list', async () => {
  engine(`echo '{"document":{"id":"1:1","name":"A","type":"FRAME"},"variables":[],"collections":[]}'`);
  await readNodesAndNames(file, ['1:1'], true);
  await readVariables(file);
  await readTokens(file);
  const cuts = read();
  assert.ok(cuts.every(path => isCut(path)));
  assert.equal(new Set(cuts).size, 2);
});

test('the list of the variables from the whole file is not saved, and a warning says that the deleted ones can be there', async t => {
  delete process.env['UNDERPEEL_CACHE'];
  const warning = t.mock.method(console, 'error', () => {});
  engine(`echo '{"variables":[],"collections":[]}'`);
  process.env['TMPDIR'] = join(dir, 'missing');
  await readTokens(file);
  assert.match(String(warning.mock.calls[0]?.arguments[0]), /^warning: the list of variables can have some that were deleted/);
  // The next command tries the cut again, and the one after it has the saved answer.
  removeCuts();
  process.env['TMPDIR'] = temp;
  await readTokens(file);
  await readTokens(file);
  assert.deepEqual(read().map(path => isCut(path)), [false, true]);
});

test('an output that is the .fig itself has no cut', async () => {
  const linked = join(dir, 'linked.png');
  linkSync(file, linked);
  engine(`echo '{"path":"a.png","width":1,"height":1,"screenshot":{},"frame":{"width":1},"regions":[],"regionCount":0,"mismatch":0,"scale":1}'`);
  await renderNode(file, '1:1', linked);
  await compareImage(file, '1:1', 'capture.png', { limit: 1, diff: linked });
  await compareImage(file, '1:1', 'capture.png', { limit: 1, ignore: ['2:1, 1:1'] });
  const [render, diff, ignored] = read();
  assert.equal(render, file);
  assert.equal(diff, file);
  assert.ok(isCut(ignored!));
  rmSync(linked);
});

test('without a cut, for any reason, the engine reads the whole file', async () => {
  const unknown = fig('unknown.fig', encode({ sessionID: 1 }));
  await readNode(unknown, '1:1');
  await readNode(unknown, '1:1');
  // A message larger than what the cut can take under the limit of the engine.
  const large = fig('large.fig', Buffer.concat(
    [encode({ nodeChanges: nodes }).subarray(0, -1), Buffer.from([5]), Buffer.alloc(40_000_000, 'x'), Buffer.from([0, 0])]));
  process.env['UNDERPEEL_MEMORY'] = '128';
  await readNode(large, '1:1');
  delete process.env['UNDERPEEL_MEMORY'];
  // A cut process that cannot start.
  process.env['NODE_OPTIONS'] = '--require=/no/such/module';
  await readNode(file, '1:1');
  assert.deepEqual(read(), [unknown, unknown, large, file]);
  await assert.rejects(readNode(join(dir, 'none.fig'), '1:1').then(() => Promise.reject(new Error(read().at(-1)!))), /none\.fig/);
});

test('when the engine fails on a cut, the whole file has the last word, once for each file and node', async () => {
  engine(`case $2 in\n  '${temp}'/*) echo "figlens: $2: broken" >&2; exit 1 ;;\n  *) echo ${REPLY} ;;\nesac`);
  assert.equal((await readNode(file, '1:1')).id, '1:1');
  await readNode(file, '1:1');
  const [part, ...whole] = read();
  assert.ok(isCut(part!));
  assert.deepEqual(whole, [file, file]);
});

test('an error of the whole file comes out, and never the path of the cut', async () => {
  engine('echo "figlens: $2: broken" >&2; exit 1');
  await assert.rejects(readNode(file, '1:1'), { message: `figlens: ${file}: broken` });
  assert.equal(read().length, 2);
});

test('a node that is not there is an error of the cut, without a second read', async () => {
  engine('echo "figlens: node 9:9 not found; list ids with \\`figlens tree x\\`" >&2; exit 1');
  await assert.rejects(readNode(file, '9:9'), /^Error: node 9:9 not found; find ids with `underpeel find`$/);
  assert.equal(read().length, 1);
});

test('an answer that names the cut names the file', async () => {
  const named = fig('a "quoted".fig');
  engine(`name=$(printf '%s' "$2" | sed 's/"/\\\\"/g')\nprintf '{"document":{"id":"1:1","name":"%s","type":"FRAME"}}\\n' "$name"`);
  assert.equal((await readNode(named, '1:1')).name, named);
  assert.ok(isCut(read()[0]!, named));
});

test('a cancel during the engine or the cut ends the call, without another read', async () => {
  engine('exec sleep 60');
  const first = readNode(file, '1:1');
  await until(() => read().length === 1, 'the engine started');
  stopEngines();
  await assert.rejects(first, Cancelled);
  assert.equal(read().length, 1);
  removeCuts();
  slowCut();
  const second = readNode(file, '1:1');
  await until(() => left().length === 1, 'the cut started');
  await sleep(200);
  stopEngines();
  await assert.rejects(second, Cancelled);
  assert.equal(read().length, 1);
  assert.deepEqual(left(), []);
});

test('the cut and the engine have one turn, and a cut that is late gives the whole file', async () => {
  slowCut();
  process.env['UNDERPEEL_ENGINE_TIMEOUT'] = '2';
  const call = readNode(file, '1:1');
  await until(() => left().length === 1, 'the cut started');
  assert.equal(await acquire(join(dir, 'underpeel'), 0.3, () => false), 'late');
  await call;
  assert.deepEqual(read(), [file]);
});

test('a whole search that runs out of memory also says to search one screen', async () => {
  engine('echo "memory allocation of 8 bytes failed" >&2; exit 134');
  const narrow = /give its link or id \(find --node\)/;
  await assert.rejects(findNodes(file, 'a', 1), narrow);
  await assert.rejects(findNodes(file, 'a', 1, undefined, '1:1'), (e: Error) => !narrow.test(e.message));
});

const cli = (...args: string[]) => spawn(process.execPath, ['src/cli.ts', ...args], { stdio: 'ignore', env: { ...process.env } });

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  test(`${signal} removes the cut`, async () => {
    engine('exec sleep 60');
    const run = cli('measure', file, '1:1');
    const closed = new Promise(resolve => run.once('close', (_, by) => resolve(by)));
    await until(() => read().length === 1, 'the engine started');
    assert.equal(left().length, 1);
    run.kill(signal);
    assert.equal(await closed, signal);
    assert.deepEqual(left(), []);
  });
}

test('the CLI removes the cut at its end, and the next run removes what a killed one left', { timeout: 60_000 }, async () => {
  engine('[ -e "$0.stuck" ] && exec sleep 2\necho ' + REPLY);
  const stuck = join(dir, 'engine.stuck');
  writeFileSync(stuck, '');
  const killed = cli('measure', file, '1:1');
  const closed = new Promise(resolve => killed.once('close', resolve));
  await until(() => read().length === 1, 'the engine started');
  killed.kill('SIGKILL');
  await closed;
  rmSync(stuck);
  assert.equal(left().length, 1);
  // Folders that are not ours, or of a process that lives.
  const others = [`underpeel-cut-${process.ppid}-abcdef`, 'underpeel-cut-abcdef', 'underpeel-cut-1-2-abcdef'];
  for (const name of others) mkdirSync(join(temp, name));
  const ended = dirname(read()[0]!);
  const link = join(temp, `${basename(ended).slice(0, -6)}linked`);
  symlinkSync(dir, link);
  const next = cli('measure', file, '1:1');
  assert.equal(await new Promise(resolve => next.once('close', resolve)), 0);
  assert.deepEqual(left().sort(), [...others, basename(link)].sort());
  for (const name of left()) rmSync(join(temp, name), { recursive: true, force: true });
  sweepCuts(join(dir, 'no such folder'));
});

/** The processes that the turn names: underpeel, and then what it runs. */
function turn(): { path: string; owners: { pid: number; start?: string; until: number }[] } {
  const folder = join(dir, 'underpeel');
  const path = join(folder, readdirSync(folder).find(name => name.startsWith('turn.'))!);
  const content = readFileSync(path, 'utf8');
  return { path, owners: content.startsWith('[') ? JSON.parse(content) as { pid: number; start?: string; until: number }[] : [] };
}

const alive = (pid: number): boolean => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

test('after a SIGKILL of underpeel during the cut, the cut keeps the turn until its time limit', { timeout: 30_000 }, async () => {
  const hang = "if (process.argv[1]?.endsWith('main.ts')) { setInterval(() => {}, 1000); await new Promise(() => {}); }";
  const run = spawn(process.execPath, ['src/cli.ts', 'measure', file, '1:1'],
    { stdio: 'ignore', env: { ...process.env, NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(hang)}` } });
  const closed = new Promise(resolve => run.once('close', resolve));
  await until(() => left().length === 1 && !!turn().owners[1]?.start, 'the turn names the cut, with its start time');
  const [owner, cutting] = turn().owners;
  assert.equal(owner!.pid, run.pid);
  // Its own limit starts with it, so the turn holds for the cut and then for the engine.
  assert.ok(cutting!.until >= owner!.until);
  run.kill('SIGKILL');
  await closed;
  try {
    const folder = join(dir, 'underpeel');
    assert.equal(await acquire(folder, 0.3, () => false), 'late');
    assert.equal(orphanIn(folder), cutting!.pid);
    const held = turn();
    writeFileSync(held.path, JSON.stringify([held.owners[0], { ...held.owners[1], until: Date.now() - 1 }]));
    await readNode(file, '1:1');
    await until(() => !alive(cutting!.pid), 'the cut was stopped');
    assert.ok(isCut(read()[0]!));
    // The folder of the killed run is gone, at this run or at the next one of another process.
    sweepCuts();
    assert.equal(left().length, 1);
  } finally {
    if (alive(cutting!.pid)) process.kill(cutting!.pid, 'SIGKILL');
  }
});

test('the MCP server removes the cut after each call', { timeout: 30_000 }, async () => {
  const server = spawn(process.execPath, ['src/cli.ts', 'mcp'], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env } });
  servers.push(server);
  const closed = new Promise(resolve => server.once('close', resolve));
  let output = '';
  server.stdout.on('data', data => { output += String(data); });
  const send = (message: object) => server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'raw', version: '1.0.0' } } });
  send({ method: 'notifications/initialized' });
  send({ id: 2, method: 'tools/call', params: { name: 'measure', arguments: { file, node: '1:1' } } });
  await until(() => output.includes('"id":2'), 'the call ended');
  assert.ok(isCut(read()[0]!.replace(/-\d+-(?=\w{6}\/)/, `-${process.pid}-`)));
  assert.deepEqual(left(), []);
  server.stdin.end();
  assert.equal(await closed, 0);
});

/** An engine that fails with `onCut` for a cut, and with `onWhole` for the file itself. */
const failing = (onCut: string, onWhole: string): void => engine(`if [ "$2" = '${file}' ]; then ${onWhole}; else ${onCut}; fi`);
const OUT_OF_MEMORY = 'echo "memory allocation of 8 bytes failed" >&2; exit 134';
const WRONG = 'echo "$2: the capture must be a PNG" >&2; exit 1';

test('the error of the cut comes first when the whole file has no memory or no time, and both are said', async () => {
  failing(WRONG, OUT_OF_MEMORY);
  await assert.rejects(readNode(file, '1:1'), (e: Error) => {
    const [cause, then] = e.message.split('\n');
    assert.equal(cause, `figlens: ${file}: the capture must be a PNG`);
    assert.match(then!, /^The whole file also failed: the engine ran out of memory/);
    return true;
  });
  process.env['UNDERPEEL_ENGINE_TIMEOUT'] = '2';
  failing(WRONG, 'exec sleep 30');
  await assert.rejects(readNode(file, '2:1'), /PNG\nThe whole file also failed: the engine did not answer in 2 s on the whole file/);
});

test('when the two reads fail, the error of the whole file comes first, and the one of the cut follows', async () => {
  failing(OUT_OF_MEMORY, WRONG);
  await assert.rejects(readNode(file, '1:1'), /^Error: figlens: .*PNG\.\nA cut with only the asked layers also failed: the engine ran out of memory.*\n.+$/);
  failing(WRONG, 'echo "another error" >&2; exit 1');
  await assert.rejects(readNode(file, '2:1'), /^Error: figlens: another error\.\nA cut with only the asked layers also failed: figlens: .*PNG\./);
});

test('a temporary folder that cannot be made gives the engine the whole file', async () => {
  process.env['TMPDIR'] = join(dir, 'no-such-folder');
  await readNode(file, '1:1');
  assert.deepEqual(read(), [file]);
});

test('no answer says the path of the cut when the temporary folder is a link', async () => {
  const link = join(dir, 'link');
  symlinkSync(temp, link);
  process.env['TMPDIR'] = link;
  engine(`printf '{"document":{"id":"1:1","type":"FRAME","name":"%s"}}' "$(readlink -f "$2")"`);
  assert.equal((await readNode(file, '1:1')).name, file);
  assert.notEqual(read()[0], file);
});

test('a name with the marks of a replacement stays as it is', async () => {
  engine(`echo '{"path":"'"$2"'.png","width":1,"height":1}'`);
  for (const name of ['$5 $$.fig', 'x$&y.fig']) {
    const path = fig(name);
    for (const cut of ['', 'off']) {
      process.env['UNDERPEEL_CUT'] = cut;
      assert.equal((await renderNode(path, '1:1', join(dir, 'a.png'))).path, `${path}.png`);
    }
  }
});

test('the cut is made by the Rust program, without Node', { skip: nativeCut() === undefined }, async () => {
  process.env['UNDERPEEL_CUT'] = '';
  slowCut();
  await readNode(file, '1:1');
  assert.ok(read().every(path => isCut(path)));
});

test('when the Rust program does not run on this computer, the one in Node makes the cut', async () => {
  const { path } = NATIVE, other = join(dir, 'other-cut');
  process.env['UNDERPEEL_CUT'] = '';
  NATIVE.path = other;
  try {
    // None, one that is not for this system, one that stops at once and one that leaves a part of its output.
    for (const body of [undefined, '\x7fELF', '#!/bin/sh\nexit 1\n', '#!/bin/sh\necho part > "$2"\nkill -SEGV $$\n']) {
      if (body !== undefined) writeFileSync(other, body, { mode: 0o755 });
      await readNode(file, '1:1');
      assert.ok(read().every(one => isCut(one)), body);
      removeCuts();
    }
    // The system refuses at once a program that is open to be written.
    const writing = openSync(other, 'r+');
    await readNode(file, '1:1').finally(() => closeSync(writing));
    assert.ok(read().every(one => isCut(one)));
    removeCuts();
    // Without memory, the one in Node would need more: there is no cut.
    writeFileSync(other, '#!/bin/sh\necho "memory allocation of 9 bytes failed" >&2\nexit 1\n');
    rmSync(log);
    await readNode(file, '1:1');
    assert.deepEqual(read(), [file]);
  } finally {
    NATIVE.path = path;
  }
});
