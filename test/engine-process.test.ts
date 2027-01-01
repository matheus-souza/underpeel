import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { Cancelled, LIMITED, readNode, renderNode, stopEngines } from '../src/engine.ts';
import { acquire, orphanIn } from '../src/lock.ts';
import { writeScript } from './script.ts';

const dir = mkdtempSync(join(tmpdir(), 'underpeel-process-'));
// The turn of the engine stays out of the cache of the person.
process.env['XDG_CACHE_HOME'] = dir;
const inherited = { ...process.env };
/** Every engine and server that a test started, so that a failure does not leave one behind. */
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
  for (let i = 0; i < 1500 && !condition(); i++) await sleep(20);
  assert.ok(condition(), what);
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
  writeScript(join(folder, 'figlens'), stuck(log));
  writeScript(join(folder, 'figlens-embed'), 'exit 1');
  return { cache, log };
}

test('an engine that does not answer is stopped, and the error says what to do', async () => {
  const log = join(dir, 'timeout.log');
  process.env['UNDERPEEL_ENGINE'] = writeScript(join(dir, 'timeout'), stuck(log));
  process.env['UNDERPEEL_ENGINE_TIMEOUT'] = '0.5';
  await assert.rejects(readNode('a.fig', '1:2'), {
    message: 'the engine did not answer in 0.5 s on the whole file and was stopped.\nSet UNDERPEEL_ENGINE_TIMEOUT to a larger number of seconds.',
  });
  const [engine] = engines(log);
  assert.equal(alive(engine!.pid), false);
});

test('the time limit takes only a number of seconds above 0', async () => {
  process.env['UNDERPEEL_ENGINE'] = writeScript(join(dir, 'unused'), 'exit 1');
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
  await assert.rejects(readNode('a.fig', '1:2'), { message: 'the download of the engine failed: offline\nCheck the network, and run the command again.' });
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
  started.push(server.pid!);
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
  started.push(server.pid!);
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

const linux = { skip: process.platform !== 'linux' };
const DOCUMENT = `echo '{"document":{"id":"1:2","name":"A","type":"FRAME"}}'`;
const ADVICE = 'Ask for a smaller node, or set UNDERPEEL_MEMORY above 700 (MB)';

test('the engine runs under the memory limit, and a lower limit that is already there stays', linux, async () => {
  const log = join(dir, 'limit.log');
  process.env['UNDERPEEL_ENGINE'] = writeScript(join(dir, 'limit'), `ulimit -S -v >> '${log}'\n${DOCUMENT}`);
  process.env['UNDERPEEL_MEMORY'] = '700';
  await readNode('a.fig', '1:2');
  delete process.env['UNDERPEEL_MEMORY'];
  await readNode('a.fig', '1:2');
  const [set, own] = readFileSync(log, 'utf8').trim().split('\n').map(Number);
  assert.equal(set, 700 * 1024);
  assert.ok(own! >= 512 * 1024);
  // underpeel inside a shell that has a lower limit, soft and then hard. Node needs much address space, so the
  // engine here is a shell, and the limit is far above what Node takes.
  for (const flag of ['-S', '']) {
    const code = `import('./src/engine.ts').then(e => e.readNode('a.fig', '1:2'))`;
    const out = join(dir, `lower${flag}.log`);
    const engine = writeScript(join(dir, 'lower'), `ulimit -S -v >> "$OUT"\n${DOCUMENT}`);
    const shell = spawn('/bin/sh', ['-c', `ulimit ${flag} -v 61440000 && exec "$0" -e "$1"`, process.execPath, code], {
      stdio: 'inherit', env: { ...inherited, UNDERPEEL_ENGINE: engine, UNDERPEEL_MEMORY: '100000', OUT: out },
    });
    assert.equal(await new Promise(resolve => shell.once('close', resolve)), 0);
    assert.equal(readFileSync(out, 'utf8').trim(), '61440000');
  }
});

test('an argument reaches the engine as it is, and is never text of the shell', async () => {
  const log = join(dir, 'arguments.log');
  process.env['UNDERPEEL_ENGINE'] = writeScript(join(dir, 'arguments'),
    `printf '%s\\0' "$@" > '${log}'\necho '{"path":"a.png","width":1,"height":1}'`);
  const file = `a b "c" 'd' $(exit 3) \`id\` $HOME;\n*.fig`;
  await renderNode(file, '$1', 'out "$@".png');
  assert.deepEqual(readFileSync(log, 'utf8').split('\0'), ['export', file, '$1', 'out "$@".png', '']);
});

test('on macOS, an engine above the limit is stopped, and one below it answers', { skip: process.platform !== 'darwin' }, async () => {
  const taking = (mb: number, then: string): string => `exec '${process.execPath}' -e 'globalThis.a=Buffer.alloc(${mb}*1024*1024,1);${then}'`;
  process.env['UNDERPEEL_MEMORY'] = '700';
  process.env['UNDERPEEL_ENGINE'] = writeScript(join(dir, 'large'), taking(900, 'setInterval(()=>{},1000)'));
  await assert.rejects(readNode('a.fig', '1:2'), { message: `the engine ran out of memory (it could use 700 MB).\n${ADVICE}` });
  process.env['UNDERPEEL_ENGINE'] = writeScript(join(dir, 'small'),
    taking(100, 'setTimeout(()=>console.log(JSON.stringify({document:{id:"1:2",name:"A",type:"FRAME"}})),500)'));
  assert.equal((await readNode('a.fig', '1:2')).id, '1:2');
});

test('on macOS, the limit applies in a sandbox, and one that denies `footprint` is said once when the person set a limit', { skip: process.platform !== 'darwin' }, async () => {
  const engine = writeScript(join(dir, 'slow'), `sleep 2\n${DOCUMENT}`);
  // Each sandbox denies `ps`, because it runs as root.
  const run = async (rule: string, more: Record<string, string>): Promise<string> => {
    const profile = `(version 1)(allow default)${rule}`;
    const cli = spawn('/usr/bin/sandbox-exec', ['-p', profile, process.execPath, 'src/cli.ts', 'tree', 'a.fig'],
      { stdio: ['ignore', 'ignore', 'pipe'], env: { ...inherited, UNDERPEEL_ENGINE: engine, ...more } });
    let said = '';
    cli.stderr.on('data', data => { said += data; });
    await new Promise(resolve => cli.once('close', resolve));
    return said;
  };
  const denied = '(deny process-exec (literal "/usr/bin/footprint"))';
  assert.equal((await run(denied, { UNDERPEEL_MEMORY: '700' })).match(/warning: underpeel cannot read the memory of the engine/g)?.length, 1);
  assert.doesNotMatch(await run(denied, {}), /cannot read the memory/);
  const large = writeScript(join(dir, 'large-in-sandbox'), `exec '${process.execPath}' -e 'globalThis.a=Buffer.alloc(900*1024*1024,1);setInterval(()=>{},1000)'`);
  assert.match(await run('', { UNDERPEEL_MEMORY: '700', UNDERPEEL_ENGINE: large }), /ran out of memory \(it could use 700 MB\)/);
});

test('an engine that ends for lack of memory says how much it could use and what to do', async () => {
  process.env['UNDERPEEL_MEMORY'] = '700';
  const failing = (body: string) => {
    process.env['UNDERPEEL_ENGINE'] = writeScript(join(dir, 'failing'), body);
    return readNode('a.fig', '1:2');
  };
  const ran = { message: `the engine ran out of memory (it could use 700 MB).\n${ADVICE}` };
  for (const said of ['memory allocation of 372 bytes failed', 'figlens: a.fig: out of memory',
    'thread panicked at ringbuffer.rs:\nAllocating new space for the ringbuffer failed']) {
    await assert.rejects(failing(`printf '${said.replace('\n', '\\n')}\\n' >&2\nexit 134`), ran);
  }
  await assert.rejects(failing('echo "memory allocation of 8 bytes failed" >&2\nkill -ABRT $$'), ran);
  await assert.rejects(failing('kill -KILL $$'), {
    message: `the system stopped the engine, probably for lack of memory (it could use 700 MB).\nAsk for a smaller node, or close other programs`,
  });
  await assert.rejects(failing('echo "figlens: no such node" >&2\nexit 134'), { message: 'figlens: no such node' });
});

test('a wrong UNDERPEEL_MEMORY is an error, and no engine starts', async () => {
  const log = join(dir, 'wrong.log');
  process.env['UNDERPEEL_ENGINE'] = writeScript(join(dir, 'wrong'), stuck(log));
  process.env['UNDERPEEL_MEMORY'] = '2GB';
  await assert.rejects(readNode('a.fig', '1:2'), /UNDERPEEL_MEMORY takes a whole number of MB of 128 or more, not "2GB"/);
  assert.equal(existsSync(log), false);
});

test('four processes at once never have two engines alive', { timeout: 60_000 }, async () => {
  const inside = join(dir, 'inside'), log = join(dir, 'four.log');
  const engine = writeScript(join(dir, 'four'),
    `mkdir '${inside}' || echo overlap >> '${log}'\nsleep 0.2\nrmdir '${inside}'\necho run >> '${log}'\necho '{"children":[]}'`);
  const codes = await Promise.all([1, 2, 3, 4].map(() => new Promise(resolve => {
    spawn(process.execPath, ['src/cli.ts', 'tree', 'a.fig'], { stdio: 'ignore', env: { ...inherited, UNDERPEEL_ENGINE: engine } })
      .once('close', resolve);
  })));
  assert.deepEqual(codes, [0, 0, 0, 0]);
  assert.equal(readFileSync(log, 'utf8'), 'run\n'.repeat(4));
});

test('the wait for the turn has its own time limit, and then the engine has all of its own', async () => {
  process.env['UNDERPEEL_ENGINE'] = writeScript(join(dir, 'slow'), `sleep 0.7\n${DOCUMENT}`);
  process.env['UNDERPEEL_ENGINE_TIMEOUT'] = '1';
  const release = await acquire(join(dir, 'underpeel'), 1, () => false) as () => void;
  await assert.rejects(readNode('a.fig', '1:2'), {
    message: 'another underpeel process used the engine for more than 1 s: run the command again after it, '
      + 'or set UNDERPEEL_ENGINE_TIMEOUT to a larger number of seconds',
  });
  setTimeout(release, 600);
  assert.equal((await readNode('a.fig', '1:2')).id, '1:2');
});

test('a cancel while a call waits for the turn ends it, and no engine starts', async () => {
  const log = join(dir, 'waiting.log');
  process.env['UNDERPEEL_ENGINE'] = writeScript(join(dir, 'waiting'), stuck(log));
  const release = await acquire(join(dir, 'underpeel'), 1, () => false) as () => void;
  const call = readNode('a.fig', '1:2');
  setTimeout(stopEngines, 100);
  await assert.rejects(call, Cancelled);
  release();
  assert.equal(existsSync(log), false);
});

test('the turn is free after a time limit, a signal and a failure', { timeout: 60_000 }, async () => {
  const log = join(dir, 'free.log');
  const engine = writeScript(join(dir, 'free'), stuck(log));
  const free = async () => {
    const release = await acquire(join(dir, 'underpeel'), 0, () => false);
    assert.ok(typeof release === 'function');
    release();
  };
  process.env['UNDERPEEL_ENGINE'] = engine;
  process.env['UNDERPEEL_ENGINE_TIMEOUT'] = '0.3';
  await assert.rejects(readNode('a.fig', '1:2'), /did not answer/);
  await free();
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    const before = engines(log).length;
    const cli = spawn(process.execPath, ['src/cli.ts', 'tree', 'a.fig'], { stdio: 'ignore', env: { ...inherited, UNDERPEEL_ENGINE: engine } });
    const closed = new Promise(resolve => cli.once('close', resolve));
    await until(() => engines(log).length > before, 'the engine started');
    cli.kill(signal);
    await closed;
    const turns = readdirSync(join(dir, 'underpeel'));
    assert.deepEqual(turns.map(name => readFileSync(join(dir, 'underpeel', name), 'utf8')), ['free']);
  }
  process.env['UNDERPEEL_ENGINE'] = writeScript(join(dir, 'broken'), 'exit 1');
  await assert.rejects(readNode('a.fig', '1:2'));
  await free();
});

test('an engine that cannot start is an error that names it', async () => {
  process.env['UNDERPEEL_ENGINE'] = '/no/engine';
  await assert.rejects(readNode('a.fig', '1:2'), /^Error: the engine cannot start: \/no\/engine/);
});

test('the engine starts only after the turn names it', linux, async () => {
  // underpeel ended before it said so: the input ends with no line.
  for (const [input, expected] of [['', ''], ['go\n', 'started']]) {
    const shell = spawn('/bin/sh', ['-c', LIMITED, 'underpeel', '8000000', '/bin/echo', 'started'], { stdio: ['pipe', 'pipe', 'inherit'] });
    shell.stdin.end(input);
    let said = '';
    shell.stdout.on('data', data => { said += data; });
    await new Promise(resolve => shell.once('close', resolve));
    assert.equal(said.trim(), expected);
  }
  // An engine that runs is always one that the turn names.
  const log = join(dir, 'named.log');
  process.env['UNDERPEEL_ENGINE'] = writeScript(join(dir, 'named'), `cat '${join(dir, 'underpeel')}'/turn.* >> '${log}'\necho "$$" >> '${log}'\n${DOCUMENT}`);
  await readNode('a.fig', '1:2');
  const said = readFileSync(log, 'utf8'), end = said.lastIndexOf(']') + 1;
  assert.equal((JSON.parse(said.slice(0, end)) as { pid: number }[])[1]!.pid, Number(said.slice(end)));
});

test('after a SIGKILL of underpeel, its engine keeps the turn, and is stopped after its time limit', { timeout: 60_000 }, async () => {
  const log = join(dir, 'orphan.log');
  const engine = writeScript(join(dir, 'orphan'), stuck(log));
  const cli = spawn(process.execPath, ['src/cli.ts', 'tree', 'a.fig'],
    { stdio: ['ignore', 'ignore', 'inherit'], env: { ...inherited, UNDERPEEL_ENGINE: engine } });
  const closed = new Promise(resolve => cli.once('close', resolve));
  await until(() => engines(log).length === 1, 'the engine started');
  const [orphan] = engines(log);
  const folder = join(dir, 'underpeel');
  // On macOS the start time comes some milliseconds after the engine.
  await until(() => readdirSync(folder).some(name => name.startsWith('turn.')
    && (JSON.parse(readFileSync(join(folder, name), 'utf8')) as { start?: string }[])[1]?.start), 'the turn has the start time of the engine');
  cli.kill('SIGKILL');
  await closed;
  assert.equal(await acquire(folder, 0.3, () => false), 'late');
  assert.equal(alive(orphan!.pid), true);
  assert.equal(orphanIn(folder), orphan!.pid);
  process.env['UNDERPEEL_ENGINE'] = engine;
  process.env['UNDERPEEL_ENGINE_TIMEOUT'] = '0.3';
  await assert.rejects(readNode('a.fig', '1:2'), new RegExp(`still runs, as process ${orphan!.pid}: stop that process`));
  delete process.env['UNDERPEEL_ENGINE_TIMEOUT'];
  const turn = join(folder, readdirSync(folder).find(name => name.startsWith('turn.'))!);
  const names = JSON.parse(readFileSync(turn, 'utf8')) as { start: string; until: number }[];
  const past = (start: string): void =>
    writeFileSync(turn, JSON.stringify([names[0], { ...names[1], start, until: Date.now() - 1 }]));
  // The same id with another start is another program: no error names it, and it is never stopped.
  writeFileSync(turn, JSON.stringify([names[0], { ...names[1], start: '1' }]));
  assert.equal(orphanIn(folder), undefined);
  past('1');
  const other = await acquire(folder, 5, () => false);
  assert.ok(typeof other === 'function');
  assert.equal(alive(orphan!.pid), true);
  other();
  rmSync(join(folder, readdirSync(folder).find(name => name.startsWith('turn.'))!));
  past(names[1]!.start);
  const release = await acquire(join(dir, 'underpeel'), 5, () => false);
  assert.ok(typeof release === 'function');
  await until(() => !alive(orphan!.pid), 'the engine was stopped');
  release();
});
