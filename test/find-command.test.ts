import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { findCommand } from '../src/commands/find.ts';

const dir = mkdtempSync(join(tmpdir(), 'underpeel-find-'));
// The turn of the engine stays out of the cache of the person.
process.env['XDG_CACHE_HOME'] = dir;
after(() => rmSync(dir, { recursive: true, force: true }));

/** A fake engine whose search stops at its deadline, with `count` results. */
function stoppedEngine(count: number): void {
  const results = Array.from({ length: count }, () => ({ ref: { nodeId: '1:2' }, type: 'TEXT', name: 'a', path: [] }));
  const reply = { results, hasMore: false, coverage: { complete: false, limits: { deadlineMs: 15000 }, reasons: [{ code: 'deadline' }] } };
  const engine = join(dir, `engine-${count}`);
  writeFileSync(engine, `#!/bin/sh\necho '${JSON.stringify(reply)}'\n`);
  chmodSync(engine, 0o755);
  process.env['UNDERPEEL_ENGINE'] = engine;
}

test('--json is also an error when the search stopped with no result', async () => {
  stoppedEngine(0);
  await assert.rejects(findCommand.run(['a.fig', 'a', '--json']), { message: 'the search stopped after 15 s: run it again' });
});

test('--json starts with a warning when the search stopped with some results', async () => {
  stoppedEngine(1);
  assert.equal(await findCommand.run(['a.fig', 'a', '--json']), JSON.stringify({
    warning: 'the search stopped after 15 s and results can be missing: run it again',
    results: [{ id: '1:2', type: 'TEXT', name: 'a', path: [] }], more: false, excluded: 0, complete: false,
  }));
});
