import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { auditCommand } from '../src/commands/audit.ts';

const dir = mkdtempSync(join(tmpdir(), 'underpeel-audit-command-'));
// The turn of the engine stays out of the cache of the person.
process.env['XDG_CACHE_HOME'] = dir;
const home = process.cwd();
after(() => {
  process.chdir(home);
  rmSync(dir, { recursive: true, force: true });
});

const box = (y: number, height: number) => ({ x: 0, y, width: 100, height });
const text = (id: string, y: number) => ({ id, name: id, type: 'TEXT', absoluteBoundingBox: box(y, 10) });
const document = {
  id: '1:1', name: 'List', type: 'FRAME', layoutMode: 'VERTICAL', itemSpacing: 8,
  absoluteBoundingBox: box(0, 28), children: [text('1:2', 0), text('1:3', 18)],
};
const float = (id: string, scopes: string[], valuesByMode: object) => ({ id, resolvedType: 'FLOAT', scopes, valuesByMode });
const variables = {
  variables: [
    float('v:1', ['GAP'], { a: 16, b: 24 }),
    float('v:2', ['GAP'], { a: { type: 'VARIABLE_ALIAS', id: 'v:5' } }),
    float('v:3', ['GAP'], { a: -4, b: { type: 'VARIABLE_ALIAS', id: 'v:3' }, c: { type: 'VARIABLE_ALIAS', id: 'gone' } }),
    float('v:4', ['ALL_SCOPES'], { a: 99 }),
    float('v:5', ['CORNER_RADIUS'], { a: 8 }),
    { ...float('v:6', ['GAP'], { a: 'x' }), resolvedType: 'STRING' },
  ],
};
writeFileSync(join(dir, 'nodes.json'), JSON.stringify({ document }));
writeFileSync(join(dir, 'variables.json'), JSON.stringify(variables));
/** A fake engine that logs each command and answers it from a file. */
const engine = join(dir, 'engine');
writeFileSync(engine, `#!/bin/sh\necho "$1" >> '${join(dir, 'log')}'\ncat '${dir}'/"$1".json\n`);
chmodSync(engine, 0o755);
process.env['UNDERPEEL_ENGINE'] = engine;
process.chdir(dir);

async function audit(...args: string[]): Promise<{ out: string; engine: string }> {
  writeFileSync(join(dir, 'log'), '');
  const out = await auditCommand.run(['a.fig', '1:1', ...args]);
  return { out, engine: readFileSync(join(dir, 'log'), 'utf8').trim().replaceAll('\n', ' ') };
}

const LIST = [
  'List [1:1]: no scale, 2 values in 5 declared spacings',
  'gap variables in this file: 8, 16, 24',
  '0 ×4: List [1:1] top → 1:2',
  '8 ×1: List [1:1] y 1:2 → 1:3',
].join('\n');

test('without underpeel.json, lists the values and the gap variables of the file', async () => {
  assert.deepEqual(await audit(), { out: LIST, engine: 'nodes variables' });
});

test('an underpeel.json without "scale" gives the same list', async () => {
  writeFileSync(join(dir, 'underpeel.json'), '{}');
  assert.equal((await audit()).out, LIST);
  const json = JSON.parse((await audit('--json')).out) as { values: { value: number; count: number }[]; variables: number[] };
  assert.deepEqual(json.values.map(v => [v.value, v.count]), [[0, 4], [8, 1]]);
  assert.deepEqual(json.variables, [8, 16, 24]);
});

test('when the variables cannot be read, the values stay and one line says why', async () => {
  writeFileSync(join(dir, 'underpeel.json'), '{}');
  const failing = join(dir, 'failing');
  writeFileSync(failing, `#!/bin/sh\nif [ "$1" = variables ]; then printf 'no variables here\\n    at decode\\n' >&2; exit 1; fi\ncat '${dir}'/"$1".json\n`);
  chmodSync(failing, 0o755);
  process.env['UNDERPEEL_ENGINE'] = failing;
  try {
    assert.equal((await audit()).out, LIST.replace('gap variables in this file: 8, 16, 24', 'gap variables: not read (figlens: no variables here)'));
    const json = JSON.parse((await audit('--json')).out) as { values: unknown[]; variables: null; variablesError: string };
    assert.deepEqual([json.values.length, json.variables, json.variablesError], [2, null, 'figlens: no variables here']);
  } finally {
    process.env['UNDERPEEL_ENGINE'] = engine;
  }
});

test('with a scale, the output is as before, --all changes nothing and the variables are not read', async () => {
  writeFileSync(join(dir, 'underpeel.json'), '{"scale": [0, 4]}');
  const expected = { out: 'List [1:1]: 1 of 5 spacings off scale\nList [1:1] y 1:2 → 1:3: 8, scale 4', engine: 'nodes' };
  assert.deepEqual(await audit(), expected);
  assert.deepEqual(await audit('--all'), expected);
  assert.equal((await audit('--json')).out, '{"deviations":[{"spacing":' + JSON.stringify({
    kind: 'pair', container: { id: '1:1', name: 'List' }, axis: 'y', from: { id: '1:2', name: '1:2' }, to: { id: '1:3', name: '1:3' },
    visual: 8, gap: 8, fromInset: { total: 0, padding: 0 }, toInset: { total: 0, padding: 0 }, gapSource: 'declared',
  }) + ',"nearest":[4]}],"checked":5,"skipped":0}');
});

test('a config that was asked for and does not exist still fails', async () => {
  await assert.rejects(audit('--config', 'nope.json'), /cannot read .*nope\.json/);
});
