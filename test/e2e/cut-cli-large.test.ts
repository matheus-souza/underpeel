/** A large file through the CLI. The engine reads only cuts of it: the whole file can need much memory. */
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { cli } from './cut-cli.ts';
import { cutDir } from './cut.ts';

const file = 'samples/material3.fig';
const nodes = ['55868:2553', '58424:25894', '57998:47292', '54061:37012'];
// `npm run samples:large` gets the file, which is optional.
const skip = !existsSync(file) && 'no large sample';
/** With the cut off, or after a cut that fails, the engine takes the whole file and ends at this limit. */
const LIMIT = { UNDERPEEL_MEMORY: '900' };

for (const node of nodes) {
  test(`material3 ${node}: measure, props and render work on a cut`, { skip }, async () => {
    const out = join(await cutDir(), 'node.png');
    for (const args of [['measure', file, node], ['props', file, node], ['render', file, node, out]]) {
      const answer = await cli(args, LIMIT);
      assert.ok(!answer.startsWith('failed'), answer);
    }
    assert.ok(statSync(out).size > 0);
  });
}

test('material3: compare works on a cut', { skip }, async () => {
  const answer = await cli(['compare', file, ...nodes], LIMIT);
  assert.ok(!answer.startsWith('failed'), answer);
});
