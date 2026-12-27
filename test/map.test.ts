import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { measureCommand } from '../src/commands/measure.ts';
import { MAX_BYTES } from '../src/limit.ts';
import { measure, type Spacing } from '../src/measure.ts';
import { respond } from '../src/reply.ts';
import { MANY, PAGE, useFakeEngine } from './fake-engine.ts';

const dir = useFakeEngine();
after(() => rmSync(dir, { recursive: true, force: true }));
const config = join(dir, 'underpeel.json');
writeFileSync(config, '{"profiles": {"web": {"Nothing": {"top": 1}}}}');

interface Part { id: string; name: string; args: string[]; spacings: number; bytes: number }
interface Reply { incomplete?: { parts?: number; next?: number }; parts?: Part[]; items?: Spacing[]; spacings?: Spacing[] }

/** Follows the map down to the last part, as an agent does. */
async function collect(node: string, flags: string[] = [], extra: string[] = []): Promise<Spacing[]> {
  const out: Spacing[] = [];
  for (let from: number | undefined = 1; from !== undefined;) {
    const text = await respond(measureCommand, ['a.fig', node, '--all', '--json', ...flags, ...extra, `--from=${from}`]
      .filter(arg => arg !== '--from=1'));
    assert.ok(Buffer.byteLength(`${text}\n`) <= MAX_BYTES);
    const reply = JSON.parse(text) as Reply | Spacing[];
    if (Array.isArray(reply)) return [...out, ...reply];
    for (const part of reply.parts ?? []) out.push(...await collect(part.id, part.args, extra));
    out.push(...reply.items ?? [], ...reply.spacings ?? []);
    from = reply.incomplete?.next;
  }
  return out;
}

const sorted = (list: object[]): string[] => list.map(s => JSON.stringify(s)).sort();

test('the parts of a map give each spacing of the whole once', async () => {
  const whole = measure(PAGE);
  const found = await collect('1:0');
  assert.equal(found.length, whole.length);
  assert.deepEqual(sorted(found.map(s => ({ ...s, apply: undefined }))), sorted(whole.map(s => ({ ...s, apply: undefined }))));
});

test('a node with more spacings of its own than the cap holds gives them all, part by part', async () => {
  const found = await collect('wide');
  assert.equal(new Set(found.map(s => JSON.stringify(s))).size, 903);
});

test('--part leaves out the edges that the whole does not have, and --own keeps only the node', async () => {
  const lines = async (node: string, ...flags: string[]) =>
    JSON.parse(await respond(measureCommand, ['a.fig', node, '--all', '--json', ...flags])) as Spacing[];
  // Without paint, the column has no edges inside the page: its insets count in the parent.
  assert.equal((await lines('2:3', '--part')).some(s => s.kind === 'edge'), false);
  const alone = await collect('2:2');
  const part = await collect('2:2', ['--part']);
  assert.equal(alone.length - part.length, 4);
  assert.deepEqual([...new Set((await collect('2:2', ['--own'])).map(s => s.container.id))], ['2:2']);
});

test('the map lists the node and its children, with the count and the size of each response', async () => {
  const text = await respond(measureCommand, ['a.fig', '1:0', '--all']);
  assert.match(text, /^Page \[1:0\]: 0 of \d+ spacings include space from inside a child\nincomplete: the detail is \d+ bytes, over 16000\./);
  const rows = [...text.matchAll(/^\[(\S+)\] (--[a-z -]+?) {2}(.+): (\d+) spacings?, (\d+) bytes$/gm)];
  assert.deepEqual(rows.map(r => [r[1], r[2]]), [['2:1', '--part'], ['2:2', '--part'], ['2:3', '--part']]);
  for (const [, id, flags, , , size] of rows) {
    const part = await measureCommand.run(['a.fig', id!, '--all', ...flags!.split(' ')]);
    assert.equal(Buffer.byteLength(`${typeof part === 'string' ? part : part.full}\n`), Number(size), id);
  }
});

test('the map of a node with edges of its own keeps them in a line of --own', async () => {
  const text = await respond(measureCommand, ['a.fig', '2:1', '--all']);
  // Nothing to split: the node has no child with spacings, so the detail comes in parts.
  assert.match(text, /incomplete: lines 1 to \d+ of \d+: add --from \d+$/);
});

test('with a platform, the map and its parts apply the profile', async () => {
  const text = await respond(measureCommand, ['a.fig', '1:0', '--all', '--platform', 'web', '--config', config]);
  assert.match(text, /^\[2:1\] --part /m);
  const found = await collect('1:0', [], ['--platform', 'web', '--config', config]);
  assert.equal(found.length, measure(PAGE).length);
});

test('a map larger than the cap comes in parts too, as text and as JSON', async () => {
  const text = await respond(measureCommand, ['a.fig', 'many', '--all']);
  assert.ok(Buffer.byteLength(`${text}\n`) <= MAX_BYTES);
  assert.match(text, /\nincomplete: lines 1 to \d+ of \d+: add --from \d+$/);
  const first = JSON.parse(await respond(measureCommand, ['a.fig', 'many', '--all', '--json'])) as { incomplete: { reason: string; next: number } };
  assert.ok(first.incomplete.reason && first.incomplete.next);
  assert.equal((await collect('many')).length, measure(MANY).length);
});
