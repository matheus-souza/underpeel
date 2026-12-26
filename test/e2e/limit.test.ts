import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { promisify } from 'node:util';
import type { Command } from '../../src/command.ts';
import { auditCommand } from '../../src/commands/audit.ts';
import { findCommand } from '../../src/commands/find.ts';
import { measureCommand } from '../../src/commands/measure.ts';
import { reviewCommand } from '../../src/commands/review.ts';
import { treeCommand } from '../../src/commands/tree.ts';
import { listPages, readNode } from '../../src/engine.ts';
import { measure, withApply, type Spacing } from '../../src/measure.ts';
import { respond } from '../../src/reply.ts';
import { encode } from './png.ts';

const SDS = 'samples/simple-design-system.fig';
const PLAYGROUND = 'samples/auto-layout-playground.fig';
/** The pages that do not fit in one response. */
const LARGE: [string, string][] = [[SDS, '348:13000'], [PLAYGROUND, '2411:1174'], [PLAYGROUND, '1620:1097']];
/** Written here, and not taken from the code: no change of the code can move it. */
const MAX_BYTES = 16_000;

assert.ok(existsSync(SDS) && existsSync(PLAYGROUND), 'run `npm run samples` first');
const dir = await mkdtemp(join(tmpdir(), 'underpeel-limit-'));
after(() => rm(dir, { recursive: true, force: true }));

/**
 * These tests ask the same pages many times. The engine runs once for each question, and its answer is kept in `dir`.
 * The review is left out: it writes its own temporary files.
 */
const figlens = join(dirname(createRequire(import.meta.url).resolve('@runkids/figlens/package.json')), 'bin', 'figlens.js');
const cached = join(dir, 'engine');
await writeFile(cached, `#!/bin/sh
if [ "$1" = compare-image ]; then exec '${process.execPath}' '${figlens}' "$@"; fi
key='${dir}'/$(printf '%s\\n' "$@" | cksum | tr ' ' -)
if [ ! -f "$key" ]; then '${process.execPath}' '${figlens}' "$@" > "$key.part" && mv "$key.part" "$key" || exit 1; fi
cat "$key"
`);
await chmod(cached, 0o755);
process.env['UNDERPEEL_ENGINE'] = cached;

/** Reads many nodes with one decode of the file, and keeps each answer as if it was asked alone. */
async function prepare(file: string, ids: string[]): Promise<void> {
  const { stdout } = await promisify(execFile)(process.execPath, [figlens, 'nodes', file, '--ids', ...ids], { maxBuffer: 1024 ** 3 });
  for (const line of stdout.trimEnd().split('\n')) {
    const { nodeId, error } = JSON.parse(line) as { nodeId: string; error?: string };
    assert.equal(error, undefined);
    // The same key as the script above.
    const key = execFileSync('cksum', { input: ['nodes', file, nodeId].map(a => `${a}\n`).join('') }).toString().trim().replace(' ', '-');
    writeFileSync(join(dir, key), line);
  }
}

const config = join(dir, 'underpeel.json');
await writeFile(config, JSON.stringify({ scale: [0], profiles: { web: { 'Text Link List Item': { top: 4 } } } }));
const capture = join(dir, 'blank.png');
await writeFile(capture, encode({ width: 1200, height: 468, data: Buffer.alloc(1200 * 468 * 4, 128) }));

const largest = new Map<string, number>();
async function ask(name: string, command: Command, args: string[]): Promise<string> {
  const text = await respond(command, args);
  const size = Buffer.byteLength(`${text}\n`);
  assert.ok(size <= MAX_BYTES, `${name} ${args.join(' ')}: ${size} bytes`);
  if (args.includes('--json')) JSON.parse(text);
  largest.set(name, Math.max(size, largest.get(name) ?? 0));
  return text;
}

test('no command passes 16,000 bytes on any page of the two public files', async t => {
  for (const file of [SDS, PLAYGROUND]) {
    await ask('tree', treeCommand, [file]);
    for (const { id } of await listPages(file)) {
      for (const json of [[], ['--json']]) {
        for (const all of [[], ['--all']]) await ask('measure', measureCommand, [file, id, ...all, ...json]);
        await ask('measure --platform', measureCommand, [file, id, '--platform', 'web', '--config', config, '--all', ...json]);
        await ask('audit (scale)', auditCommand, [file, id, '--config', config, ...json]);
        await ask('audit', auditCommand, [file, id, '--all', ...json]);
        await ask('tree', treeCommand, [file, id, '--depth', '20', ...json]);
      }
      await ask('tree', treeCommand, [file, id]);
    }
    for (const json of [[], ['--json']]) await ask('find', findCommand, [file, 'a', '--limit', '200', ...json]);
  }
  for (const json of [[], ['--json']]) {
    await ask('review', reviewCommand, [SDS, '175:4454', capture, '--limit', '50', '--strict', ...json]);
  }
  for (const [name, size] of largest) t.diagnostic(`${name}: ${size} bytes`);
});

interface Part { id: string; args: string[] }
interface Reply { incomplete?: { next?: number }; parts?: Part[]; items?: Spacing[] }

/** Follows the map down to the last part, as an agent does. */
async function collect(file: string, node: string, flags: string[]): Promise<Spacing[]> {
  const out: Spacing[] = [];
  for (let from: number | undefined = 1; from !== undefined;) {
    const page = from === 1 ? [] : [`--from=${from}`];
    const text = await ask('measure (part)', measureCommand, [file, node, '--all', '--json', ...flags, ...page]);
    const reply = JSON.parse(text) as Reply | Spacing[];
    if (Array.isArray(reply)) return [...out, ...reply];
    if (reply.parts) await prepare(file, reply.parts.map(part => part.id));
    for (const part of reply.parts ?? []) out.push(...await collect(file, part.id, part.args));
    out.push(...reply.items ?? []);
    from = reply.incomplete?.next;
  }
  return out;
}

const sorted = (list: Spacing[]): string[] => list.map(s => JSON.stringify(s)).sort();

test('from the map, each spacing of a large page comes once: the parts add up to the whole', async t => {
  for (const [file, page] of LARGE) {
    const whole = measure(await readNode(file, page)).map(withApply);
    assert.ok(Buffer.byteLength(JSON.stringify(whole)) > MAX_BYTES, `${page} fits in one response`);
    const found = await collect(file, page, []);
    assert.equal(found.length, whole.length, page);
    assert.deepEqual(sorted(found), sorted(whole), page);
    t.diagnostic(`${page}: ${found.length} spacings, each once`);
  }
});
