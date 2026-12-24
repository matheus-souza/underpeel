import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compare, instances, report, type Reference } from '../scripts/compare.ts';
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
  assert.equal(report('DS', results)[1], '  known Tag gap [1:1]: measured 12, declared 12, code 8 (1/1) - assumption: the code moved on');
});

test('a reference without a component in the file is not found', () => {
  const results = run(page(tag('1:1', { visible: false })), reference({ gap: 12 }));
  assert.deepEqual(report('DS', results), [
    'DS: 1 references, 0 match, 0 known differences, 0 new, 1 not found',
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
  assert.deepEqual([result?.status, result?.total], ['match', 1]);
});

test('a visual inset goes through an unpainted wrapper, and the report shows a measure that is not declared', () => {
  const wrapper: DesignNode = {
    id: '3:1', name: 'Content', type: 'FRAME', layoutMode: 'VERTICAL', paddingTop: 4,
    absoluteBoundingBox: { x: 8, y: 8, width: 20, height: 14 }, children: [text(8, 12)],
  };
  const root = page(tag('1:1', {}, [wrapper]));
  const [outer, visual] = run(root, reference({ 'padding-top': 12 }), reference({ 'padding-top': 12 }, { inset: 'visual' }));
  assert.deepEqual([outer?.sample?.measured, visual?.status], [8, 'match']);
  assert.match(report('DS', [{ ...outer!, sample: { measured: 9, declared: 8, node: '1:1' } }])[1] ?? '', /differs from declared$/);
});
