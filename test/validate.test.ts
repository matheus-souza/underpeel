import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compare, fails, instances, report, type Reference, type Result } from '../scripts/compare.ts';
import { measure, type Spacing } from '../src/measure.ts';
import type { DesignNode } from '../src/node.ts';

const text = (x: number, y: number, extra: object = {}): DesignNode =>
  ({ id: `t${x}.${y}`, name: 'Label', type: 'TEXT', absoluteBoundingBox: { x, y, width: 20, height: 10 }, ...extra });
const tag = (id: string, extra: object = {}, children = [text(8, 8), text(40, 8)]): DesignNode => ({
  id, name: 'Tag', type: 'INSTANCE', component: 'Tag', layoutMode: 'HORIZONTAL', itemSpacing: 12,
  paddingTop: 8, paddingRight: 8, paddingBottom: 8, paddingLeft: 8,
  absoluteBoundingBox: { x: 0, y: 0, width: 68, height: 26 }, children, ...extra,
});
const page = (...children: DesignNode[]): DesignNode => ({ id: '0:0', name: 'Document', type: 'DOCUMENT', children });
const reference = (values: Reference['values'], extra: Partial<Reference> = {}): Reference =>
  ({ component: 'Tag', url: 'https://example.test/tag.css', values, ...extra });
const run = (root: DesignNode, ...references: Reference[]) => compare(instances(root), references);

test('a value that the instances show is a match', () => {
  const results = run(page(tag('1:1')), reference({ 'padding-left': 8, gap: 12 }));
  assert.deepEqual(results.map(r => r.status), ['match', 'match']);
});

test('a known difference keeps its cause and a new one does not', () => {
  const known = { gap: { design: 12, cause: 'assumption: the code moved on' } };
  const results = run(page(tag('1:1')), reference({ gap: 8 }, { known }), reference({ gap: 8 }), reference({ gap: 8 }, {
    known: { gap: { design: 16, cause: 'old' } },
  }));
  assert.deepEqual(results.map(r => r.status), ['known', 'new', 'new']);
  assert.equal(report('DS', results)[1], '  known Tag gap [1:1]: measured 12, declared 12, code 8 (1 used) - assumption: the code moved on');
});

test('a reference without a component in the file is not found', () => {
  const results = run(page(tag('1:1', { visible: false })), reference({ gap: 12 }));
  assert.deepEqual(report('DS', results), [
    'DS: 1 references, 0 match, 0 known differences, 0 free space, 0 new, 0 error, 1 not found',
    '  not found Tag gap: code 12',
  ]);
});

test('the variant and the layer select what is compared', () => {
  const small = { componentProperties: { Size: { type: 'VARIANT', value: 'Small' } } };
  const inner = tag('2:2', { name: 'Body', component: undefined, itemSpacing: 4 }, [text(8, 8), text(32, 8)]);
  const root = page(tag('1:1'), tag('2:1', small, [inner]));
  const results = run(root, reference({ gap: 4 }, { variant: { Size: 'Small' }, layer: 'Body' }));
  assert.deepEqual([results[0]?.status, results[0]?.sample?.node], ['match', '2:2']);
});

test('free space of a box that does not hug and absolute children are not padding', () => {
  const stretched = tag('1:1', { layoutSizingHorizontal: 'FILL' }, [text(30, 8)]);
  const hugging = tag('1:2', { layoutSizingHorizontal: 'HUG' }, [text(8, 8), text(0, 0, { layoutPositioning: 'ABSOLUTE' })]);
  const [result] = run(page(stretched, stretched, hugging), reference({ 'padding-left': 8 }));
  assert.deepEqual([result?.status, result?.used], ['match', 1]);
});

test('a visual inset goes through an unpainted wrapper, and the report shows a measure that is not declared', () => {
  const wrapper: DesignNode = {
    id: '3:1', name: 'Content', type: 'FRAME', layoutMode: 'VERTICAL', paddingTop: 4,
    absoluteBoundingBox: { x: 8, y: 8, width: 20, height: 14 }, children: [text(8, 12)],
  };
  const root = page(tag('1:1', {}, [wrapper]));
  const [outer, visual] = run(root, reference({ 'padding-top': 12 }), reference({ 'visual-top': 12 }));
  assert.deepEqual([outer?.sample?.measured, visual?.status], [8, 'match']);
  assert.match(report('DS', [{ ...outer!, sample: { measured: 9, declared: 8, node: '1:1' } }])[1] ?? '', /differs from declared$/);
});

/** A measure with an error on purpose. */
const broken = (change: (s: Spacing) => object) => (root: DesignNode): Spacing[] =>
  measure(root).map(s => ({ ...s, ...change(s) } as Spacing));
const check = (change: (s: Spacing) => object, values: Reference['values'], root = page(tag('1:1'))) =>
  compare(instances(root), [reference(values)], broken(change))[0]!;

test('a known difference that no longer exists is new', () => {
  const [result] = run(page(tag('1:1')), reference({ gap: 12 }, { known: { gap: { design: 8, cause: 'old' } } }));
  assert.equal(result?.status, 'new');
});

test('a match also says how many samples differ and how many were left out', () => {
  const hug = { layoutSizingHorizontal: 'HUG' };
  const root = page(tag('1:1', hug), tag('1:2', hug), tag('1:3', hug, [text(30, 8)]), tag('1:4', { layoutSizingHorizontal: 'FILL' }));
  const results = run(root, reference({ 'padding-left': 8 }), reference({ 'padding-top': 8 }));
  assert.deepEqual(report('DS', results).slice(1), ['  match Tag padding-left: 8 (3 used, 1 differ, 1 out)']);
});

test('free space is its own state, and only when we know it', () => {
  const root = page(tag('1:1', {}, [text(30, 8)]));
  const known = { 'padding-left': { design: 30, cause: 'assumption: fixed width' } };
  const [free, unknown] = run(root, reference({ 'padding-left': 8 }, { known }), reference({ 'padding-left': 8 }));
  assert.deepEqual([free?.status, unknown?.status], ['free', 'new']);
  assert.match(report('DS', [free!])[0]!, /0 known differences, 1 free space, 0 new/);
});

test('a padding that the measure loses is an error', () => {
  const result = check(s => s.kind === 'edge' ? { outerPadding: 0 } : {}, { 'padding-left': 8 });
  assert.equal(result.status, 'error');
  assert.match(report('DS', [result])[1]!, /error Tag padding-left .*outerPadding 0, the node declares 8/);
});

test('an outer space that does not agree with the boxes is an error, not free space', () => {
  const known = { 'padding-left': { design: 0, cause: 'x' } };
  const [result] = compare(instances(page(tag('1:1'))), [reference({ 'padding-left': 8 }, { known })],
    broken(s => s.kind === 'edge' ? { outer: 0, visual: 0 } : {}));
  assert.equal(result?.status, 'error');
});

test('a visual space that is not the sum of its parts is an error, in a pair and in an edge', () => {
  for (const kind of ['pair', 'edge']) {
    const result = check(s => s.kind === kind ? { visual: s.visual + 1 } : {}, { 'padding-left': 8 });
    assert.equal(result.status, 'error', kind);
  }
});

test('a gap source that does not agree with the item spacing is an error', () => {
  assert.equal(check(s => s.kind === 'pair' ? { gapSource: 'auto' } : {}, { gap: 12 }).status, 'error');
});

test('a visual reference adds the padding of the child to the spacing of the container', () => {
  const child = (id: string, x: number): DesignNode => tag(id, {
    name: 'Pill', component: 'Pill', absoluteBoundingBox: { x, y: 8, width: 36, height: 26 },
  }, [text(x + 8, 16)]);
  const list = tag('1:1', { absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 42 } }, [child('2:1', 8), child('2:2', 56)]);
  const results = run(page(list), reference({ 'visual-gap': 28, 'visual-left': 16 }));
  assert.deepEqual(results.map(r => [r.status, r.sample?.declared]), [['match', 28], ['match', 16]]);
});

test('the reference file has visual references and says what it cannot validate', () => {
  const data = JSON.parse(readFileSync('scripts/references.json', 'utf8')) as {
    designSystems: { name: string; references: (Reference & { note?: string })[] }[];
    notValidated: { name: string }[];
  };
  const sds = data.designSystems[0]!.references;
  assert.ok(sds.flatMap(r => Object.keys(r.values)).filter(k => k.startsWith('visual-')).length >= 3);
  assert.match(sds.find(r => r.component === 'Accordion Item' && r.variant?.['State'] === 'Open')?.note ?? '', /padding-bottom/);
  const names = data.notValidated.map(n => n.name).join('\n');
  assert.match(names, /Button \(Size=Small\) gap/);
  assert.match(names, /Text field .*padding-right/);
});

test('only new values, errors and missing components fail the command', () => {
  const of = (status: Result['status']) => fails([{ label: 'Tag gap', status, code: 8, used: 1, differ: 0, out: 0 }]);
  assert.deepEqual((['match', 'known', 'free', 'new', 'error', 'not found'] as const).map(of), [false, false, false, true, true, true]);
});
