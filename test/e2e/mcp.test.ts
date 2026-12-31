import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { after, test } from 'node:test';
import { text } from 'node:stream/consumers';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const SAMPLE = 'samples/simple-design-system.fig';
const FOOTER = '175:4454';
const run = promisify(execFile);

assert.ok(existsSync(SAMPLE), 'run `npm run samples` first');

const client = new Client({ name: 'test', version: '1.0.0' });
await client.connect(new StdioClientTransport({ command: process.execPath, args: ['src/cli.ts', 'mcp'] }));
after(() => client.close());

async function call(name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  const { content, isError } = await client.callTool({ name, arguments: args });
  const [first] = content;
  assert.ok(first?.type === 'text');
  return { text: first.text, isError: isError === true };
}

const measureFooter = () => call('measure', { file: SAMPLE, node: FOOTER });

test('a client lists the tools and measures the footer with the text of the CLI', async () => {
  assert.deepEqual((await client.listTools()).tools.map(t => t.name), ['find', 'tree', 'screens', 'compare', 'measure', 'props', 'tokens', 'audit', 'render', 'review']);
  const { stdout } = await run(process.execPath, ['src/cli.ts', 'measure', SAMPLE, FOOTER]);
  const measured = await measureFooter();
  assert.equal(`${measured.text}\n`, stdout);
  assert.match(measured.text, /y Title → Text Link List Item: 28 = 16 padding in Title \+ 12 gap/);
});

test('a usage error and a missing file are errors of the tool, and the server stays up', async () => {
  const usage = await call('find', { file: SAMPLE, query: ' ' });
  assert.deepEqual(usage, { text: 'find needs a file and a query', isError: true });
  const missing = await call('measure', { file: 'none.fig', node: FOOTER });
  assert.ok(missing.isError);
  assert.match(missing.text, /none\.fig/);
  assert.equal((await measureFooter()).isError, false);
});

test('only the protocol goes to stdout, and the server ends with its input', { timeout: 30_000 }, async t => {
  const server = spawn(process.execPath, ['src/cli.ts', 'mcp'], { stdio: ['pipe', 'pipe', 'inherit'] });
  t.after(() => server.kill('SIGKILL'));
  const output = text(server.stdout);
  server.stdin.write(`${JSON.stringify({
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'raw', version: '1.0.0' } },
  })}\n`);
  server.stdout.once('data', () => server.stdin.end());
  const code = await new Promise(resolve => server.once('close', resolve));
  assert.equal(code, 0);
  const lines = (await output).split('\n');
  assert.equal(lines.pop(), '');
  assert.deepEqual(lines.map(line => (JSON.parse(line) as { id: number }).id), [1]);
});
