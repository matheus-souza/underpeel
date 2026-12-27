/**
 * A large file, only through its cuts: the engine needs 4 GB for the whole of it, which is never read here. One cut of
 * all the screens, which is wider, must answer as the cut of each one.
 */
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { cut, cutDir, engine, lines } from './cut.ts';

const file = 'samples/material3.fig';
/** Screens of different sizes and pages. */
const nodes = ['55868:2553', '58424:25894', '57998:47292', '54061:37012'];
// `npm run samples:large` gets the file, which is optional.
const skip = !existsSync(file) && 'no large sample';

test('the cut of each screen answers as a wider cut, in a small file', { skip }, async () => {
  const dir = await cutDir();
  const wide = cut(dir, file, ...nodes);
  const wider = await lines(wide, nodes);
  for (const [i, id] of nodes.entries()) {
    const part = cut(dir, file, id);
    assert.ok(statSync(part).size < statSync(file).size);
    const [line] = await lines(part, [id]);
    assert.ok(!line!.startsWith('{"error"'), line);
    assert.ok(line === wider[i], `node ${id} differs`);
    const [one, all] = [join(dir, `${i}.png`), join(dir, `${i}-wide.png`)];
    assert.doesNotMatch(await engine('export', part, id, one), /^failed/);
    assert.doesNotMatch(await engine('export', wide, id, all), /^failed/);
    assert.ok((await readFile(one)).equals(await readFile(all)), `the image of ${id} differs`);
  }
});
