/** A change that a person sees must never be silent. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { readNodes } from '../../src/engine.ts';
import { KINDS, mutate, table } from '../mutation.ts';

const SDS = 'samples/simple-design-system.fig';
/** Pages in Auto Layout, desktop and mobile, and a screen without it. */
const SCREENS = ['175:6523', '175:4613', '175:5320', '562:8312', '315:30280', '321:9427'];
/** The layers of each screen that get each alteration. */
const MOST = 15;
/** Lines that say something that the alteration did not do, over all the alterations. */
const MOST_NOISE = 0;

assert.ok(existsSync(SDS), 'run `npm run samples` first');

test('no alteration of a real screen is lost, and the noise stays under the limit', async t => {
  const counts = mutate(await readNodes(SDS, SCREENS), MOST);
  t.diagnostic(table(counts));
  const all = Object.values(counts);
  assert.deepEqual(Object.keys(counts), KINDS.map(k => k.name));
  assert.ok(all.every(c => c.applied > 0), table(counts));
  assert.deepEqual(all.flatMap(c => c.lost), []);
  const noise = all.flatMap(c => c.noise);
  assert.ok(noise.length <= MOST_NOISE, noise.join('\n'));
});
