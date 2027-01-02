import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { tokensCommand } from '../../src/commands/tokens.ts';
import { respond } from '../../src/reply.ts';

const SDS = 'samples/simple-design-system.fig';
assert.ok(existsSync(SDS), 'run `npm run samples` first');

test('the collections of the file, and one of them in a single response', async () => {
  const all = await respond(tokensCommand, [SDS]);
  // The numbers of the variables panel of Figma. The file also has 34 that a person deleted there.
  assert.match(all, /: 6 collections, 347 variables\./);
  assert.match(all, /^Color: 136 color; modes SDS Light \(default\) \| SDS Dark$/m);
  const color = await respond(tokensCommand, [SDS, '--collection', 'Color']);
  assert.doesNotMatch(color, /^incomplete/m);
  // The value that the design system publishes for each theme.
  assert.match(color, /^Background\/Default\/Default: #ffffff \(White\/1000\) \| #1e1e1e \(Gray\/900\); web var\(--sds-color-background-default-default\)$/m);
});

test('the variables of the footer', async () => {
  const footer = await respond(tokensCommand, [SDS, '175:4454']);
  assert.match(footer, /^Footer \[175:4454\]: 12 variables, 0 colors without a variable\n/);
  assert.match(footer, /^ {2}Space\/800: 32; web var\(--sds-size-space-800\)$/m);
  // A variable that only another one points at is not used by the node.
  assert.doesNotMatch(footer, /^ {2}Gray\/900/m);
});
