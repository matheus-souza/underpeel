import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { readNode } from '../src/engine.ts';

const dir = mkdtempSync(join(tmpdir(), 'underpeel-engine-'));
after(() => rmSync(dir, { recursive: true, force: true }));

test('an instance gets the name of its variant set, or else of its component', async () => {
  const instance = (id: string, componentId: string | null) => ({ id, name: 'Layer', type: 'INSTANCE', componentId });
  const reply = {
    document: { id: '1:1', name: 'Screen', type: 'FRAME', children: [instance('1:2', '2:1'), instance('1:3', '2:2'), instance('1:4', null)] },
    components: { '2:1': { name: 'Density=Default', componentSetId: '3:1' }, '2:2': { name: 'Text Strong' } },
    componentSets: { '3:1': { name: 'Text Link List' } },
  };
  const engine = join(dir, 'engine');
  writeFileSync(engine, `#!/bin/sh\ncat <<'END'\n${JSON.stringify(reply)}\nEND\n`);
  chmodSync(engine, 0o755);
  process.env['UNDERPEEL_ENGINE'] = engine;
  const root = await readNode('any.fig', '1:1');
  assert.deepEqual(root.children?.map(c => c.component), ['Text Link List', 'Text Strong', null]);
});
