import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { after, test } from 'node:test';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const SDS = resolve('samples/simple-design-system.fig');
const CLI = resolve('src/cli.ts');
/** A made key: the sample does not say the key that it has in Figma. */
const link = (node: string, key = 'SdsKey') => `https://www.figma.com/design/${key}/Simple-Design-System?node-id=${node}&t=a-1`;
const FLOW = link('227-17739');
const FOOTER = link('175-4454');

assert.ok(existsSync(SDS), 'run `npm run samples` first');

const project = realpathSync(mkdtempSync(join(tmpdir(), 'underpeel-link-')));
const file = relative(project, SDS);
writeFileSync(join(project, 'underpeel.json'), JSON.stringify({ files: { SdsKey: file } }));

const client = new Client({ name: 'test', version: '1.0.0' });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [CLI, 'mcp'], cwd: project }));
after(async () => {
  await client.close();
  rmSync(project, { recursive: true, force: true });
});

const run = promisify(execFile);
const cli = async (...args: string[]) => (await run(process.execPath, [CLI, ...args], { cwd: project })).stdout;
async function mcp(name: string, args: Record<string, unknown>): Promise<string> {
  const [first] = (await client.callTool({ name, arguments: args })).content;
  assert.ok(first?.type === 'text');
  return `${first.text}\n`;
}

test('screens takes the link alone, says the date of the copy, and its next commands run', async () => {
  const output = await cli('screens', FLOW);
  assert.match(output, /^227:17739 .*: 4 screens, .*, file date \d{4}-\d{2}-\d{2}\n/);
  assert.equal(await mcp('screens', { nodes: [FLOW] }), output);
  // The next commands have the link, never the path of the .fig: that one can be out of what the agent may read.
  assert.ok(!output.includes(file));
  const [, props] = /underpeel props '([^']+)'; underpeel measure/.exec(output)!;
  assert.match(props!, /^https:\/\/www\.figma\.com\/design\/SdsKey\/Simple-Design-System\?node-id=\d+-\d+$/);
  const answer = await cli('props', props!);
  assert.ok(!answer.includes(file));
  assert.match(answer, /spaces: underpeel measure '/);
  const [, base, others] = /underpeel compare '([^']+)' ([^;]+);/.exec(output)!;
  assert.match(await cli('compare', base!, ...others!.split(' ')), /^base /);
});

test('measure and props take the link alone, with the answer of the file and the id', async () => {
  for (const command of ['measure', 'props']) {
    const output = await cli(command, FOOTER);
    // The same answer, with the link in the suggested command in place of the path.
    const given = await cli(command, file, '175:4454');
    assert.equal(output, given.replace(`${file} 175:4454`, "'https://www.figma.com/design/SdsKey/Simple-Design-System?node-id=175-4454'"), command);
    assert.equal(await mcp(command, { node: FOOTER }), output, command);
  }
  assert.match(await cli('measure', FOOTER), /y Title → Text Link List Item: 28 = 16 padding in Title \+ 12 gap/);
});

test('the engine searches inside the node, and compare and tree take a section to screens', async () => {
  const footer = await mcp('find', { file: link('175-4454'), query: 'Explore' });
  assert.match(footer, /^I175:4454;\S+ TEXT Text Strong "Explore" .* in 175:4613\n$/);
  assert.equal(await mcp('find', { file: link('227-17739').replace(/\?.*/, ''), node: '175-4454', query: 'Explore' }), footer);
  assert.match(await mcp('find', { node: FLOW, query: 'Explore' }), /^no results for "Explore" inside 227:17739/);
  // Each result says its screen: the texts of the cookie dialog are in the desktop one and in the mobile one.
  const cookies = await mcp('find', { node: FLOW, query: 'cookie' });
  assert.match(cookies, /^in 321:9427 768x480 /m);
  assert.match(cookies, /^in 321:9718 375x812 /m);
  assert.match(await mcp('tree', { node: FLOW, depth: 2 }), /321:9427 FRAME .*, text "🍪 We use cookies!"\n/);
  assert.match(await mcp('tree', { file: link('227-17739').replace(/\?.*/, ''), node: '227-17739', depth: 3 }), /^first: underpeel screens 'https:/);
  await assert.rejects(cli('compare', FLOW, '321:9427', '321:9718'),
    { code: 1, stderr: /run: underpeel compare 'https:\/\/www\.figma\.com\/design\/SdsKey\/Simple-Design-System\?node-id=321-9427' 321:9718\n$/ });
  assert.match(await cli('compare', link('321-9427'), '321:9718'), /^base 321:9427 /);
});

test('a link of another file is an error, never an answer', async () => {
  await assert.rejects(cli('measure', link('175-4454', 'Other')), { code: 1, stdout: '', stderr: /add "Other": "path\/to\/copy\.fig" to "files"\n$/ });
  assert.match(await mcp('measure', { node: link('175-4454', 'Other') }), /add "Other"/);
});
