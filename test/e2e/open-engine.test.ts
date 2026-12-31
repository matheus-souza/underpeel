import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const file = 'samples/simple-design-system.fig';
const run = promisify(execFile);
const env = { ...process.env as Record<string, string>, UNDERPEEL_CACHE: 'off', UNDERPEEL_DEBUG: '1' };

test('the open engine of the MCP server gives the text of the CLI', { timeout: 60_000 }, async () => {
  const client = new Client({ name: 'test', version: '1.0.0' });
  const transport = new StdioClientTransport({ command: process.execPath, args: ['src/cli.ts', 'mcp'], env, stderr: 'pipe' });
  let said = '';
  transport.stderr?.on('data', (data: Buffer) => { said += data.toString(); });
  await client.connect(transport);
  try {
    for (const [input, flags] of [
      [{ query: 'button' }, []], [{ query: 'Sign in', limit: 40 }, ['--limit', '40']], [{ query: '-x' }, []],
      [{ query: 'menu', type: 'component' }, ['--type', 'component']], [{ query: 'button', node: '348:13000' }, ['--node', '348:13000']],
    ] as [Record<string, unknown>, string[]][]) {
      const { content } = await client.callTool({ name: 'find', arguments: { file, ...input } });
      const query = String(input['query']);
      const { stdout } = await run(process.execPath, ['src/cli.ts', 'find', ...flags, '--', file, query], { env });
      assert.equal(`${(content[0] as { text: string }).text}\n`, stdout, query);
    }
  } finally {
    await client.close();
  }
  assert.match(said, /search: the open engine answered/);
  // With little free memory, each answer ends the engine.
  assert.ok(said.split('opening an engine').length - 1 >= 1);
});

test('the server ends with its input also with an open engine', { timeout: 60_000 }, async t => {
  const server = spawn(process.execPath, ['src/cli.ts', 'mcp'], { stdio: ['pipe', 'pipe', 'ignore'], env });
  t.after(() => server.kill('SIGKILL'));
  const send = (message: object): boolean => server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'raw', version: '1.0.0' } } });
  send({ method: 'notifications/initialized' });
  send({ id: 2, method: 'tools/call', params: { name: 'find', arguments: { file, query: 'button' } } });
  let out = '';
  server.stdout.on('data', (data: Buffer) => {
    out += data.toString();
    if (out.includes('"id":2')) server.stdin.end();
  });
  assert.equal(await new Promise(resolve => server.once('close', resolve)), 0);
});
