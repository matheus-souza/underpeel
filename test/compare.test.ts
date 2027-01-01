import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { compareCommand } from '../src/commands/compare.ts';
import { compare, formatComparison, type Comparison } from '../src/compare.ts';
import type { DesignNode } from '../src/node.ts';
import { respond } from '../src/reply.ts';
import type { Entry } from '../src/screens.ts';
import { SMALL, STATES, type SmallName } from './small-screens.ts';

const EMPTY = { styles: {}, components: {}, variables: {} };

type Box = [x: number, y: number, width: number, height: number];
const node = (id: string, type: string, [x, y, width, height]: Box, over: Partial<DesignNode> = {}): DesignNode =>
  ({ id, type, name: '', absoluteBoundingBox: { x, y, width, height }, ...over });
const solid = (r: number) => [{ type: 'SOLID', color: { r, g: 0, b: 0, a: 1 } }];
const image = (imageRef: string) => [{ type: 'IMAGE', imageRef }];
const text = (id: string, box: Box, characters: string, over: Partial<DesignNode> = {}): DesignNode =>
  node(id, 'TEXT', box, { characters, fills: solid(0), ...over });
const frame = (id: string, box: Box, children: DesignNode[], over: Partial<DesignNode> = {}): DesignNode =>
  node(id, 'FRAME', box, { children, ...over });
const use = (id: string, component: string, box: Box, children: DesignNode[] = [], over: Partial<DesignNode> = {}): DesignNode =>
  node(id, 'INSTANCE', box, { component, componentKey: component, children, fills: solid(0.5), ...over });
const variants = (state: string) => ({ componentProperties: { State: { type: 'VARIANT', value: state } } });

const run = (base: DesignNode, ...others: (DesignNode | Entry)[]): Comparison =>
  compare({ document: base }, others.map(o => 'document' in o ? o : { document: o }), EMPTY);
const linesOf = (base: DesignNode, ...others: (DesignNode | Entry)[]): string[] => formatComparison(run(base, ...others)).split('\n');
const changesOf = (base: DesignNode, other: DesignNode) => run(base, other).changes.map(c => `${c.kind} ${c.id} ${c.details.join('; ')}`.trim());

const screen = (children: DesignNode[], over: Partial<DesignNode> = {}, width = 360): DesignNode =>
  frame('1:1', [0, 0, width, 640], children, over);

test('the same screen twice has no difference', () => {
  const one = screen([text('1:2', [0, 0, 100, 20], 'Hello')]);
  assert.deepEqual(linesOf(one, { ...one, id: '2:1' }), [
    'base 1:1 360x640: 1 compared; base → screen, + enters, - leaves', '2:1 360x640: no difference',
  ]);
});

test('a label, else a name, titles a screen', () => {
  const lines = linesOf(screen([], { name: 'Home' }), { document: screen([], { id: '2:1' }), label: 'Empty state' });
  assert.match(lines[0]!, /^base 1:1 "Home" 360x640/);
  assert.match(lines[1]!, /^2:1 "Empty state" 360x640/);
});

/** Each pair of states of one screen, and what the answer has to say about it. */
const SAID: Partial<Record<SmallName, RegExp>> = {
  successNoPhoto: /- rectangle/,
  successOtherPhoto: /another image/,
  successReceiptError: /\+ "Banner"/,
  successDisabled: /"Button" \[[\d:]+\]: State: Default → Disabled/,
  successCoupon: /\+ text "10% off your next order"/,
  loginError: /\+ text "Wrong password"/,
  loginDisabled: /State: Default → Disabled/,
  loginLoading: /\+ "Spinner"/,
  ordersOneLess: /- "Card" with "Order 1"/,
};

test('each state of a small screen says what it changes', () => {
  for (const [base, ...others] of STATES) {
    for (const other of others) {
      assert.match(formatComparison(compare({ document: SMALL[base!] }, [{ document: SMALL[other] }], EMPTY)), SAID[other]!, other);
    }
  }
});

test('a difference inside a component has the path to it, and a variant summarizes the inside', () => {
  const card = (state: string, title: string, inner: number) => screen([use('1:2', 'Card', [0, 0, 360, 100], [
    frame('1:3', [0, 0, 360, 100], [text('1:4', [8, 8, 100, 20], title, { fills: solid(inner) })], { name: 'Header' }),
  ], variants(state))]);
  assert.deepEqual(linesOf(card('On', 'Total', 0), { ...card('On', 'Total', 1), id: '2:1' }).slice(1), [
    '2:1 360x640: 1 difference', '  ~ "Card" > "Header" > text "Total" [1:4]: fill #000000 → #ff0000',
  ]);
  assert.deepEqual(linesOf(card('On', 'Total', 0), { ...card('Off', 'Sum', 1), id: '2:1' }).slice(2), [
    '  ~ "Card" [1:2]: State: On → Off; texts inside "Total" → "Sum"; inside not compared: props',
  ]);
});

test('a text property and its text come once, and a swap of components says both names', () => {
  const button = (label: string, icon: string) => screen([use('1:2', 'Button', [0, 0, 200, 40], [
    text('1:3', [8, 8, 100, 20], label),
    use('1:4', icon, [150, 8, 20, 20]),
  ], { componentProperties: { 'Label#1:0': { type: 'TEXT', value: label } } })]);
  assert.deepEqual(changesOf(button('Save', 'Star'), button('Send', 'Star')), ['change 1:2 Label: "Save" → "Send"']);
  assert.deepEqual(changesOf(button('Save', 'Star'), button('Save', 'Heart')), ['change 1:4 component "Star" → "Heart"']);
});

test('a property that only one side has says none', () => {
  const one = (over: Partial<DesignNode>) => screen([use('1:2', 'Chip', [0, 0, 80, 32], [], over)]);
  assert.deepEqual(changesOf(one({}), one({ componentProperties: { Dot: { type: 'BOOLEAN', value: true } } })), ['change 1:2 Dot: none → true']);
});

test('flags, runs of a text and annotations are compared', () => {
  const one = (over: Partial<DesignNode>) => screen([text('1:2', [0, 0, 100, 20], 'Read more', { style: { fontFamily: 'Inter', fontSize: 14 }, ...over })]);
  assert.deepEqual(changesOf(one({}), one({ style: { fontFamily: 'Inter', fontSize: 14, italic: true } })), ['change 1:2 now italic']);
  assert.deepEqual(changesOf(one({ style: { fontFamily: 'Inter', fontSize: 14, italic: true } }), one({})), ['change 1:2 no longer italic']);
  const runs = one({ characterStyleOverrides: [1, 1, 1, 1], styleOverrideTable: { 1: { fontWeight: 700 } } });
  assert.match(changesOf(one({}), runs)[0]!, /runs none → span "Read": font Inter 700 14/);
  assert.match(changesOf(one({}), one({ annotations: [{ label: 'Opens the store' }] }))[0]!, /new annotation: "Opens the store"/);
  assert.match(changesOf(one({ annotations: [{ label: 'Opens the store' }] }), one({}))[0]!, /no longer annotation/);
});

const column = (items: string[], spacing: number, over: Partial<DesignNode> = {}) => screen(
  items.map((label, i) => text(`1:${label}`, [0, i * (20 + spacing), 100, 20], label)),
  { layoutMode: 'VERTICAL', itemSpacing: spacing, ...over },
);

test('another gap is one line, and a layer that moves down because another enters is no change', () => {
  assert.deepEqual(changesOf(column(['a', 'b', 'c'], 8), column(['a', 'b', 'c'], 12)), ['change 1:1 space text "a" → text "b" and 1 more: 8 → 12']);
  assert.deepEqual(changesOf(column(['a', 'c'], 8), column(['a', 'b', 'c'], 8)), ['enters 1:b after text "a"; space above 8; space below 8']);
  assert.deepEqual(changesOf(column(['a', 'b', 'c'], 8), column(['a', 'c'], 8)), ['leaves 1:b']);
});

test('two layers in another order are one line', () => {
  assert.deepEqual(changesOf(column(['a', 'b', 'c'], 8), column(['b', 'a', 'c'], 8)), ['change 1:b moved: now before text "a"']);
  assert.deepEqual(changesOf(column(['a', 'b', 'c'], 8), column(['a', 'c', 'b'], 8)), ['change 1:c moved: now after text "a"']);
});

test('two new neighbors are news only with a space that the container did not have', () => {
  const at = (ys: [string, number][]) => screen(ys.map(([label, y]) => text(`1:${label}`, [0, y, 100, 20], label)), { layoutMode: 'VERTICAL' });
  assert.deepEqual(changesOf(at([['a', 0], ['b', 28], ['c', 56]]), at([['a', 0], ['c', 40]])), ['leaves 1:b', 'change 1:1 space text "a" → text "c": now 20']);
});

test('a space that size or alignment sets is not a change', () => {
  const spread = (ys: string[], gap: number) => screen(ys.map((label, i) => text(`1:${label}`, [0, i * (20 + gap), 100, 20], label)),
    { layoutMode: 'VERTICAL', primaryAxisAlignItems: 'SPACE_BETWEEN' });
  assert.deepEqual(changesOf(spread(['a', 'b'], 600), spread(['a', 'b'], 300)), []);
});

test('the padding of a container and of a component next to a space', () => {
  const padded = (padding: number, inner: number) => screen([
    text('1:2', [16, padding, 100, 20], 'Title'),
    use('1:3', 'Button', [16, padding + 28, 100, 20 + inner * 2], [text('1:4', [16, padding + 28 + inner, 100, 20], 'Ok')],
      { fills: [], layoutMode: 'VERTICAL', paddingTop: inner, paddingBottom: inner }),
  ], { layoutMode: 'VERTICAL', itemSpacing: 8, paddingTop: padding });
  assert.deepEqual(changesOf(padded(16, 0), padded(24, 0)), ['change 1:1 space top: 16 → 24']);
  assert.deepEqual(changesOf(padded(16, 4), padded(16, 12)), ['change 1:3 h 28 → 44; padding top: 4 → 12; padding bottom: 4 → 12']);
});

test('without Auto Layout, the distance to the top left says that a layer moved', () => {
  const free = (y: number, x = 10) => screen([node('1:2', 'RECTANGLE', [x, y, 100, 40], { fills: solid(0) })]);
  assert.deepEqual(changesOf(free(20), free(30)), ['change 1:2 top 20 → 30']);
  assert.deepEqual(changesOf(free(20), free(20, 40)), ['change 1:2 left 10 → 40']);
});

test('a layer that stays at the same distance from the far edge follows the size of its holder', () => {
  const corner = (width: number) => screen([node('1:2', 'RECTANGLE', [width - 50, 10, 40, 40], { fills: solid(0) })], {}, width);
  assert.deepEqual(changesOf(corner(360), corner(800)), []);
});

test('another width comes once, and a size that only follows it is left out', () => {
  const wide = (width: number, button: number) => screen([
    frame('1:2', [0, 0, width, 100], [node('1:3', 'RECTANGLE', [0, 0, button, 40], { fills: solid(0) })], { fills: solid(1) }),
  ], {}, width);
  assert.deepEqual(linesOf(wide(360, 360), { ...wide(800, 800), id: '2:1' }), [
    'base 1:1 360x640: 1 compared; base → screen, + enters, - leaves',
    'other width: 2:1 is 800, the base 360; a size that only follows the width is left out',
    '2:1 800x640: no difference',
  ]);
  assert.deepEqual(changesOf(wide(360, 100), wide(800, 200)), ['change 1:3 w 100 → 200']);
});

test('a wrapper that shows nothing, on one side only, does not hide what it holds', () => {
  const title = text('1:3', [0, 0, 100, 20], 'Title');
  assert.deepEqual(changesOf(screen([title]), screen([frame('1:2', [0, 0, 360, 20], [title])])), []);
  // One with nothing that matches enters as it is.
  assert.deepEqual(changesOf(screen([]), screen([frame('1:2', [0, 0, 360, 20], [title])])), ['enters 1:3']);
});

test('equal lines come once with their number', () => {
  const rows = (color: number) => screen(['a', 'b'].map((id, i) => frame(`1:${id}`, [0, i * 40, 360, 40],
    [node(`2:${id}`, 'RECTANGLE', [0, i * 40, 40, 40], { fills: solid(color) })], { name: 'Row' })), { layoutMode: 'VERTICAL' });
  assert.match(linesOf(rows(0), { ...rows(1), id: '2:1' }).join('\n'), /~ "Row" > rectangle \[2:a 2:b\] ×2: fill #000000 → #ff0000/);
});

test('text from the file cannot make a line', () => {
  const one = (characters: string) => screen([text('1:2', [0, 0, 100, 20], characters)], { name: 'a\nbase 9:9' });
  const lines = linesOf(one('x'), { ...one('y\n  - "Footer" [9:9]'), id: '2:1' });
  assert.equal(lines.length, 3);
});

const header = (id: string, y: number, title: string, over: Partial<DesignNode> = {}) =>
  use(id, 'Header', [0, y, 360, 56], [text(`${id};1`, [16, y + 16, 100, 20], title)], over);
const home = (top: DesignNode) => screen([top, text('1:9', [0, 72, 100, 20], 'Body')], { layoutMode: 'VERTICAL', itemSpacing: 16 });

test('a part says which layer of the base it replaces, by its component, with the spaces around it', () => {
  const lines = linesOf(home(header('1:2', 0, 'Orders')), { document: header('2:2', 900, 'Search'), label: 'Header with search' });
  assert.deepEqual(lines.slice(1), [
    '2:2 "Header with search" 360x56: a part, same component',
    '  replaces "Header" [1:2], spaces around it: above 0, right 0, left 0, below 16',
    '  ~ text "Search" [2:2;1]: text "Orders" → "Search"',
  ]);
});

test('a part with the component of two layers lists both and chooses none', () => {
  const twice = screen([header('1:2', 0, 'One'), header('1:3', 72, 'Two')], { layoutMode: 'VERTICAL', itemSpacing: 16 });
  const lines = linesOf(twice, header('2:2', 0, 'Three'));
  assert.equal(lines[1], '2:2 360x56: a part with 2 candidates, same component: not chosen');
  assert.equal(lines.filter(l => l.startsWith('  candidate "Header"')).length, 2);
  assert.equal(run(twice, header('2:2', 0, 'Three')).changes.length, 0);
});

test('without a component, a part is a guess by its name and structure, and a wrapper gives its spaces', () => {
  const bar = (id: string, name: string, title: string, color = 0) => frame(id, [0, 0, 360, 56], [
    node(`${id};1`, 'VECTOR', [16, 16, 24, 24], { fills: solid(0) }), text(`${id};2`, [48, 16, 100, 20], title, { fills: solid(color) }),
  ], { name });
  const base = home(frame('1:3', [0, 0, 360, 56], [bar('1:2', 'Top bar', 'Home')]));
  const named = linesOf(base, bar('2:2', 'Top bar / Error', 'Home', 1));
  assert.equal(named[1], '2:2 "Top bar / Error" 360x56: a part, same name and structure (guess)');
  assert.match(named[2]!, /^ {2}replaces "Top bar" \[1:2\], spaces around it: above 0, right 0, below 16$/);
  assert.match(named[3]!, /fill #000000 → #ff0000/);
  assert.match(linesOf(base, bar('2:2', '', 'Home'))[1]!, /same structure \(guess\)/);
});

test('a part without a layer like it says so', () => {
  assert.equal(linesOf(home(header('1:2', 0, 'Orders')), frame('2:2', [0, 0, 100, 20], [text('2:3', [0, 0, 10, 10], 'x')]))[1],
    '2:2 100x20: a part, no layer of the base has its component, its name or its structure');
});

test('a component set gives its variants, as variants of the component that the base uses', () => {
  const variantOf = (id: string, state: string, title: string) => node(id, 'COMPONENT', [0, 0, 360, 56], {
    name: `State=${state}`, fills: solid(0.5), children: [text(`${id};1`, [16, 16, 100, 20], title)],
  });
  const set = node('5:1', 'COMPONENT_SET', [0, 0, 400, 200], {
    name: 'Header', children: [variantOf('5:2', 'Default', 'Orders'), variantOf('5:3', 'Search', 'Find'), node('5:4', 'COMPONENT', [0, 0, 1, 1], { visible: false })],
  });
  const base = home(header('1:2', 0, 'Orders', { componentKey: '5:1', ...variants('Default') }));
  const lines = linesOf(base, { document: set, label: 'Headers' });
  assert.equal(lines[1], '5:2 "Headers: State=Default" 360x56: a part, same component');
  assert.equal(lines[3], '  no difference');
  assert.equal(lines.at(-1), '  ~ the screen [5:3]: State: Default → Search; texts inside "Orders" → "Find"');
});

test('a variant without a set is found by its own id, and a layer that is not a component has no variants', () => {
  const own = node('5:2', 'COMPONENT', [0, 0, 360, 56], { name: 'Header', fills: solid(0.5) });
  assert.match(linesOf(home(header('1:2', 0, 'Orders', { componentKey: '5:2' })), own)[1]!, /same component/);
  const set = node('5:1', 'COMPONENT_SET', [0, 0, 400, 200], { name: 'S', children: [frame('5:3', [0, 0, 360, 56], [])] });
  assert.match(linesOf(home(header('1:2', 0, 'Orders')), set)[1]!, /^5:3 360x56: a part/);
});

test('a section gives its screens, and the base is not compared with itself', () => {
  const one = screen([], { name: 'One' });
  const section = node('9:1', 'SECTION', [0, 0, 900, 700], { children: [one, screen([], { id: '2:1' })] });
  assert.deepEqual(run(one, section).screens.map(s => s.id), ['2:1']);
  assert.throws(() => run(section, one), /the base is one screen, not a section: list its screens/);
  assert.throws(() => run(one, node('9:2', 'SECTION', [0, 0, 1, 1])), /nothing to compare/);
});

test('what the engine does not read is said', () => {
  const one = screen([node('1:2', 'RECTANGLE', [0, 0, 10, 10], { fills: solid(0), _figlens: { unrepresented: [{ feature: 'noise' }] } })]);
  assert.equal(linesOf(one, { ...one, id: '2:1' }).at(-1), 'not compared, the engine does not read it: noise');
});

const dir = mkdtempSync(join(tmpdir(), 'underpeel-compare-'));
// The turn of the engine stays out of the cache of the person.
process.env['XDG_CACHE_HOME'] = dir;
after(() => rmSync(dir, { recursive: true, force: true }));
const log = join(dir, 'log');
const styled = (id: string, color: string) => ({
  id, type: 'FRAME', name: 'Card', fills: [], styles: { fill: '7:1' }, absoluteBoundingBox: { x: 0, y: 0, width: 360, height: 640 },
  children: [{ id: `${id};1`, type: 'TEXT', name: 't', characters: 'Total', fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 }, boundVariables: { color: { id: color } } }] }],
});
const NODES: Record<string, object> = { '1:1': styled('1:1', 'v:1'), '2:1': styled('2:1', 'v:2'), '7:1': { id: '7:1', type: 'RECTANGLE', fills: solid(1) } };
const engine = join(dir, 'engine');
writeFileSync(join(dir, 'engine.mjs'), `
import { appendFileSync } from 'node:fs';
const [command, , ...rest] = process.argv.slice(2);
appendFileSync(${JSON.stringify(log)}, [command, ...rest].join(' ') + '\\n');
const NODES = ${JSON.stringify(NODES)};
if (command === 'variables') console.log(JSON.stringify({ variables: [{ id: 'v:1', name: 'Text/Default' }, { id: 'v:2', name: 'Text/Muted' }] }));
else for (const id of rest.slice(1)) console.log(JSON.stringify({ nodeId: id, document: NODES[id], styles: { '7:1': { name: 'Brand' } } }));
`);
// Node does not start under the memory limit of the engine.
writeFileSync(engine, `#!/bin/sh\nulimit -S -v unlimited\nexec '${process.execPath}' '${join(dir, 'engine.mjs')}' "$@"\n`);
chmodSync(engine, 0o755);

test('the command reads all the nodes at once, and then the styles and the variables', async () => {
  process.env['UNDERPEEL_ENGINE'] = engine;
  writeFileSync(log, '');
  const output = await respond(compareCommand, ['a.fig', '1:1', 'Muted=2:1']);
  assert.match(output, /^2:1 "Muted" 360x640: 1 difference\n {2}~ text "Total" \[2:1;1\]: fill #000000 \(Text\/Default\) → #000000 \(Text\/Muted\)$/m);
  assert.equal(readFileSync(log, 'utf8'), 'nodes --ids 1:1 2:1\nnodes --ids 7:1\nvariables\n');
  const json = JSON.parse(await respond(compareCommand, ['a.fig', '1:1', '2:1', '--json'])) as Comparison;
  assert.deepEqual([json.base.id, json.screens[0]!.changes, json.changes[0]!.id], ['1:1', 1, '2:1;1']);
});

test('the command needs a file, a base and another node', async () => {
  for (const args of [[], ['a.fig'], ['a.fig', '1:1']]) await assert.rejects(respond(compareCommand, args), /compare needs a file/);
});

test('another image in the same layer is said', () => {
  const one = (ref: string) => screen([node('1:2', 'RECTANGLE', [0, 0, 100, 100], { fills: image(ref) })]);
  assert.deepEqual(changesOf(one('a'), one('b')), ['change 1:2 another image']);
});

test('a layer placed by position says that it moved, and a hidden layer is not compared', () => {
  const one = (y: number, hidden: string) => screen([
    text('1:2', [0, 0, 100, 20], 'Title'),
    node('1:3', 'RECTANGLE', [200, y, 40, 40], { fills: solid(0), layoutPositioning: 'ABSOLUTE' }),
    text('1:4', [0, 100, 100, 20], hidden, { visible: false }),
  ], { layoutMode: 'VERTICAL' });
  assert.deepEqual(changesOf(one(50, 'a'), one(80, 'b')).filter(c => c.includes('1:3')), ['change 1:3 top 50 → 80']);
  assert.deepEqual(changesOf(one(50, 'a'), one(50, 'b')), []);
});

test('a list of 400 rows that all differ is compared in a few seconds', () => {
  const list = (word: string) => screen(Array.from({ length: 400 }, (_, i) => frame(`4:${i}`, [0, i * 40, 360, 40],
    [text(`5:${i}`, [0, i * 40, 100, 20], `${word} ${i}`)])), { layoutMode: 'VERTICAL' });
  const start = performance.now();
  assert.equal(run(list('a'), { ...list('b'), id: '3:1' }).changes.length, 400);
  assert.ok(performance.now() - start < 5000);
});

test('many screens of another width are counted, not listed', () => {
  const others = [1, 2, 3, 4].map(i => screen([], { id: `2:${i}` }, 800));
  assert.match(linesOf(screen([]), ...others)[1]!, /^other width: 4 screens, the base 360;/);
});

test('a layer that lost its component, such as a detached copy, is still compared inside', () => {
  const card = (kind: 'INSTANCE' | 'FRAME', title: string) => screen([node('1:2', kind, [0, 0, 360, 100], {
    name: 'Card', ...(kind === 'INSTANCE' ? { component: 'Card', componentKey: 'Card' } : {}),
    children: [text('1:3', [8, 8, 100, 20], title)],
  })]);
  assert.deepEqual(changesOf(card('INSTANCE', 'Total'), card('FRAME', 'Sum')),
    ['change 1:2 component "Card" → none', 'change 1:3 text "Total" → "Sum"']);
});

/** Three rows in a column: none of them paints, so none has edges of its own. */
const rows = (padding: number) => screen([0, 1, 2].map(i => frame(`1:${i}`, [0, i * 40, 360, 32], [
  text(`2:${i}`, [i === 1 ? padding : 16, i * 40, 100, 20], `Row ${i}`),
], { layoutMode: 'HORIZONTAL', paddingLeft: i === 1 ? padding : 16 })), { layoutMode: 'VERTICAL', itemSpacing: 8 });

test('the side padding of a box without paint in a column is not lost', () => {
  assert.deepEqual(changesOf(rows(16), rows(40)), ['change 1:1 padding left: 16 → 40']);
});

/** A column of three texts without Auto Layout, the second one at `x`. */
const loose = (x: number) => screen([0, 1, 2].map(i => text(`1:${i}`, [i === 1 ? x : 16, i * 30, 100, 20], `Line ${i}`)));

test('without Auto Layout, a layer that moves to the side is not lost', () => {
  assert.deepEqual(changesOf(loose(16), loose(40)), ['change 1:1 left 16 → 40']);
});

test('a holder of the same size does not hide a move that keeps the far edge', () => {
  const one = (x: number) => screen([node('1:2', 'RECTANGLE', [x, 0, 360 - x, 40], { fills: solid(0) })]);
  assert.deepEqual(changesOf(one(24), one(40)).filter(c => c.includes('left')), ['change 1:2 w 336 → 320; left 24 → 40']);
});

test('the size of a box that shows nothing is said, also with another change', () => {
  const page = (height: number, color: number, sizing: 'FIXED' | 'HUG' = 'FIXED') => screen([
    frame('1:2', [0, 0, 360, height], [text('1:3', [0, 0, 80, 20], 'One')], { layoutSizingVertical: sizing }),
    text('1:4', [0, height, 80, 20], 'Two', { fills: solid(color) }),
  ], { layoutMode: 'VERTICAL' });
  assert.deepEqual(changesOf(page(50, 0), page(90, 0)), ['change 1:3 box h 50 → 90']);
  assert.deepEqual(changesOf(page(50, 0), page(90, 1)).sort(), ['change 1:3 box h 50 → 90', 'change 1:4 fill #000000 → #ff0000']);
  assert.deepEqual(changesOf(page(50, 0), page(50, 0)), []);

  // Around a component with another variant too, and not when the box only follows what it holds.
  const button = (state: string, height: number, sizing: 'FIXED' | 'HUG') => screen([frame('1:2', [0, 0, 360, height],
    [use('1:3', 'Button', [0, 0, 80, sizing === 'HUG' ? height : 20], [], variants(state))], { layoutSizingVertical: sizing })], { layoutMode: 'VERTICAL' });
  assert.deepEqual(changesOf(button('On', 50, 'FIXED'), button('Off', 90, 'FIXED')), ['change 1:3 State: On → Off; box h 50 → 90']);
  assert.doesNotMatch(changesOf(button('On', 50, 'HUG'), button('Off', 90, 'HUG')).join(), /box/);
});

test('a layer that is wrapped in a box without paint and moves is not lost', () => {
  const title = (x: number) => text('1:3', [x, 0, 100, 20], 'Title');
  const wrapped = screen([frame('1:2', [0, 0, 360, 20], [title(10)])], { layoutMode: 'VERTICAL' });
  assert.deepEqual(changesOf(screen([title(0)], { layoutMode: 'VERTICAL' }), wrapped), ['change 1:3 left 0 → 10']);
});

test('equal items keep their order: another one does not make them move or change color', () => {
  const card = (id: string, i: number, title: string, color: number) => frame(id, [0, i * 50, 360, 40],
    [text(`${id};1`, [0, i * 50, 100, 20], title, { fills: solid(color) })], { name: 'Card' });
  const list = (second: string) => screen([card('1:1', 0, 'Title', 0), card('1:2', 1, second, 0), card('1:3', 2, 'Title', 1)], { layoutMode: 'VERTICAL' });
  assert.deepEqual(changesOf(list('Title'), list('Sold out')), ['change 1:2;1 text "Title" → "Sold out"']);
});

test('the one of equal items that leaves is told by its look', () => {
  const list = (colors: number[]) => screen(colors.map((color, i) => text(`1:${color}`, [0, i * 20, 100, 20], 'Item', { fills: solid(color) })),
    { layoutMode: 'VERTICAL' });
  assert.deepEqual(changesOf(list([0, 0.5, 1]), list([0, 1])), ['leaves 1:0.5']);
});

test('equal lines come with every id', () => {
  const list = (color: number) => screen(['a', 'b'].map((id, i) => frame(`1:${id}`, [0, i * 40, 360, 40],
    [node(`2:${id}`, 'RECTANGLE', [0, i * 40, 40, 40], { fills: solid(color) })], { name: 'Row' })), { layoutMode: 'VERTICAL' });
  const answer = run(list(0), { ...list(1), id: '2:1' });
  assert.deepEqual(answer.changes[0]!.ids, ['2:a', '2:b']);
  assert.match(formatComparison(answer), /\[2:a 2:b\] ×2: fill/);
});

test('a layer that enters inside an instance comes with its content', () => {
  const card = (labels: string[]) => screen([use('1:2', 'Card', [0, 0, 360, 200],
    labels.map((label, i) => text(`1:${label}`, [0, i * 30, 100, 20], label)), { layoutMode: 'VERTICAL' })]);
  assert.match(linesOf(card(['One']), card(['One', 'Two'])).join('\n'), /\+ .*"Two" \[1:Two\].*\n {6}1:Two TEXT .*"Two"/);
});

test('another type and another stacking order are said', () => {
  const shape = (type: string) => screen([node('1:2', type, [0, 0, 40, 40], { fills: solid(0) })]);
  assert.deepEqual(changesOf(shape('RECTANGLE'), shape('ELLIPSE')), ['change 1:2 type rectangle → ellipse']);
  const stack = (order: number[]) => screen(order.map(i => node(`1:${i}`, 'RECTANGLE', [0, i * 10, 40, 40], { fills: solid(i / 2) })));
  assert.deepEqual(changesOf(stack([0, 1]), stack([1, 0])), ['change 1:1 layer order: now below rectangle']);
});

test('a difference that no line says is not "no difference"', () => {
  const shape = (smooth: number) => screen([node('1:2', 'RECTANGLE', [0, 0, 40, 40], { fills: solid(0), ...{ cornerSmoothing: smooth } as object })]);
  assert.equal(linesOf(shape(0), { ...shape(1), id: '2:1' })[1], '2:1 360x640: differs in what compare does not read: 1:2');
  const many = (smooth: number) => screen([0, 1, 2, 3, 4].map(i => node(`4:${i}`, 'RECTANGLE', [0, i * 50, 40, 40], { fills: solid(0), ...{ cornerSmoothing: smooth } as object })));
  assert.match(linesOf(many(0), { ...many(1), id: '2:1' })[1]!, /does not read: 4:0 4:1 4:2 \+2$/);
});

test('another variant says when the inside differs in color, image or radius', () => {
  const card = (state: string, color: number) => screen([use('1:2', 'Card', [0, 0, 360, 100],
    [node('1:3', 'RECTANGLE', [0, 0, 40, 40], { fills: solid(color) })], variants(state))]);
  assert.match(changesOf(card('On', 0), card('Off', 1))[0]!, /State: On → Off; inside not compared: props$/);
  assert.match(changesOf(card('On', 0), card('Off', 0))[0]!, /State: On → Off$/);
});

test('the same node given twice comes once', () => {
  const other = screen([], { id: '2:1' });
  assert.equal(run(screen([]), other, other).screens.length, 1);
});

/** A text that changes its color, and another thing that changes: the second one is never silent. */
const besides = (other: (changed: boolean) => DesignNode, over: Partial<DesignNode> = { layoutMode: 'VERTICAL' }) => {
  const made = (changed: boolean) => screen([text('1:9', [0, 0, 100, 20], 'Title', { fills: solid(changed ? 1 : 0) }), other(changed)], over);
  const answer = linesOf(made(false), { ...made(true), id: '2:1' });
  assert.match(answer.join('\n'), /\[1:9\]: fill #000000 → #ff0000/);
  return answer.slice(2).filter(line => !line.includes('[1:9]'));
};
const badge = (x: number) => node('1:3', 'RECTANGLE', [x, 40, 40, 40], { fills: solid(0) });

test('besides another line, a child that moves inside a box without paint is said', () => {
  assert.deepEqual(besides(changed => frame('1:2', [0, 40, 360, 40], [badge(changed ? 20 : 0)])), ['  ~ rectangle [1:3]: left 0 → 20']);
});

test('besides another line, a box that is placed by position says the move of its layer', () => {
  assert.deepEqual(besides(changed => frame('1:2', [changed ? 200 : 20, 40, 40, 40], [badge(changed ? 200 : 20)], { layoutPositioning: 'ABSOLUTE' })),
    ['  ~ rectangle [1:3]: left 20 → 200']);
});

test('besides another line, a height that hugs and that nothing inside explains is said', () => {
  const card = (changed: boolean) => frame('1:2', [0, 40, 360, changed ? 56 : 40], [], { name: 'Card', fills: solid(0), layoutSizingVertical: 'HUG' });
  assert.deepEqual(besides(card), ['  ~ "Card" [1:2]: h 40 → 56']);
});

test('a height that only follows what changed inside is not a line', () => {
  const card = (words: string, height: number) => screen([frame('1:2', [0, 0, 360, height],
    [text('1:3', [0, 0, 100, height], words, { layoutSizingVertical: 'HUG' })], { name: 'Card', fills: solid(0), layoutMode: 'VERTICAL', layoutSizingVertical: 'HUG' })]);
  assert.deepEqual(changesOf(card('One', 20), card('One and two', 40)), ['change 1:3 text "One" → "One and two"']);
});

test('besides another line, a fixed size of a box without paint is said', () => {
  const box = (changed: boolean) => frame('1:2', [0, 40, changed ? 120 : 100, 40], [], { name: 'Spacer' });
  assert.deepEqual(besides(box), ['  ~ "Spacer" [1:2]: w 100 → 120']);
});

test('besides another line, another font style is said', () => {
  const words = (changed: boolean) => text('1:2', [0, 40, 100, 20], 'Body', { style: { fontSize: 12, fontStyle: changed ? 'Condensed' : 'Regular' } });
  assert.deepEqual(besides(words), ['  ~ text "Body" [1:2]: font style Regular → Condensed']);
});

test('besides another line, what compare does not read is listed by layer', () => {
  const words = (changed: boolean) => text('1:2', [0, 40, 100, 20], 'Body', { style: { ...{ textAutoResize: changed ? 'HEIGHT' : 'NONE' } as object } });
  assert.deepEqual(besides(words), ['  differs in what compare does not read: 1:2']);
  const clipped = (changed: boolean) => frame('1:4', [0, 40, 40, 40], [badge(20)], { name: 'Window', clipsContent: changed });
  assert.deepEqual(besides(clipped), ['  ~ "Window" [1:4]: now clips']);
});

test('a gap that no space shows is said', () => {
  const stack = (itemSpacing: number) => screen([frame('1:2', [0, 0, 100, 40], [0, 1].map(i => node(`1:${3 + i}`, 'RECTANGLE',
    [0, 0, 40, 40], { fills: solid(i / 2) })), { name: 'Stack', layoutMode: 'VERTICAL', itemSpacing })]);
  assert.deepEqual(changesOf(stack(-40), stack(-32)), ['change 1:2 item spacing: -40 → -32']);
});

test('two drawings that only their names tell apart are followed when they change places', () => {
  const row = (names: string[]) => screen([frame('1:2', [0, 0, 100, 24], names.map((name, i) => frame(`1:${name}`, [i * 40, 0, 24, 24],
    [node(`2:${name}`, 'VECTOR', [i * 40, 0, 24, 24], { fills: solid(0) })], { name })), { name: 'Icons', layoutMode: 'HORIZONTAL' })]);
  assert.match(changesOf(row(['Mail', 'Phone']), row(['Phone', 'Mail'])).join(), /moved: now/);
});

test('a layer that fills a container follows its padding, and else its size is said', () => {
  const box = (width: number, padding: number) => screen([frame('1:2', [0, 0, 200, 40], [
    node('1:3', 'RECTANGLE', [padding, 0, width, 40], { fills: solid(0), layoutSizingHorizontal: 'FILL' }),
  ], { name: 'Field', layoutMode: 'HORIZONTAL', paddingLeft: padding, paddingRight: padding, fills: solid(0.5) })]);
  assert.doesNotMatch(changesOf(box(168, 16), box(136, 32)).join(), /w 168/);
  assert.match(changesOf(box(168, 16), box(120, 16)).join(), /1:3 .*w fill|1:3 w 168 → 120/);
});

test('in a screen of another width, the height of a text that wraps is not a line', () => {
  const page = (width: number, height: number) => screen([frame('1:2', [0, 0, width, height],
    [text('1:3', [0, 0, width, height], 'A long line', { layoutSizingHorizontal: 'FILL' })],
    { name: 'Body', layoutMode: 'VERTICAL', layoutSizingHorizontal: 'FILL', layoutSizingVertical: 'HUG', fills: solid(0.5) })], {}, width);
  assert.deepEqual(changesOf(page(360, 20), page(180, 40)).filter(c => c.includes('h 20')), []);
});

test('a tree of 40 levels is compared', () => {
  const deep = (words: string) => screen([Array.from({ length: 40 }, (_, i) => i).reduce<DesignNode>(
    (inside, i) => frame(`3:${i}`, [0, 0, 100, 20], [inside], { name: `Level ${i}`, fills: solid(0) }),
    text('1:2', [0, 0, 100, 20], words))]);
  assert.deepEqual(changesOf(deep('a'), deep('b')), ['change 1:2 text "a" → "b"']);
  assert.deepEqual(changesOf(deep('a'), deep('a')), []);
});

test('a layer placed by position that moves is said once, not as a space of its container too', () => {
  const field = (y: number, label = '1:4', type = 'TEXT'): DesignNode => node('1:1', 'FRAME', [0, 0, 200, 60], { children: [
    node('1:2', 'FRAME', [0, 0, 200, 60], { name: 'Field', layoutMode: 'VERTICAL', paddingTop: 16, children: [
      node('1:3', 'TEXT', [0, 16, 200, 20], { characters: 'Value' }),
      node(label, type, [10, y, 40, 10], { ...(type === 'TEXT' ? { characters: 'Label' } : { fills: solid(0) }), layoutPositioning: 'ABSOLUTE' }),
    ] }),
  ] });
  assert.deepEqual(changesOf(field(2), field(6)), ['change 1:4 top 2 → 6']);
  // Another layer there: its own line does not say where it is.
  assert.ok(changesOf(field(2), field(12, '1:5', 'RECTANGLE')).some(c => c.includes('space top: 2 → 12')));
});

test('a gradient that only follows the size of its layer is no difference', () => {
  const fills = (type: string, blue = 1, x = 0.75) => [{ type: `GRADIENT_${type}`,
    gradientStops: [{ position: 0, color: { r: 1, g: 0, b: 0, a: 1 } }, { position: 0.2, color: { r: 0, g: 1, b: 0, a: 1 } }, { position: 1, color: { r: 0, g: 0, b: blue, a: 1 } }],
    gradientHandlePositions: [{ x: 0.5, y: 0.5 }, { x, y: 0.9 }, { x: 0.2, y: 0.7 }] }];
  const one = (width: number, own: DesignNode['fills'], over: Partial<DesignNode> = {}) => screen([node('1:2', 'RECTANGLE', [0, 0, width, 100], { fills: own!, ...over })], {}, width);
  for (const type of ['LINEAR', 'RADIAL', 'ANGULAR', 'DIAMOND']) {
    assert.deepEqual(changesOf(one(360, fills(type)), one(720, fills(type))), [], type);
    assert.match(changesOf(one(360, fills(type)), one(720, fills(type, 0.5)))[0]!, /fill .* → /);
    assert.match(changesOf(one(360, fills(type)), one(720, fills(type, 1, 0.6)))[0]!, /fill .* → /);
  }
  const edge = (weight: number) => ({ strokes: fills('LINEAR'), strokeWeight: weight });
  assert.deepEqual(changesOf(one(360, solid(1), edge(2)), one(720, solid(1), edge(2))), []);
  assert.match(changesOf(one(360, solid(1), edge(2)), one(720, solid(1), edge(4)))[0]!, /stroke .* → /);
});
