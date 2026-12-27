import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { readNode } from '../src/engine.ts';

const dir = mkdtempSync(join(tmpdir(), 'underpeel-process-'));
const inherited = { ...process.env };
/** Every engine that a test started, so that a failure does not leave one behind. */
const started: number[] = [];
after(() => {
  for (const pid of started) if (alive(pid)) process.kill(pid, 'SIGKILL');
  rmSync(dir, { recursive: true, force: true });
});
// In place: from Node 24.23, a child process does not see a `process.env` that another object replaced.
afterEach(() => {
  for (const key of Object.keys(process.env)) if (!(key in inherited)) delete process.env[key];
  Object.assign(process.env, inherited);
});

function alive(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

async function until(condition: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 500 && !condition(); i++) await sleep(20);
  assert.ok(condition(), what);
}

function script(path: string, body: string): string {
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}

/** An engine that never answers. It writes its process id and the id of its parent. */
const stuck = (log: string): string => `echo "$$ $PPID" >> '${log}'\nexec sleep 60`;

/** The processes that the engine of `log` started, one for each line. */
function engines(log: string): { pid: number; parent: number }[] {
  const lines = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
  return lines.filter(Boolean).map(line => {
    const [pid, parent] = line.split(' ').map(Number) as [number, number];
    started.push(pid);
    return { pid, parent };
  });
}

/** A stuck engine in the place where the launcher of the engine keeps its binary. */
function cachedEngine(name: string): { cache: string; log: string } {
  const cache = join(dir, name);
  const { version } = createRequire(import.meta.url)('@runkids/figlens/package.json') as { version: string };
  const folder = join(cache, 'figlens', 'npm', version);
  mkdirSync(folder, { recursive: true });
  const log = join(dir, `${name}.log`);
  script(join(folder, 'figlens'), stuck(log));
  script(join(folder, 'figlens-embed'), 'exit 1');
  return { cache, log };
}

test('an engine that does not answer is stopped, and the error says what to do', async () => {
  const log = join(dir, 'timeout.log');
  process.env['UNDERPEEL_ENGINE'] = script(join(dir, 'timeout'), stuck(log));
  process.env['UNDERPEEL_ENGINE_TIMEOUT'] = '0.5';
  await assert.rejects(readNode('a.fig', '1:2'), {
    message: 'the engine did not answer in 0.5 s and was stopped: set UNDERPEEL_ENGINE_TIMEOUT to a larger number of seconds',
  });
  const [engine] = engines(log);
  assert.equal(alive(engine!.pid), false);
});

test('the time limit takes only a number of seconds above 0', async () => {
  process.env['UNDERPEEL_ENGINE'] = script(join(dir, 'unused'), 'exit 1');
  for (const value of ['0', '-1', 'abc', '1e12']) {
    process.env['UNDERPEEL_ENGINE_TIMEOUT'] = value;
    await assert.rejects(readNode('a.fig', '1:2'), new RegExp(`UNDERPEEL_ENGINE_TIMEOUT takes a number of seconds, not "${value}"`));
  }
});

test('the engine binary is a child of underpeel, so no process stays between them', async () => {
  const { cache, log } = cachedEngine('direct');
  delete process.env['UNDERPEEL_ENGINE'];
  process.env['XDG_CACHE_HOME'] = cache;
  process.env['UNDERPEEL_ENGINE_TIMEOUT'] = '0.5';
  await assert.rejects(readNode('a.fig', '1:2'), /did not answer in 0\.5 s/);
  const [engine] = engines(log);
  assert.equal(engine!.parent, process.pid);
  assert.equal(alive(engine!.pid), false);
});

/** Replaces `fetch` in the launcher of the engine, so that no test downloads it. */
const fakeFetch = (body: string): string =>
  `--import=data:text/javascript,${encodeURIComponent(`globalThis.fetch=async()=>{${body}}`)}`;

test('without the binary, the launcher downloads it, with the same time limit', async () => {
  delete process.env['UNDERPEEL_ENGINE'];
  process.env['XDG_CACHE_HOME'] = join(dir, 'empty');
  process.env['NODE_OPTIONS'] = fakeFetch('throw new Error("offline")');
  await assert.rejects(readNode('a.fig', '1:2'), { message: 'offline' });
  process.env['NODE_OPTIONS'] = fakeFetch('setInterval(()=>{},1000);await new Promise(()=>{})');
  process.env['UNDERPEEL_ENGINE_TIMEOUT'] = '1';
  await assert.rejects(readNode('a.fig', '1:2'), /^Error: the download of the engine did not finish in 1 s/);
});

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  // The signal goes only to underpeel, as `kill` or an MCP client sends it.
  test(`${signal} stops the engine and ends underpeel`, async () => {
    const { cache, log } = cachedEngine(signal);
    const cli = spawn(process.execPath, ['src/cli.ts', 'tree', 'a.fig'], {
      stdio: 'ignore', env: { ...inherited, UNDERPEEL_ENGINE: '', XDG_CACHE_HOME: cache },
    });
    const closed = new Promise(resolve => cli.once('close', (_, by) => resolve(by)));
    await until(() => engines(log).length === 1, 'the engine started');
    cli.kill(signal);
    assert.equal(await closed, signal);
    await until(() => !alive(engines(log)[0]!.pid), 'the engine ended');
  });
}

test('when the MCP client closes the input, the engine stops and no queued call starts one', { timeout: 30_000 }, async () => {
  const { cache, log } = cachedEngine('mcp');
  const server = spawn(process.execPath, ['src/cli.ts', 'mcp'], {
    stdio: ['pipe', 'ignore', 'inherit'], env: { ...inherited, UNDERPEEL_ENGINE: '', XDG_CACHE_HOME: cache },
  });
  const closed = new Promise(resolve => server.once('close', resolve));
  const send = (message: object) => server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'raw', version: '1.0.0' } } });
  send({ method: 'notifications/initialized' });
  for (const id of [2, 3]) send({ id, method: 'tools/call', params: { name: 'tree', arguments: { file: 'a.fig' } } });
  await until(() => engines(log).length === 1, 'the engine started');
  server.stdin.end();
  assert.equal(await closed, 0);
  assert.equal(engines(log).length, 1);
  assert.equal(alive(engines(log)[0]!.pid), false);
});

test('when the MCP client cancels a call, its engine stops and the next call runs', { timeout: 30_000 }, async () => {
  const { cache, log } = cachedEngine('cancel');
  const server = spawn(process.execPath, ['src/cli.ts', 'mcp'], {
    stdio: ['pipe', 'ignore', 'inherit'], env: { ...inherited, UNDERPEEL_ENGINE: '', XDG_CACHE_HOME: cache },
  });
  const closed = new Promise(resolve => server.once('close', resolve));
  const send = (message: object) => server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'raw', version: '1.0.0' } } });
  send({ method: 'notifications/initialized' });
  for (const id of [2, 3]) send({ id, method: 'tools/call', params: { name: 'tree', arguments: { file: 'a.fig' } } });
  await until(() => engines(log).length === 1, 'the first engine started');
  send({ method: 'notifications/cancelled', params: { requestId: 2 } });
  await until(() => engines(log).length === 2, 'the second engine started');
  assert.equal(alive(engines(log)[0]!.pid), false);
  server.stdin.end();
  assert.equal(await closed, 0);
});
