import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { findNodes, readNode } from '../src/engine.ts';

const dir = mkdtempSync(join(tmpdir(), 'underpeel-engine-'));
after(() => rmSync(dir, { recursive: true, force: true }));
// The turn of the engine stays out of the cache of the person.
process.env['XDG_CACHE_HOME'] = dir;

/** A fake engine: a shell script that stands in for figlens. */
function fakeEngine(name: string, script: string): void {
  const engine = join(dir, name);
  writeFileSync(engine, `#!/bin/sh\n${script}\n`);
  chmodSync(engine, 0o755);
  process.env['UNDERPEEL_ENGINE'] = engine;
}
const answer = (reply: unknown): string => `cat <<'END'\n${JSON.stringify(reply)}\nEND`;

test('an instance gets the name of its variant set, or else of its component', async () => {
  const instance = (id: string, componentId: string | null) => ({ id, name: 'Layer', type: 'INSTANCE', componentId });
  const reply = {
    document: { id: '1:1', name: 'Screen', type: 'FRAME', children: [instance('1:2', '2:1'), instance('1:3', '2:2'), instance('1:4', null)] },
    components: { '2:1': { name: 'Density=Default', componentSetId: '3:1' }, '2:2': { name: 'Text Strong' } },
    componentSets: { '3:1': { name: 'Text Link List' } },
  };
  fakeEngine('engine', answer(reply));
  const root = await readNode('any.fig', '1:1');
  assert.deepEqual(root.children?.map(c => c.component), ['Text Link List', 'Text Strong', null]);
});

test('an instance gets an identity that variants share and namesakes do not', async () => {
  const instance = (id: string, componentId: string) => ({ id, name: 'Layer', type: 'INSTANCE', componentId });
  fakeEngine('identity', answer({
    document: { id: '1:1', name: 'Screen', type: 'FRAME', children: [instance('1:2', '2:1'), instance('1:3', '2:2'), instance('1:4', '2:3')] },
    components: { '2:1': { name: 'A', componentSetId: '3:1' }, '2:2': { name: 'B', componentSetId: '3:1' }, '2:3': { name: 'Menu' } },
    componentSets: { '3:1': { name: 'Menu' } },
  }));
  const root = await readNode('any.fig', '1:1');
  assert.deepEqual(root.children?.map(c => c.componentKey), ['3:1', '3:1', '2:3']);
});

/** Answers a search with the types it was asked for. */
function searchEngine(definitions: number, instances: number): void {
  const reply = (type: string, count: number, hidden: number) => answer({
    results: Array.from({ length: count }, (_, i) => ({ ref: { nodeId: `${type}:${i}` }, type, name: 'Menu', path: [{ name: 'Document' }, { name: 'Page' }, { name: 'Menu' }] })),
    hasMore: false,
    coverage: { complete: true, excluded: { hidden } },
  });
  fakeEngine(`search-${definitions}-${instances}`, `case "$*" in
*"--type COMPONENT,COMPONENT_SET "*) ${reply('COMPONENT_SET', definitions, 1)}
;;
*"--type INSTANCE "*) ${reply('INSTANCE', instances, 2)}
;;
*) echo "unexpected arguments: $*" >&2; exit 1 ;;
esac`);
}

test('a search for components lists the definitions before the instances', async () => {
  searchEngine(1, 3);
  const found = await findNodes('any.fig', 'Menu', 10, 'component');
  assert.deepEqual(found.results.map(r => r.type), ['COMPONENT_SET', 'INSTANCE', 'INSTANCE', 'INSTANCE']);
  assert.deepEqual([found.more, found.excluded, found.complete], [false, 3, true]);
});

test('a search for components keeps the limit and says that there is more', async () => {
  searchEngine(2, 3);
  const found = await findNodes('any.fig', 'Menu', 3, 'component');
  assert.deepEqual(found.results.map(r => r.type), ['COMPONENT_SET', 'COMPONENT_SET', 'INSTANCE']);
  assert.equal(found.more, true);
});

test('a search that the engine stopped at its deadline says after how many seconds', async () => {
  const coverage = (code: string) => answer({ results: [], coverage: { complete: false, limits: { deadlineMs: 15000 }, reasons: [{ code }] } });
  fakeEngine('deadline', coverage('deadline'));
  assert.equal((await findNodes('any.fig', 'Menu', 10)).deadline, 15);
  assert.equal((await findNodes('any.fig', 'Menu', 10, 'component')).deadline, 15);
  fakeEngine('work', coverage('work'));
  const found = await findNodes('any.fig', 'Menu', 10);
  assert.deepEqual([found.complete, found.deadline], [false, undefined]);
});
