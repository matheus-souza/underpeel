import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, beforeEach, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { Cancelled, closeEngine, findNodes, keepEngineOpen, listPages, readNode, readOutline, stopEngines } from '../src/engine.ts';
import { isTight } from '../src/memory.ts';

const dir = mkdtempSync(join(tmpdir(), 'underpeel-open-'));
after(() => rmSync(dir, { recursive: true, force: true }));
process.env['XDG_CACHE_HOME'] = dir;
process.env['UNDERPEEL_CACHE'] = 'off';

const fig = join(dir, 'a.fig'), other = join(dir, 'b.fig'), log = join(dir, 'log'), engine = join(dir, 'engine');
/** A fake engine that stays open with `mcp`, and answers once without it. It writes each start and each question. */
const SCRIPT = `
const { appendFileSync, existsSync } = require('node:fs');
// The process of the last open engine.
const alive = () => '/proc/' + (/open (\\d+)(?![^]*open )/.exec(require('node:fs').readFileSync(${JSON.stringify(log)}, 'utf8'))?.[1] ?? 'none');
const log = line => appendFileSync(${JSON.stringify(log)}, line + '\\n');
const reply = query => JSON.stringify({ results: [{ ref: { nodeId: '1:1' }, type: 'TEXT', name: query, path: [] }], coverage: { complete: true } });
const [command, , query] = process.argv.slice(2);
if (command !== 'mcp') {
  log('once ' + command);
  if (command === 'nodes' && query === '6:6' && existsSync(alive())) { console.error('memory allocation of 9 bytes failed'); process.exit(134); }
  // It fails after the open engine ended, the first time.
  if (command === 'nodes' && query === '7:7' && existsSync(alive())) {
    while (existsSync(alive())) {}
    console.error('memory allocation of 9 bytes failed');
    process.exit(134);
  }
  console.log(command === 'search' ? reply(query) : command === 'tree' ? '{"children":[]}' : '{"document":{"id":"1:1"}}');
} else {
  log('open ' + process.pid);
  process.on('exit', () => log('end'));
  let rest = '';
  process.stdin.on('end', () => process.exit());
  process.stdin.on('data', data => {
    const lines = (rest + data).split('\\n');
    rest = lines.pop();
    for (const line of lines) {
      const { id, method, params } = JSON.parse(line);
      const say = result => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n');
      if (method === 'initialize') say({});
      if (method !== 'tools/call') continue;
      const { name, arguments: input } = params;
      log(name + ' ' + JSON.stringify({ ...input, file: undefined }));
      const text = name === 'search' ? reply(input.query) : '{"children":[]}';
      if (input.query === 'crash') { console.error('memory allocation of 9 bytes failed'); process.exit(134); }
      else if (input.query === 'hang') continue;
      else if (input.query === 'noise') { process.stdout.write('not json\\n{"id":99}\\n'); say({ content: [{ text }] }); }
      else if (input.query === 'refuse') say({ isError: true, content: [{ text: 'Cannot read the requested .fig source' }] });
      else if (input.node === '9:9') say({ isError: true, content: [{ text: 'node 9:9 not found; list ids with \`figlens tree <file.fig>\`' }] });
      else if (name === 'tree' && input.depth === 6) say({ isError: true, content: [{ text: 'response exceeds 8388608 bytes' }] });
      else say({ content: [{ text }] });
    }
  });
}`;
writeFileSync(join(dir, 'engine.cjs'), SCRIPT);
// Node does not start under the memory limit of the engine.
writeFileSync(engine, `#!/bin/sh\nulimit -S -v unlimited\nexec '${process.execPath}' '${join(dir, 'engine.cjs')}' "$@"\n`);
chmodSync(engine, 0o755);
process.env['UNDERPEEL_ENGINE'] = engine;

const lines = (): string[] => existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
const starts = (): number => lines().filter(line => line.startsWith('open ')).length;
/** The real look at the free memory changes with the computer. */
const enough = (): boolean => false;

beforeEach(() => {
  rmSync(log, { force: true });
  writeFileSync(fig, 'one');
  writeFileSync(other, 'two');
  keepEngineOpen(120_000, enough);
});
afterEach(async () => {
  await closeEngine();
  delete process.env['UNDERPEEL_ENGINE_TIMEOUT'];
});

test('the searches in one file use one engine', async () => {
  assert.equal((await findNodes(fig, 'a', 5)).results[0]?.name, 'a');
  assert.equal((await findNodes(fig, 'b', 5)).results[0]?.name, 'b');
  await listPages(fig);
  assert.equal(starts(), 1);
  assert.deepEqual(lines().slice(1), ['search {"query":"a","limit":5}', 'search {"query":"b","limit":5}', 'tree {"depth":1,"json":true}']);
});

test('the question has the same words as in the usual read', async () => {
  await findNodes(fig, '-x', 5, 'component');
  assert.deepEqual(lines().slice(1), ['search {"query":" -x","type":"COMPONENT,COMPONENT_SET","limit":5}', 'search {"query":" -x","type":"INSTANCE","limit":5}']);
});

test('a question about nodes does not open an engine', async () => {
  await listPages(fig);
  await readNode(fig, '1:1');
  assert.deepEqual(lines(), ['once tree', 'once nodes']);
});

test('another file, or a file that changed, gets a new engine', async () => {
  await findNodes(fig, 'a', 5);
  await findNodes(other, 'a', 5);
  writeFileSync(other, 'changed');
  await findNodes(other, 'a', 5);
  assert.equal(starts(), 3);
});

test('the engine ends after a time without questions', async () => {
  keepEngineOpen(50, enough);
  await findNodes(fig, 'a', 5);
  const pid = Number(lines()[0]!.split(' ')[1]);
  for (let i = 0; i < 100; i++) {
    await sleep(20);
    try {
      process.kill(pid, 0);
    } catch {
      await findNodes(fig, 'b', 5);
      return assert.equal(starts(), 2);
    }
  }
  assert.fail('the engine still runs');
});

test('a node that is not there is the same error, and the engine stays', async () => {
  await findNodes(fig, 'a', 5);
  await assert.rejects(findNodes(fig, 'a', 5, undefined, '9:9'), /^Error: node 9:9 not found; find ids with `underpeel find`$/);
  await findNodes(fig, 'b', 5);
  assert.equal(starts(), 1);
});

test('a file that the open engine refuses goes the usual way, also the next time', async () => {
  assert.equal((await findNodes(fig, 'refuse', 5)).results[0]?.name, 'refuse');
  await findNodes(fig, 'a', 5);
  assert.deepEqual([starts(), lines().filter(line => line === 'once search').length], [1, 2]);
});

test('an answer that is too long comes in the usual way, and the searches keep the engine', async () => {
  await findNodes(fig, 'a', 5);
  await readOutline(fig);
  await readOutline(fig);
  await findNodes(fig, 'b', 5);
  assert.deepEqual(lines().slice(1), ['search {"query":"a","limit":5}', 'tree {"depth":6,"json":true}', 'once tree', 'once tree', 'search {"query":"b","limit":5}']);
});

test('an engine that crashes says why, and the next question starts another one', async () => {
  await assert.rejects(findNodes(fig, 'crash', 5), /the engine ran out of memory/);
  assert.equal((await findNodes(fig, 'a', 5)).results.length, 1);
  assert.equal(starts(), 2);
});

test('an engine that ended while it was idle is not asked', async () => {
  await findNodes(fig, 'a', 5);
  process.kill(Number(lines()[0]!.split(' ')[1]), 'SIGKILL');
  await sleep(100);
  assert.equal((await findNodes(fig, 'b', 5)).results[0]?.name, 'b');
  assert.equal(starts(), 2);
});

test('an engine that does not answer ends with its time', async () => {
  process.env['UNDERPEEL_ENGINE_TIMEOUT'] = '1';
  await assert.rejects(findNodes(fig, 'hang', 5), /did not answer in 1 s/);
});

test('a cancel stops the open engine', async () => {
  const search = assert.rejects(findNodes(fig, 'hang', 5), Cancelled);
  while (!lines().some(line => line.includes('hang'))) await sleep(20);
  stopEngines();
  await search;
});

test('a cancel of another read does not reach the next search', async () => {
  await findNodes(fig, 'a', 5);
  stopEngines();
  assert.equal((await findNodes(fig, 'b', 5)).results[0]?.name, 'b');
  assert.equal(starts(), 2);
});

test('a question about a node that crashes the engine goes the usual way', async () => {
  await findNodes(fig, 'a', 5);
  assert.equal((await findNodes(fig, 'crash', 5, undefined, '1:1')).results[0]?.name, 'crash');
});

test('a refused question about a node says nothing about the file', async () => {
  await findNodes(fig, 'a', 5);
  assert.equal((await findNodes(fig, 'refuse', 5, undefined, '1:1')).results[0]?.name, 'refuse');
  await findNodes(fig, 'b', 5);
  assert.deepEqual([starts(), lines().at(-1)], [1, 'search {"query":"b","limit":5}']);
});

test('other lines of the engine are not the answer', async () => {
  assert.equal((await findNodes(fig, 'noise', 5)).results[0]?.name, 'noise');
});

test('with little free memory, the engine ends after its answer', async () => {
  keepEngineOpen(120_000, () => true);
  await findNodes(fig, 'a', 5);
  await findNodes(fig, 'b', 5);
  assert.equal(starts(), 2);
});

test('a read that lacks memory runs again without the open engine', { skip: process.platform !== 'linux' }, async () => {
  await findNodes(fig, 'a', 5);
  assert.equal((await readNode(fig, '6:6')).id, '1:1');
  assert.deepEqual(lines().filter(line => line === 'once nodes').length, 2);
});

test('a read that lacked memory runs again also when the open engine ended during it', { skip: process.platform !== 'linux' }, async () => {
  await findNodes(fig, 'a', 5);
  const read = readNode(fig, '7:7');
  while (!lines().includes('once nodes')) await sleep(5);
  void closeEngine();
  assert.equal((await read).id, '1:1');
  assert.equal(lines().filter(line => line === 'once nodes').length, 2);
});

test('a question right after a cancel waits for the end of the engine', { skip: process.platform !== 'linux' }, async () => {
  await findNodes(fig, 'a', 5);
  const pid = Number(lines()[0]!.split(' ')[1]);
  stopEngines();
  await readNode(fig, '1:1');
  assert.equal(existsSync(`/proc/${pid}`), false);
});

test('the engine ends while it is idle when the memory gets little', async () => {
  let tight = false;
  keepEngineOpen(60, () => tight);
  await findNodes(fig, 'a', 5);
  tight = true;
  await sleep(150);
  tight = false;
  await findNodes(fig, 'b', 5);
  assert.equal(starts(), 2);
});

test('with little free memory, a question about nodes ends the open engine first', async () => {
  let tight = false;
  keepEngineOpen(120_000, () => tight);
  await findNodes(fig, 'a', 5);
  tight = true;
  await readNode(fig, '1:1');
  tight = false;
  await findNodes(fig, 'b', 5);
  assert.equal(starts(), 2);
});

test('little memory is less than one engine and the reserve need', () => {
  assert.deepEqual([isTight({ total: 8000, free: 1300 }), isTight({ total: 8000, free: 7000 })], [true, false]);
});
