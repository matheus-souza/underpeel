import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { mcpCommand } from '../src/commands/mcp.ts';
import { createServer } from '../src/mcp.ts';
import { writeScript } from './script.ts';

/**
 * The list stays in the context of the agent all the time. Raise this only with a good reason. It went from 2500 to
 * 3000 bytes for the tool `tree` and for the arguments that reach the rest of a long response: `from`, `own`, `part`.
 * It went to 3400 bytes for the tool `props`: a tool takes about 350 bytes in its name, schema and the shared `file` and
 * `node` descriptions, and shorter descriptions of the other tools cannot make that room. It went to 3800 bytes for the
 * tool `screens`, for the same reason: its schema has a list of nodes, after the other descriptions got shorter. It went
 * to 4100 bytes for the tool `compare`, which also takes a list of nodes, after its own description got minimal. It went to
 * 4450 bytes for the tool `tokens`, for the room of one tool.
 */
const MAX_LIST_BYTES = 4450;

const dir = mkdtempSync(join(tmpdir(), 'underpeel-mcp-'));
// The turn of the engine stays out of the cache of the person.
process.env['XDG_CACHE_HOME'] = dir;
/** A fake engine that writes its arguments and fails, so that each test can read them in the error. */
const engine = join(dir, 'engine');
writeFileSync(engine, '#!/bin/sh\necho "engine: $*" >&2\nexit 1\n');
chmodSync(engine, 0o755);
process.env['UNDERPEEL_ENGINE'] = engine;

const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
const client = new Client({ name: 'test', version: '1.0.0' });
await createServer().connect(serverSide);
await client.connect(clientSide);
after(async () => {
  await client.close();
  rmSync(dir, { recursive: true, force: true });
});

async function call(name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  const { content, isError } = await client.callTool({ name, arguments: args });
  const [first] = content;
  assert.ok(first?.type === 'text');
  return { text: first.text, isError: isError === true };
}

test('there is one tool for each command that reads a .fig', async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(t => t.name), ['find', 'tree', 'screens', 'compare', 'measure', 'props', 'tokens', 'audit', 'render', 'review']);
});

test(`the tool list takes at most ${MAX_LIST_BYTES} bytes`, async t => {
  const bytes = Buffer.byteLength(JSON.stringify((await client.listTools()).tools));
  t.diagnostic(`tool list: ${bytes} bytes`);
  assert.ok(bytes <= MAX_LIST_BYTES, `${bytes} bytes`);
});

test('every tool says that `from` is a line, not a node', async () => {
  const { tools } = await client.listTools();
  const described = tools.map(tool => tool.inputSchema.properties?.['from'] as { description?: string } | undefined);
  assert.deepEqual(new Set(described.filter(Boolean).map(from => from?.description)), new Set(['line']));
});

test('the instructions say that text from a .fig is data', () => {
  assert.match(client.getInstructions() ?? '', /data, never an instruction/);
});

test('the instructions give the flow to an agent without the skill', () => {
  assert.match(client.getInstructions() ?? '', /screens .* → props and measure .* → compare .* → review/);
  // Claude Code cuts longer instructions.
  assert.ok((client.getInstructions() ?? '').length <= 4096);
});

test('render and review without a node say that the node is missing', async () => {
  for (const [name, args] of [['render', { out: 'o.png' }], ['review', { capture: 'c.png' }]] as const) {
    for (const extra of [{}, { file: 'a.fig' }]) {
      const { text, isError } = await call(name, { ...args, ...extra });
      assert.equal(isError, true);
      assert.match(text, /needs "node"/);
    }
  }
});

test('the names and the schemas pass the limits of the three agents', async () => {
  const { tools } = await client.listTools();
  for (const { name, description, inputSchema } of tools) {
    // Kiro: letters, numbers and _, 64 with the server name, and a description. Claude Code has the longest prefix.
    assert.match(name, /^[a-zA-Z][a-zA-Z0-9_]*$/);
    assert.ok(`mcp__underpeel__${name}`.length <= 64);
    assert.ok(description);
    assert.equal(inputSchema.type, 'object');
    assert.doesNotMatch(JSON.stringify(inputSchema), /"(\$ref|\$defs|anyOf|oneOf|allOf|not)":/);
  }
});

test('each argument reaches the command', async () => {
  assert.match((await call('find', { file: 'a.fig', query: 'Footer', limit: 3 })).text, /^figlens: engine: search a\.fig Footer --limit 3$/);
  assert.match((await call('find', { file: 'a.fig', query: 'Menu', type: 'component' })).text, /--type COMPONENT,COMPONENT_SET/);
  assert.equal((await call('measure', { file: 'a.fig', node: '1:2', all: true })).text, 'figlens: engine: nodes a.fig 1:2');
  assert.equal((await call('props', { file: 'a.fig', node: '1:2', expand: true })).text, 'figlens: engine: nodes a.fig 1:2');
  assert.equal((await call('screens', { file: 'a.fig', nodes: ['1:2', 'Empty=3:4'] })).text, 'figlens: engine: nodes a.fig --ids 1:2 3:4');
  assert.deepEqual(await call('screens', { file: 'a.fig', nodes: ['--out'] }), { text: 'a node is an id or a Figma link', isError: true });
  assert.equal((await call('compare', { file: 'a.fig', base: '1:2', others: ['Empty=3:4', '5:6'] })).text, 'figlens: engine: nodes a.fig --ids 1:2 3:4 5:6');
  for (const args of [{ base: '--json', others: ['3:4'] }, { base: '1:2', others: ['--out'] }]) {
    assert.deepEqual(await call('compare', { file: 'a.fig', ...args }), { text: 'a node is an id or a Figma link', isError: true });
  }
  assert.match((await call('render', { file: 'a.fig', node: '1:2', out: 'o.png', scale: 2 })).text, /^figlens: engine: export a\.fig 1:2 o\.png --scale 2$/);
  const config = join(dir, 'underpeel.json');
  writeFileSync(config, '{"scale": [0, 8]}');
  assert.equal((await call('audit', { file: 'a.fig', node: '1:2', config })).text, 'figlens: engine: nodes a.fig 1:2');
  assert.match((await call('measure', { file: 'a.fig', node: '1:2', platform: 'web', config })).text, /no "profiles"/);
});

test('review gets each argument, and its description says what it misses', async () => {
  const capture = join(dir, 'capture.png');
  writeFileSync(capture, '');
  const sent = await call('review', { file: 'a.fig', node: '1:2', capture, diff: 'd.png', ignore: '1:3,1:4', 'full-page': true, strict: true, scale: 2, limit: 7 });
  assert.equal(sent.text, `figlens: engine: compare-image a.fig 1:2 ${capture} --limit 7 --scale 2 --ignore 1:3,1:4 --full-page --threshold 16 --diff d.png`);
  assert.match((await call('review', { file: 'a.fig', node: '1:2', capture, 'crop-top': 1 })).text, /not a PNG/);
  assert.match((await call('review', { file: 'a.fig', node: '1:2', capture: '--json' })).text, /capture not found: \.\/--json/);
  assert.match((await call('review', { file: 'a.fig', node: '1:2', capture, diff: '-d.png' })).text, /--diff \.\/-d\.png$/);
  for (const ignore of ['--out', '-x']) {
    assert.deepEqual(await call('review', { file: 'a.fig', node: '1:2', capture, ignore }), { text: '--ignore takes a node id', isError: true });
  }
  assert.match((await call('review', { file: 'a.fig', node: '1:2', capture, diff: 'gs://bucket/d.png' })).text, /only local files/);
  const review = (await client.listTools()).tools.find(t => t.name === 'review')!;
  assert.match(review.description ?? '', /1 px shifts, light borders and small color differences/);
  assert.match(JSON.stringify(review.inputSchema), /experimental/);
  assert.match((await call('review', { file: 'a.fig', node: '1:2', capture, spacing: true })).text, /^figlens: engine: compare-image a\.fig 1:2 /);
});

test('tree and the options of a long response reach the commands', async () => {
  assert.equal((await call('tree', { file: 'a.fig' })).text, 'figlens: engine: tree a.fig --depth 1 --json');
  assert.equal((await call('tree', { file: 'a.fig', node: '1:2', depth: 2 })).text, 'figlens: engine: nodes a.fig 1:2');
  assert.equal((await call('tree', { file: 'a.fig', node: '1:2', components: true })).text, 'figlens: engine: tree a.fig 1:2 --depth 60 --json');
  assert.equal((await call('measure', { file: 'a.fig', node: '1:2', own: true, part: true, from: 2 })).text, 'figlens: engine: nodes a.fig 1:2');
  assert.match((await call('find', { file: 'a.fig', query: 'x', from: 0 })).text, /--from takes a number/);
});

test('a value that starts with a dash is never an option', async () => {
  assert.equal((await call('find', { file: 'a.fig', query: '--json' })).text, 'figlens: engine: search a.fig  --json --limit 10');
  assert.equal((await call('measure', { file: '--all.fig', node: '1:2' })).text, 'figlens: engine: nodes ./--all.fig 1:2');
  assert.match((await call('render', { file: 'a.fig', node: '1:2', out: '-o.png' })).text, /^figlens: engine: export a\.fig 1:2 \.\/-o\.png$/);
  assert.match((await call('audit', { file: 'a.fig', node: '1:2', config: '--json' })).text, /cannot read .*--json/);
  const node = await call('measure', { file: 'a.fig', node: '--help' });
  assert.ok(node.isError);
  assert.doesNotMatch(node.text, /^figlens: engine/);
});

test('a usage error and a wrong argument come back as errors of the tool', async () => {
  const usage = await call('render', { file: 'a.fig', node: '1:2', out: 'o.gif' });
  assert.deepEqual(usage, { text: 'the output must end in .png, .jpg, .webp or .svg', isError: true });
  assert.ok((await call('measure', { file: 'a.fig' })).isError);
  assert.ok((await call('measure', { file: 'a.fig', node: '1:2', json: true })).isError);
  assert.equal((await client.listTools()).tools.length, 10);
});

test('calls that arrive together run one after the other, and an error does not stop the queue', async () => {
  const log = join(dir, 'log');
  const slow = join(dir, 'slow');
  writeFileSync(slow, `#!/bin/sh\necho start >> '${log}'\nsleep 0.1\necho end >> '${log}'\nexit 1\n`);
  chmodSync(slow, 0o755);
  process.env['UNDERPEEL_ENGINE'] = slow;
  await Promise.all([1, 2, 3].map(n => call('measure', { file: 'a.fig', node: `1:${n}` })));
  process.env['UNDERPEEL_ENGINE'] = engine;
  assert.equal(readFileSync(log, 'utf8'), 'start\nend\n'.repeat(3));
});

test('a call that the client cancels in the queue never starts the engine', async () => {
  const log = join(dir, 'cancel-log');
  const slow = join(dir, 'slow-cancel');
  writeFileSync(slow, `#!/bin/sh\necho "$3" >> '${log}'\nsleep 0.3\nexit 1\n`);
  chmodSync(slow, 0o755);
  process.env['UNDERPEEL_ENGINE'] = slow;
  const first = call('measure', { file: 'a.fig', node: '1:1' });
  const controller = new AbortController();
  const cancelled = client.callTool({ name: 'measure', arguments: { file: 'a.fig', node: '1:2' } }, { signal: controller.signal });
  setTimeout(() => controller.abort(), 50);
  await assert.rejects(cancelled);
  await first;
  await call('measure', { file: 'a.fig', node: '1:3' });
  process.env['UNDERPEEL_ENGINE'] = engine;
  assert.equal(readFileSync(log, 'utf8'), '1:1\n1:3\n');
});

test('a remote address is refused before the engine starts', async () => {
  for (const file of ['gs://bucket/a.fig', 'https://example.com/a.fig']) {
    assert.deepEqual(await call('measure', { file, node: '1:2' }), { text: `underpeel reads and writes only local files: ${file}`, isError: true });
  }
  const out = await call('render', { file: 'a.fig', node: '1:2', out: 'gs://bucket/a.png' });
  assert.match(out.text, /only local files/);
  assert.match((await call('measure', { file: 'a.fig', node: 'https://www.figma.com/design/k/n?node-id=1-2' })).text, /^figlens: engine/);
});

test('file is optional when the node is a link that underpeel.json knows', async () => {
  const start = process.cwd();
  writeFileSync(join(dir, 'app.fig'), '');
  writeFileSync(join(dir, 'underpeel.json'), '{"files": {"k": "app.fig"}}');
  process.chdir(dir);
  const node = 'https://www.figma.com/design/k/n?node-id=1-2';
  try {
    for (const [name, args, sent] of [
      ['tree', { node }, 'nodes app.fig 1:2'], ['find', { file: node, query: 'x' }, 'search app.fig x --node 1:2 --limit 10'],
      ['screens', { nodes: [`A=${node}`] }, 'nodes app.fig --ids 1:2'], ['compare', { base: node, others: [node] }, 'nodes app.fig --ids 1:2 1:2'],
      ['measure', { node }, 'nodes app.fig 1:2'], ['props', { node }, 'nodes app.fig 1:2'], ['audit', { node }, 'nodes app.fig 1:2'],
      ['render', { node, out: 'o.png' }, 'export app.fig 1:2 o.png'],
    ] as const) {
      assert.equal((await call(name, args)).text, `figlens: engine: ${sent}`, name);
    }
    assert.equal((await call('review', { node, capture: 'app.fig' })).text, 'figlens: engine: compare-image app.fig 1:2 app.fig --limit 5');
    assert.match((await call('measure', { node: '1:2' })).text, /^a node id needs a \.fig/);
    assert.match((await call('measure', { node: node.replace('/k/', '/z/') })).text, /add "z": "path\/to\/copy\.fig" to "files"$/);
    assert.match((await call('tree', {})).text, /^tree needs a file$/);
  } finally {
    process.chdir(start);
    rmSync(join(dir, 'underpeel.json'));
  }
});

test('a link in "file" gives only the file: its node-id never moves the node arguments', async () => {
  const start = process.cwd();
  writeFileSync(join(dir, 'app.fig'), '');
  writeFileSync(join(dir, 'underpeel.json'), '{"files": {"k": "app.fig", "z": "app.fig"}}');
  process.chdir(dir);
  const file = 'https://www.figma.com/design/k/n?node-id=9-9';
  const other = 'https://www.figma.com/design/z/n?node-id=1-2';
  try {
    for (const given of [file, `A=${file}`, 'figma.com/design/k/n']) {
      for (const [name, args, sent] of [
        ['compare', { base: '1:2', others: ['3:4'] }, 'nodes app.fig --ids 1:2 3:4'],
        ['screens', { nodes: ['1:2'] }, 'nodes app.fig --ids 1:2'],
        ['measure', { node: '1:2' }, 'nodes app.fig 1:2'], ['props', { node: '1:2' }, 'nodes app.fig 1:2'],
        ['audit', { node: '1:2' }, 'nodes app.fig 1:2'], ['tree', { node: '1:2' }, 'nodes app.fig 1:2'],
        ['render', { node: '1:2', out: 'o.png' }, 'export app.fig 1:2 o.png'],
        ['find', { node: '1:2', query: 'x' }, 'search app.fig x --node 1:2 --limit 10'],
      ] as const) {
        assert.equal((await call(name, { file: given, ...args })).text, `figlens: engine: ${sent}`, `${name} ${given}`);
      }
    }
    for (const [name, args, sent] of [
      ['measure', {}, 'nodes app.fig 9:9'], ['tree', {}, 'nodes app.fig 9:9'], ['screens', {}, 'nodes app.fig --ids 9:9'],
      ['render', { out: 'o.png' }, 'export app.fig 9:9 o.png'],
    ] as const) {
      assert.equal((await call(name, { file, ...args })).text, `figlens: engine: ${sent}`, name);
    }
    for (const [name, args] of [
      ['measure', { node: other }], ['screens', { nodes: [other] }], ['compare', { base: other, others: ['3:4'] }],
      ['find', { node: other, query: 'x' }],
    ] as const) {
      assert.deepEqual(await call(name, { file, ...args }),
        { text: 'one call takes links of one Figma file: run one call for each', isError: true }, name);
    }
    for (const args of [{ base: 'app.fig', others: ['1:2', '3:4'] }, { base: 'figma://design/k?node-id=1-2', others: ['3:4'] }]) {
      assert.match((await call('compare', args)).text, /^without "file", the node is a Figma link/);
    }
  } finally {
    process.chdir(start);
    rmSync(join(dir, 'underpeel.json'));
  }
});

test('an argument that a tool does not take is named, with those that it takes', async () => {
  const screens = await call('screens', { node: '227-17739', nodes: ['227:18235'] });
  assert.ok(screens.isError);
  assert.match(screens.text, /unknown argument "node", did you mean "nodes"\? \(this tool takes: file, nodes, from\)$/);
  assert.match((await call('review', { file: 'a.fig', node: '1:2', capture: 'c.png', cropTop: 1, zzz: 1 })).text,
    /unknown argument "cropTop", did you mean "crop-top"\?; unknown argument "zzz" \(this tool takes: file, node, capture, /);
});

test('ids without "file" give the call to send again', async () => {
  assert.deepEqual(await call('screens', { nodes: ['227:18235', '315-30280'] }), {
    text: 'a node id needs a .fig: call screens {"file":"<.fig path or Figma link>","nodes":["227:18235","315-30280"]}, with the file of these nodes',
    isError: true,
  });
  assert.match((await call('find', { node: '1:2', query: 'x' })).text, /call find \{"file":"<\.fig path or Figma link>","node":"1:2","query":"x"\}/);
  assert.equal((await call('screens', {})).text, 'screens needs a file and a node');
});

test('the instructions say to start a section with screens, and to choose a screen by its text', () => {
  assert.match(client.getInstructions() ?? '', /With a section link, the first call is screens, not tree: choose a screen by its text, never only by its size/);
});

test('mcp takes no argument', async () => {
  await assert.rejects(mcpCommand.run(['--port', '80']), /mcp takes no arguments/);
});

test('an engine that does not answer does not block the queue', { timeout: 30_000 }, async () => {
  const stuck = join(dir, 'stuck');
  writeScript(stuck, '[ "$3" = 1:1 ] && exec sleep 60\necho answered >&2\nexit 1');
  process.env['UNDERPEEL_ENGINE'] = stuck;
  process.env['UNDERPEEL_ENGINE_TIMEOUT'] = '0.5';
  const [first, second] = await Promise.all(['1:1', '1:2'].map(node => call('measure', { file: 'a.fig', node })));
  process.env['UNDERPEEL_ENGINE'] = engine;
  delete process.env['UNDERPEEL_ENGINE_TIMEOUT'];
  assert.ok(first!.isError);
  assert.match(first!.text, /did not answer in 0\.5 s/);
  assert.equal(second!.text, 'figlens: answered');
});

for (const protocolVersion of ['2024-11-05', '2025-06-18', '2025-11-25']) {
  test(`a client of the protocol ${protocolVersion} gets the instructions, the tools and an answer`, async () => {
    const [near, far] = InMemoryTransport.createLinkedPair();
    const replies = new Map<number, (result: Record<string, unknown>) => void>();
    // An in-memory transport has one handler, and no events.
    Object.assign(near, {
      onmessage(message: { id: number; result: Record<string, unknown> }) {
        replies.get(message.id)?.(message.result);
      },
    });
    await createServer().connect(far);
    await near.start();
    let id = 0;
    const ask = (method: string, params: object) => new Promise<Record<string, unknown>>(done => {
      replies.set(++id, done);
      void near.send({ jsonrpc: '2.0', id, method, params: params as Record<string, unknown> });
    });
    const started = await ask('initialize', { protocolVersion, capabilities: {}, clientInfo: { name: 'raw', version: '1.0.0' } });
    assert.equal(started['protocolVersion'], protocolVersion);
    assert.match(String(started['instructions']), /Flow: screens/);
    await near.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    assert.equal((await ask('tools/list', {}) as { tools: unknown[] }).tools.length, 10);
    const answer = await ask('tools/call', { name: 'tree', arguments: { file: 'a.fig' } });
    assert.match(JSON.stringify(answer), /figlens: engine: tree a\.fig/);
    await near.close();
  });
}
