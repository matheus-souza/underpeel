import assert from 'node:assert/strict';
import { test } from 'node:test';
import { brief, contract, formatContract } from '../src/contract.ts';
import type { DesignNode } from '../src/node.ts';
import { bare, formatProps, props } from '../src/props.ts';

const box = (x: number, y: number) => ({ x, y, width: 10, height: 10 });
const variant = (name: string, x = 0, y = 0): DesignNode => ({ id: `1:${name}`, name, type: 'COMPONENT', absoluteBoundingBox: box(x, y) });
const VARIANT = { type: 'VARIANT' };
const set = (children: DesignNode[], componentPropertyDefinitions: DesignNode['componentPropertyDefinitions']): DesignNode =>
  ({ id: '1:1', name: 'Button', type: 'COMPONENT_SET', absoluteBoundingBox: box(0, 0), children, componentPropertyDefinitions });
const text = (node: DesignNode, components = {}): string[] => formatContract(contract(node, components)!, bare);

test('each property has its type, its options and its default, with the variants first', () => {
  const node = set([variant('Size=Small, State=On/Off', 50, 0), variant('Size=Big, State=On/Off'), variant('Size=Big, State=a: b', 0, 50), variant('Size=Small, State=a: b', 50, 50)], {
    'Label#1:2': { type: 'TEXT', defaultValue: 'Go\n"now"' },
    'Has Icon#1:3': { type: 'BOOLEAN', defaultValue: false },
    'Icon#1:4': { type: 'INSTANCE_SWAP', defaultValue: '5:1', preferredValues: [{}, {}] },
    'Other#1:5': { type: 'INSTANCE_SWAP', defaultValue: '5:2', preferredValues: [] },
    'Content#1:6': { type: 'SLOT' },
    State: VARIANT, Size: VARIANT,
  });
  assert.deepEqual(text(node, { '5:1': 'Star' }), [
    'properties:',
    '  Size: Small | Big (default)',
    '  State: On/Off (default) | "a: b"',
    '  Label: text, default "Go\\n\\"now\\""',
    '  Has Icon: boolean, default false',
    '  Icon: component, default "Star", 2 preferred',
    '  Other: component, default unknown component "5:2"',
    '  Content: slot',
  ]);
});

test('the combinations that no variant has are named when they are few, whatever the order in a name', () => {
  const definitions = { A: VARIANT, B: VARIANT };
  const some = set([variant('A=1, B=1'), variant('B=2, A=1'), variant('A=2, B=1')], definitions);
  assert.equal(text(some).at(-1), '  3 of 4 combinations exist, not: A=2, B=2');
  const few = set([1, 2, 3, 4].map(n => variant(`A=${n}, B=${n}`)), definitions);
  assert.equal(text(few).at(-1), '  4 of 16 combinations exist');
  assert.equal(contract(few, {})!.variants!.missing, undefined);
});

test('no default is given when no variant is at the top left, and a name of another form gives no option', () => {
  const apart = [variant('A=1', 10, 0), variant('A=2', 0, 10)];
  assert.deepEqual(text(set(apart, { A: VARIANT, B: VARIANT })), ['properties:', '  A: 1 | 2', '  B: no option read']);
  // Placed by hand: half of a pixel is the same column.
  assert.equal(text(set([variant('A=1', 0.5, 0), variant('A=2', 0, 10)], { A: VARIANT }))[1], '  A: 1 (default) | 2');
  const { absoluteBoundingBox: _, ...unplaced } = variant('A=3');
  assert.equal(text(set([variant('A=1'), unplaced], { A: VARIANT }))[1], '  A: 1 | 3');
  // The variant that was not read can be the default.
  assert.deepEqual(text(set([variant('A=1'), variant('A=1,5 px')], { A: VARIANT })),
    ['properties:', '  A: 1', '  1 variant not read: the name is not a list of property=value']);
});

test('a text of the file never passes for a line of the answer', () => {
  const node = { ...variant('Chip'), componentPropertyDefinitions: {
    'A#1:1': { type: 'TEXT', defaultValue: 'unknown component x\n  Fake: boolean' }, 'B#1:2': { type: 'TEXT', defaultValue: '' },
    'C#1:3': { type: 'INSTANCE_SWAP', defaultValue: 'x\n  Fake: text' },
  } };
  assert.deepEqual(text(node), ['properties:', '  A: text, default "unknown component x\\n  Fake: boolean"', '  B: text, default ""', '  C: component, default unknown component "x Fake: text"']);
});

test('a map has only the first options', () => {
  const many = set(Array.from({ length: 900 }, (_, i) => variant(`Name=i${i}`, i * 20)), { Name: VARIANT, 'Label#1:2': { type: 'TEXT' } });
  const [, options, label] = formatContract(brief(contract(many, {})!), bare);
  assert.match(options!, /^ {2}Name: i0 \(default\) \| i1 \|.* \| i19 \+880$/);
  assert.equal(label, '  Label: text');
});

test('props starts with the contract of a component, and an instance or a frame has none', () => {
  const definitions = { 'Label#1:2': { type: 'TEXT', defaultValue: 'Go' } };
  const context = { styles: {}, components: {}, variables: {} };
  const component = { ...variant('Chip'), componentPropertyDefinitions: definitions };
  const answer = props(component, context);
  assert.deepEqual(formatProps(answer, 'a.fig').split('\n').slice(1, 3), ['properties:', '  Label: text, default "Go"']);
  assert.deepEqual(answer.contract, { definitions: [{ name: 'Label', type: 'text', default: 'Go' }] });
  for (const node of [variant('Plain'), { ...variant('Plain'), type: 'INSTANCE' }]) {
    assert.ok(!('contract' in props(node, context)));
  }
});
