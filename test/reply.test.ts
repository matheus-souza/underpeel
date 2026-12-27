import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, linkSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { promisify } from 'node:util';
import type { Command } from '../src/command.ts';
import { auditCommand } from '../src/commands/audit.ts';
import { findCommand } from '../src/commands/find.ts';
import { measureCommand } from '../src/commands/measure.ts';
import { reviewCommand } from '../src/commands/review.ts';
import { treeCommand } from '../src/commands/tree.ts';
import { MAX_BYTES } from '../src/limit.ts';
import { respond } from '../src/reply.ts';
import { useFakeEngine } from './fake-engine.ts';

const dir = useFakeEngine();
after(() => rmSync(dir, { recursive: true, force: true }));
const fig = join(dir, 'a.fig'), capture = join(dir, 'capture.png'), config = join(dir, 'underpeel.json');
writeFileSync(fig, 'the fig');
writeFileSync(capture, '');
writeFileSync(config, '{"scale": [0]}');

const bytes = (text: string): number => Buffer.byteLength(`${text}\n`);

const LONG: [Command, string[]][] = [
  [measureCommand, [fig, '1:0', '--all']],
  [measureCommand, [fig, 'wide', '--all']],
  [auditCommand, [fig, '1:0', '--config', config]],
  [auditCommand, [fig, 'wide', '--config', config]],
  [findCommand, [fig, 'x', '--limit', '200']],
  [reviewCommand, [fig, '1:0', capture, '--limit', '50']],
];

test('no response passes the cap, as text or as JSON, and each one says that it is not complete', async () => {
  for (const [command, args] of LONG) {
    for (const json of [[], ['--json']]) {
      const text = await respond(command, [...args, ...json]);
      const label = `${command.usage[0]!.split(' ')[0]} ${args.slice(1).join(' ')} ${json.join('')}: ${bytes(text)} bytes`;
      assert.ok(bytes(text) <= MAX_BYTES, label);
      assert.match(text, json.length ? /"incomplete":/ : /incomplete: /, label);
      if (json.length) JSON.parse(text);
    }
  }
});

test('--from gives the next part of a list, in the command and in MCP form', async () => {
  const first = await respond(findCommand, [fig, 'x', '--limit', '200']);
  const next = /add --from (\d+)/.exec(first)![1]!;
  const second = await respond(findCommand, [`--from=${next}`, '--limit=200', '--', fig, 'x']);
  assert.match(second, new RegExp(`incomplete: lines ${next} to \\d+ of \\d+`));
  for (const from of ['0', 'x', '1.5']) await assert.rejects(respond(findCommand, [fig, 'x', '--from', from]), /--from takes a number/);
});

test('very long names never make a part pass the cap', async t => {
  let largest = 0;
  for (const [command, args] of [
    [measureCommand, ['huge', '--all', '--own']], [measureCommand, ['huge', '--all']],
    [treeCommand, ['huge', '--depth', '9']], [auditCommand, ['huge', '--config', config]],
  ] as const) {
    for (const json of [[], ['--json']]) {
      for (let from: number | undefined = 1; from !== undefined;) {
        const text = await respond(command, [fig, ...args, ...json, '--from', String(from)]);
        largest = Math.max(largest, bytes(text));
        assert.ok(bytes(text) <= MAX_BYTES, `${args.join(' ')} ${json.join('')} --from ${from}: ${bytes(text)} bytes`);
        const next: string | undefined = (json.length ? /"next":(\d+)/ : /add --from (\d+)$/).exec(text)?.[1];
        from = next === undefined ? undefined : Number(next);
      }
    }
  }
  t.diagnostic(`largest part with very long names: ${largest} bytes`);
});

test('the CLI keeps stdout and stderr inside the cap, also for an unknown command', async () => {
  const long = 'é'.repeat(30_000);
  for (const args of [[long], ['a\n'.repeat(30_000)], ['find', fig, 'x', `--${long}`], ['tree', fig, long]]) {
    const failed = await promisify(execFile)(process.execPath, ['src/cli.ts', ...args]).then(
      () => assert.fail('the command must fail'), (e: { stdout: string; stderr: string }) => e);
    const size = Buffer.byteLength(failed.stdout) + Buffer.byteLength(failed.stderr);
    assert.ok(size <= MAX_BYTES, `${size} bytes`);
    assert.match(failed.stderr, /^underpeel: [\s\S]*cut: \d+ bytes in all/);
  }
});

test('--out with --from is refused before a file is written', async () => {
  const out = join(dir, 'from.txt');
  await assert.rejects(respond(findCommand, [fig, 'x', '--out', out, '--from', '2']), /--out writes the whole response/);
  assert.equal(existsSync(out), false);
});

test('--out writes the whole response and returns the path, the size and the summary', async () => {
  const out = join(dir, 'whole.txt');
  const whole = await measureCommand.run([fig, '1:0', '--all']);
  assert.ok(typeof whole !== 'string');
  const text = await respond(measureCommand, [fig, '1:0', '--all', '--out', out]);
  assert.equal(readFileSync(out, 'utf8'), `${whole.full}\n`);
  assert.equal(text, `wrote ${out}: ${bytes(whole.full)} bytes, ${whole.full.split('\n').length} lines\n${whole.full.split('\n')[0]}`);
  const json = join(dir, 'whole.json');
  assert.match(await respond(findCommand, [fig, 'x', '--limit', '200', '--json', `--out=${json}`]), /bytes of JSON$/);
  assert.equal((JSON.parse(readFileSync(json, 'utf8')) as { results: unknown[] }).results.length, 200);
});

test('--out never writes over a file: not the .fig, not a link to it, not another file', async () => {
  const soft = join(dir, 'soft'), hard = join(dir, 'hard'), other = join(dir, 'other'), dangling = join(dir, 'dangling');
  symlinkSync(fig, soft);
  linkSync(fig, hard);
  writeFileSync(other, 'kept');
  symlinkSync(join(dir, 'nowhere'), dangling);
  for (const out of [fig, soft, hard, other, dangling]) {
    await assert.rejects(respond(findCommand, [fig, 'x', '--out', out]), /--out does not write over a file that exists/, out);
  }
  assert.equal(readFileSync(fig, 'utf8'), 'the fig');
  assert.equal(readFileSync(other, 'utf8'), 'kept');
  await assert.rejects(respond(findCommand, [fig, 'x', '--out', 'gs://bucket/a.txt']), /only local files/);
  await assert.rejects(respond(findCommand, [fig, 'x', '--out']), /--out needs a file/);
  await assert.rejects(respond(findCommand, [fig, 'x', '--out', '--json']), /--out needs a file/);
  await assert.rejects(respond(findCommand, [fig, 'x', '--out', join(dir, 'no', 'folder')]), /cannot write/);
});

test('<command> --help shows the help of that command, and reads nothing', async () => {
  for (const command of [measureCommand, auditCommand, findCommand, treeCommand, reviewCommand]) {
    const help = await respond(command, ['--help']);
    for (const line of command.usage) assert.ok(help.includes(`underpeel ${line}`), help);
  }
  assert.match(await respond(measureCommand, ['none.fig', '-h']), /--own/);
});

test('an error message stays inside the cap', async () => {
  const command: Command = { usage: ['x'], run: async () => { throw new Error('e\n'.repeat(MAX_BYTES)); } };
  await assert.rejects(respond(command, []), (e: Error) => Buffer.byteLength(e.message) <= MAX_BYTES);
});
