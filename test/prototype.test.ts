import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DesignNode } from '../src/node.ts';
import { formatProps, props } from '../src/props.ts';
import { interactions, type Interaction } from '../src/prototype.ts';

const to = (move: string | undefined, id?: string, name = 'Cart', state = 'resolved') => ({
  connectionType: { value: 'INTERNAL_NODE' }, navigationType: move === undefined ? {} : { value: move },
  destination: id === undefined ? { state: 'absent' } : { state, nodeId: id, name },
});
const end = (value: string) => ({ connectionType: { value }, destination: { state: 'absent' } });
const on = (trigger: string | undefined, ...actions: NonNullable<Interaction['actions']>): Interaction =>
  ({ trigger: trigger === undefined ? {} : { value: trigger }, actions });
const node = (list: Interaction[], over: Partial<DesignNode> = {}): DesignNode =>
  ({ id: '1:1', name: 'Pay', type: 'FRAME', _figlens: { prototype: { interactions: list } }, ...over });

test('each trigger says what it does and where it goes', () => {
  assert.deepEqual(interactions(node([
    on('ON_CLICK', to('NAVIGATE', '2:1', 'Cart\n  2:9 FRAME')),
    on('AFTER_TIMEOUT', to('OVERLAY', '2:2'), end('CLOSE')),
    on('ON_DRAG', to('SCROLL_TO', '2:3'), to('SWAP', '2:4')),
    on('ON_KEY_DOWN', end('BACK')),
    on('ON_CLICK', end('URL')),
  ])), [
    'on click: navigate to "Cart 2:9 FRAME" [2:1]',
    'after timeout: open overlay "Cart" [2:2], then close overlay',
    'on drag: scroll to "Cart" [2:3], then swap overlay with "Cart" [2:4]',
    'on key down: back',
    'on click: open a URL (address not read)',
  ]);
});

test('what the file or the engine does not give is said', () => {
  assert.deepEqual(interactions({ ...node([]), _figlens: { prototype: { truncated: true, interactions: [
    on(undefined, to(undefined, '2:1')), on('ON_CLICK', to('NAVIGATE', '9:9', '', 'unresolved')), on('ON_CLICK', to('NAVIGATE')),
    on('ON_CLICK', end('SET_VARIABLE'), to('NEW_MOVE', '2:1')),
    on('ON_PRESS', { ...to('NAVIGATE', '2:5', ' '), connectionType: {} }),
  ] } } }), [
    'unknown trigger: go to "Cart" [2:1]', 'on click: navigate to [9:9], which is not in the file', 'on click: navigate to a node that is not set',
    'on click: set variable not read, then new move "Cart" [2:1]', 'on press: navigate to [2:5]', 'more interactions not read',
  ]);
});

test('a change of state and an empty interaction say nothing', () => {
  assert.deepEqual(interactions(node([on('ON_HOVER', to('SWAP_STATE', '2:1')), on(undefined, {}), on('ON_CLICK', end('NONE')), on('ON_CLICK'), { trigger: { value: 'ON_CLICK' } }])), []);
  assert.deepEqual(interactions({ id: '1:1', name: 'x', type: 'FRAME' }), []);
});

test('props shows the prototype under the node, also of what a closed instance holds, and siblings with another destination stay apart', () => {
  const go = (id: string) => [on('ON_CLICK', to('NAVIGATE', id))];
  const root: DesignNode = { id: '0:1', name: 'Home', type: 'FRAME', children: [
    // It paints nothing, and still has a line.
    node(go('2:1'), { id: '1:1' }), node(go('2:2'), { id: '1:2' }), node(go('2:2'), { id: '1:3' }),
    ...['1:4', '1:5', '1:6'].map(id => ({ id, name: 'Card', component: 'Card', type: 'INSTANCE', children: [node(go('2:3'), { id: `I${id};5:5` })] })),
  ] };
  const answer = props(root, { styles: {}, components: {}, variables: {} });
  const text = formatProps(answer, 'a.fig').split('\n').filter(line => /prototype|1:\d/.test(line)).slice(0, 7);
  assert.deepEqual(text.map(line => line.replace(/ {2,}/g, ' ')), [
    ' 1:1 FRAME "Pay"', ' prototype on click: navigate to "Cart" [2:1]',
    ' 1:2 FRAME "Pay" ×2', ' prototype on click: navigate to "Cart" [2:2]',
    ' 1:4 INSTANCE "Card" ×3', ' prototype on "Pay", on click: navigate to "Cart" [2:3]',
  ]);
});

test('an answer for a comparison has no prototype, and no line for a node that has nothing else', () => {
  const root: DesignNode = { id: '0:1', name: 'Home', type: 'FRAME', children: [node([on('ON_CLICK', to('NAVIGATE', '2:1'))], {
    children: [{ id: '1:2', name: 't', type: 'TEXT', characters: 'Pay' }],
  })] };
  const answer = props(root, { styles: {}, components: {}, variables: {} }, true, 0, true);
  assert.deepEqual(answer.nodes[0]!.children.map(c => [c.id, c.prototype]), [['1:2', undefined]]);
  // The caller still has the prototype.
  assert.equal(interactions(root.children![0]!).length, 1);
});
