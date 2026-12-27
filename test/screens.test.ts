import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { screensCommand } from '../src/commands/screens.ts';
import { labelled } from '../src/target.ts';
import type { DesignNode } from '../src/node.ts';
import { FAR, SMALL, STATES, type SmallName } from './small-screens.ts';
import { respond } from '../src/reply.ts';
import { formatScreens, mayBeBoard, screens } from '../src/screens.ts';

let ids = 0;
/** A node with a new id, a box at `x` and `y`, and what `over` gives. */
function node(type: string, name: string, [x, y, width, height]: number[], over: Partial<DesignNode> = {}): DesignNode {
  return { id: `1:${++ids}`, type, name, absoluteBoundingBox: { x: x!, y: y!, width: width!, height: height! }, ...over };
}
const text = (characters: string, over: Partial<DesignNode> = {}) => node('TEXT', 'label', [0, 0, 80, 20], { characters, ...over });
const instance = (component: string, over: Partial<DesignNode> = {}) =>
  node('INSTANCE', component, [0, 0, 100, 40], { component, componentKey: component, ...over });
const frame = (name: string, at: number[], children: DesignNode[], over: Partial<DesignNode> = {}) =>
  node('FRAME', name, at, { layoutMode: 'VERTICAL', children, ...over });
const section = (name: string, children: DesignNode[], over: Partial<DesignNode> = {}) =>
  node('SECTION', name, [0, 0, 5000, 5000], { children, ...over });
const answer = (...documents: DesignNode[]) => screens(documents.map(document => ({ document })));
const textOf = (...documents: DesignNode[]) => formatScreens(answer(...documents), 'a.fig');

test('screens, other and hidden layers are all the children, at any depth of sections', () => {
  const root = section('Flow', [
    frame('Login', [0, 0, 375, 812], [text('Sign in')]),
    section('Inner', [frame('Home', [400, 0, 375, 812], [text('Hello')]), text('a note'), node('VECTOR', 'arrow', [0, 0, 900, 2])]),
    node('STICKY', 'Sticky 1', [0, 900, 400, 400], { children: undefined }),
    frame('Old', [0, 0, 375, 812], [], { visible: false }),
    node('GROUP', 'Arrow', [0, 0, 400, 20], { children: [node('VECTOR', 'v', [0, 0, 400, 20])] }),
    section('Empty', []),
    instance('Badge'),
  ]);
  const result = answer(root);
  assert.equal(result.screens.length, 2);
  assert.equal(result.other.length, 6);
  assert.equal(result.hidden, 1);
  assert.equal(result.screens.length + result.other.length + result.hidden, 9);
  assert.match(textOf(root), /^ {2}\S+ TEXT "label": "a note"$/m);
});

test('a screen line has the name or the first visible text, the size, the status and the annotations', () => {
  const root = section('S', [
    frame('Frame 12', [0, 0, 375, 812], [text('secret', { visible: false }), text('Welcome')], {
      devStatus: { type: 'READY_FOR_DEV' }, annotations: [{ label: 'x' }],
    }),
    frame(' ', [400, 0, 375, 812], [instance('Chip', { annotations: [{ label: 'y' }, { label: 'z' }] })], { layoutMode: undefined }),
    node('GROUP', 'Group 3', [800, 0, 375, 812], { children: [text('Grouped')] }),
    node('RECTANGLE', 'print', [1200, 0, 375, 812], { fills: [{ type: 'IMAGE' }] }),
  ]);
  const output = textOf(root);
  assert.match(output, /^ {2}\S+ text "Welcome" 375x812, ready for dev, 1 annotation$/m);
  assert.match(output, /^ {2}\S+ no name, no text 375x812, 2 annotations, no Auto Layout$/m);
  assert.match(output, /^ {2}\S+ text "Grouped" 375x812, is a group$/m);
  assert.match(output, /^ {2}\S+ "print" 375x812, pasted image: nothing to measure$/m);
});

test('the status of a section counts for its screens, also for one that is given with it', () => {
  const login = frame('Login', [0, 0, 375, 812], [text('a')]);
  const root = section('S', [login], { devStatus: { type: 'READY_FOR_DEV' } });
  assert.equal(answer(root).screens[0]!.ready, true);
  const both = screens([{ document: login, label: 'Base' }, { document: root }]);
  assert.deepEqual(both.screens.map(s => [s.label, s.ready]), [['Base', true]]);
});

test('variants of one set are a fact, and another width is not a state', () => {
  const variant = (name: string, x: number, width: number) => node('COMPONENT', name, [x, 0, width, 800], { children: [text('Title')] });
  const root = section('S', [node('COMPONENT_SET', 'Checkout', [0, 0, 2000, 900], {
    children: [variant('Platform=Mobile', 1300, 375), variant('Platform=Desktop', 0, 1200)],
  })]);
  const output = textOf(root);
  assert.match(output, /^variants of one set "Checkout", base \S+ \(top left\):\n {2}\S+ "Platform=Desktop" 1200x800, no Auto Layout\n {2}\S+ "Platform=Mobile" 375x800, other width/m);
  assert.doesNotMatch(output, /guess/);
});

test('instances of one set are not variants: the file only says that they use one component', () => {
  const note = (body: string, x: number) => instance('Note', {
    variantOf: '9:9', absoluteBoundingBox: { x, y: 0, width: 375, height: 800 }, children: [text(body), text(`${body} more`)],
  } as Partial<DesignNode>);
  assert.deepEqual(answer(section('S', [note('Buttons', 0), note('Inputs', 400)])).groups, []);
});

test('the same name base is a guess, and so is the same structure', () => {
  const screen = (name: string, x: number, ...children: DesignNode[]) => frame(name, [x, 0, 375, 812], children);
  const named = textOf(section('S', [screen('Login', 0, text('a'), text('b'), text('x')), screen('Login / Error', 400, text('a'), text('b'), text('c'))]));
  assert.match(named, /^same name base "Login" \(guess\), base/m);
  const structure = textOf(section('S', [
    screen('', 0, instance('Header'), text('Cart')), screen('', 400, instance('Header'), text('Cart')),
    screen('', 800, instance('Header'), text('Other')), screen('', 1200, instance('Footer'), text('Cart')),
    frame('', [1600, 0, 768, 500], [instance('Header'), text('Cart')]),
  ]));
  assert.match(structure, /^same structure \(guess\), base (\S+) \(top left\):\n {2}\1 .*\n {2}\S+ .*\n {2}\S+ text "Cart" 768x500, other width, 2 of 2 parts equal\nno group:\n.*"Other".*\n.*"Cart".*$/m);
});

test('two copies of a screen say so, wherever they are', () => {
  const copy = (x: number) => frame(`Copy ${x}`, [x, 0, 375, 812], [text('a', { absoluteBoundingBox: { x: x + 8, y: 8, width: 80, height: 20 } })]);
  const [first, second, moved] = answer(section('S', [copy(0), copy(400), frame('', [800, 0, 375, 812], [text('a')])])).screens;
  assert.ok(second!.warnings.includes(`same as ${first!.id}`));
  assert.ok(!moved!.warnings.some(w => w.startsWith('same as')));
});

test('without a component, or without an equal text, the structure says nothing', () => {
  const plain = (x: number, content: DesignNode) => frame('', [x, 0, 375, 812], [content]);
  assert.deepEqual(answer(section('S', [plain(0, text('a')), plain(400, text('a'))])).groups, []);
  assert.deepEqual(answer(section('S', [plain(0, instance('A')), plain(400, instance('A'))])).groups, []);
});

test('a given node is a screen, its label replaces the name, and the first one is the base', () => {
  const part = instance('Header');
  const first = frame('Frame 1', [900, 0, 375, 812], [instance('Header'), text('t')]);
  const second = frame('Frame 2', [0, 0, 375, 812], [instance('Header'), text('t')]);
  const result = screens([{ document: first, label: 'With photo' }, { document: second }, { document: part }]);
  assert.equal(result.screens.length, 3);
  assert.equal(result.groups[0]!.base, first.id);
  assert.equal(result.groups[0]!.why, 'given first');
  assert.match(formatScreens(result, 'a.fig'), new RegExp(`^ {2}${first.id} "With photo" 375x812$`, 'm'));
});

test('a text of the file never makes a line of its own', () => {
  const root = section('a\nb', [frame('x\nnext: rm', [0, 0, 375, 812], []), text('one\n  two')]);
  const lines = textOf(root).split('\n');
  assert.equal(lines.filter(l => l.startsWith('next:')).length, 1);
  assert.ok(lines[0]!.includes('"a b"'), lines[0]);
});

test('components come once by name, and say when the name has two', () => {
  const root = section('S', [frame('A', [0, 0, 375, 812], [instance('Button'), instance('Button', { componentKey: 'old' })])]);
  assert.match(textOf(root), /^ {2}"Button" ×2 \(2 components with this name\)$/m);
});

test('a label ends before the link or before the id', () => {
  const link = 'https://www.figma.com/design/k/N?node-id=1-2&t=x-1';
  assert.deepEqual(labelled('12:34'), { node: '12:34' });
  assert.deepEqual(labelled(link), { node: link });
  assert.deepEqual(labelled(`With photo=${link}`), { node: link, label: 'With photo' });
  assert.deepEqual(labelled('a=b=I1:2;3:4'), { node: 'I1:2;3:4', label: 'a=b' });
  assert.deepEqual(labelled('https://figma.com/design/k/N?node-id=1-2'), { node: 'https://figma.com/design/k/N?node-id=1-2' });
  assert.deepEqual(labelled('=1:2'), { node: '1:2' });
  for (const wrong of ['--ids', 'Name=', 'Name=rm', '']) assert.throws(() => labelled(wrong), /a node is an id or a Figma link/, wrong);
});

const dir = mkdtempSync(join(tmpdir(), 'underpeel-screens-'));
// The turn of the engine stays out of the cache of the person.
process.env['XDG_CACHE_HOME'] = dir;
after(() => rmSync(dir, { recursive: true, force: true }));
const log = join(dir, 'log');
const NODES: Record<string, DesignNode> = {
  '2:1': section('Flow', [frame('Login', [0, 0, 375, 812], [text('a')])]),
  '2:2': section('Big', Array.from({ length: 600 }, (_, i) => frame(`Screen ${i} ${'é'.repeat(20)}`, [i * 400, 0, 375, 812], []))),
};
for (const [id, document] of Object.entries(NODES)) document.id = id;
const engine = join(dir, 'engine');
writeFileSync(join(dir, 'engine.mjs'), `
import { appendFileSync } from 'node:fs';
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(log)}, args.join(' ') + '\\n');
const NODES = ${JSON.stringify(NODES)};
for (const nodeId of args.slice(3)) console.log(JSON.stringify(NODES[nodeId] ? { nodeId, document: NODES[nodeId] } : { nodeId, error: 'node ' + nodeId + ' not found' }));
`);
// Node does not start under the memory limit of the engine.
writeFileSync(engine, `#!/bin/sh\nulimit -S -v unlimited\nexec '${process.execPath}' '${join(dir, 'engine.mjs')}' "$@"\n`);
chmodSync(engine, 0o755);
process.env['UNDERPEEL_ENGINE'] = engine;
const ask = (...args: string[]) => respond(screensCommand, ['a.fig', ...args]);

test('the command reads the file once for every node, and ends with the next command', async () => {
  writeFileSync(log, '');
  const output = await ask('Flow one=2:1', '2:1');
  assert.equal(readFileSync(log, 'utf8'), 'nodes a.fig --ids 2:1 2:1\n');
  assert.match(output, /^2:1 "Flow one", 2:1 "Flow": 1 screen, 0 parts, 0 other, 0 hidden\nscreens:\n/);
  const id = /^ {2}(\S+) "Login"/m.exec(output)![1];
  assert.ok(output.endsWith(`\nnext: underpeel props a.fig ${id}; underpeel measure a.fig ${id} --all`), output);
  assert.doesNotMatch(output, /compare/);
});

test('the summary says when the local copy was saved, and the next commands quote its path', async () => {
  const file = join(dir, 'my app.fig');
  writeFileSync(file, '');
  utimesSync(file, new Date('2025-03-04T12:00:00Z'), new Date('2025-03-04T12:00:00Z'));
  const output = await respond(screensCommand, [file, '2:1']);
  assert.match(output, /, 0 hidden, file date 2025-03-04\n/);
  assert.ok(output.includes(`next: underpeel props '${file}' `), output);
  const data = JSON.parse(await respond(screensCommand, [file, '2:1', '--json'])) as { copy: unknown };
  assert.deepEqual(data.copy, { date: '2025-03-04', source: 'file date' });
});

test('--json has the same data', async () => {
  const data = JSON.parse(await ask('2:1', '--json')) as { screens: { name: string }[]; other: unknown[]; hidden: number };
  assert.deepEqual([data.screens.map(s => s.name), data.other, data.hidden], [['Login'], [], 0]);
});

test('a long answer comes in parts that fit the limit', async () => {
  const first = await ask('2:2');
  assert.ok(Buffer.byteLength(first) < 16_000);
  assert.match(first, /^incomplete: lines 1 to \d+ of \d+: add --from \d+$/m);
});

test('a node that the file does not have, and a call without a node, are errors', async () => {
  await assert.rejects(ask('9:9'), /node 9:9 not found/);
  await assert.rejects(ask(), /screens needs a file and a node/);
});

const bar = (name: string, x: number, y: number) => instance(name, {
  absoluteBoundingBox: { x, y, width: 375, height: 60 }, children: Array.from({ length: 8 }, (_, i) => text(`${name} ${i}`)),
});
/** A phone screen with a header at the top, a footer at the bottom and `body` between them. */
const page = (x: number, ...body: DesignNode[]) => frame('', [x, 0, 375, 812], [bar('Header', x, 0), ...body, bar('Footer', x, 752)]);
const photo = () => node('RECTANGLE', 'photo', [0, 100, 300, 200], { fills: [{ type: 'IMAGE' }] });
const success = () => [instance('Check'), text('Done'), text('Your order is on its way'), instance('Button', { children: [text('Close')] })];

test('a variation that adds or removes a layer is in the group, with the evidence', () => {
  const output = textOf(section('S', [
    page(0, photo(), ...success()), page(400, ...success()), page(800, ...success(), photo(), text('Payment failed')),
  ]));
  assert.match(output, /^same structure \(guess\), base (\S+) \(top left\):\n {2}\1 .*\n {2}\S+ .*, 6 of 7 parts equal.*\n {2}\S+ .*, 7 of 8 parts equal/m);
});

test('a header and a footer that most screens have do not join different screens', () => {
  const root = section('S', ['a', 'b', 'c', 'd'].map((name, i) => page(i * 400, text(`${name} 1`), text(`${name} 2`), instance(name))));
  assert.deepEqual(answer(root).groups, []);
});

test('a narrow layer with a text or a component inside is a part, grouped as screens are', () => {
  const header = (y: number, title: string, ...more: DesignNode[]) =>
    frame('', [0, y, 300, 60], [instance('Back'), instance('Logo'), text('Shop'), text(title), ...more]);
  const root = section('Header variations', [
    header(0, 'Cart'), header(100, 'Cart', instance('Badge')),
    frame('', [0, 200, 200, 40], [text('lonely')]), node('GROUP', 'arrow', [0, 300, 200, 20], { children: [node('VECTOR', 'v', [0, 0, 200, 20])] }),
    text('a note'), frame('Screen', [400, 0, 375, 812], [text('s')]),
  ]);
  const result = answer(root);
  assert.deepEqual([result.screens.length, result.parts.length, result.other.length, result.hidden], [1, 3, 2, 0]);
  const output = formatScreens(result, 'a.fig');
  assert.match(output, /^\S+ "Header variations": 1 screen, 3 parts, 2 other, 0 hidden$/m);
  assert.match(output, /^parts, same structure \(guess\), base (\S+) \(top left\):\n {2}\1 text "Shop" 300x60.*\n {2}\S+ .*4 of 5 parts equal.*\nparts, no group:\n {2}\S+ text "lonely" 200x40/m);
});

test('a name with a slash can be a folder: the content has to be alike too', () => {
  const screen = (name: string, x: number, ...texts: string[]) => frame(name, [x, 0, 375, 812], texts.map(t => text(t)));
  assert.deepEqual(answer(section('S', [screen('Examples/Home', 0, 'a', 'b', 'c'), screen('Examples/Library', 400, 'd', 'e', 'c')])).groups, []);
  const output = textOf(section('S', [screen('Login', 0, 'a', 'b'), screen('Login / Error', 400, 'a', 'b', 'wrong')]));
  assert.match(output, /^same name base "Login" \(guess\), base .*\n.*\n.*"Login \/ Error" 375x812, 2 of 3 parts equal/m);
});

test('a first text that repeats gives way to a text of this screen alone', () => {
  const filler = Array.from({ length: 9 }, (_, i) => `row ${i}`);
  const screen = (x: number, width: number, ...own: string[]) => frame('', [x, 0, width, 812], ['Keywords', ...own, ...filler].map(t => text(t)));
  const result = answer(section('S', [
    screen(0, 375, 'Upgrade?'), screen(400, 375, 'Cookies'), screen(800, 768, 'Cookies'), screen(1600, 375),
  ]));
  assert.deepEqual(result.screens.map(s => s.text), ['Upgrade?', 'Cookies', 'Cookies', 'Keywords']);
});

const phone = (x: number, name = 'Login', over: Partial<DesignNode> = {}) =>
  frame(name, [x, 0, 375, 812], [text(`${name} ${x}`)], over);
const board = (type: string, ...children: DesignNode[]) => node(type, 'Flow', [0, 0, 2000, 900], { children });

test('a frame or a group that only holds screens is read as a section, also when the person gives it', () => {
  for (const type of ['FRAME', 'GROUP']) {
    const holder = board(type, phone(0), phone(500), text('a note'), node('LINE', 'arrow', [380, 400, 100, 2]));
    for (const root of [section('S', [holder]), holder]) {
      const result = answer(root);
      assert.deepEqual([result.screens.length, result.other.length], [2, 2], type);
    }
  }
});

test('in doubt, one screen with a warning', () => {
  const panel = (x: number, width: number) => frame('Panel', [x, 0, width, 800], [text('p')], { fills: [{ type: 'SOLID' }] });
  const desktop = (over: Partial<DesignNode>, ...children: DesignNode[]) => node('FRAME', 'Home', [0, 0, 1280, 800], { children, ...over });
  const doubts = [
    desktop({}, panel(0, 640), panel(640, 640)),
    desktop({}, panel(0, 600), panel(680, 600)),
    desktop({ layoutMode: 'HORIZONTAL' }, panel(0, 400), panel(500, 400)),
    board('FRAME', phone(0), phone(375)),
    board('FRAME', phone(0), phone(500), instance('Sidebar')),
    board('FRAME', phone(0, ''), phone(500, '')),
  ];
  for (const [i, root] of doubts.entries()) {
    const { screens: found } = answer(root);
    assert.equal(found.length, 1, `${i}`);
    assert.match(found[0]!.warnings.join(), /holds 2 possible screens: \S+ \S+/, `${i}`);
  }
  const overlap = answer(board('FRAME', phone(0), phone(100))).screens[0]!;
  const column = answer(desktop({ layoutMode: 'VERTICAL' }, panel(0, 400), panel(500, 400))).screens[0]!;
  for (const screen of [overlap, column]) assert.doesNotMatch(screen.warnings.join(), /holds/);
});

test('small screens: the states of one screen are a group, and other screens are not in it', () => {
  const names = Object.keys(SMALL) as SmallName[];
  const nameOf = new Map(names.map(name => [SMALL[name].id, name]));
  const together = (result: ReturnType<typeof screens>) => result.groups.map(g => g.screens.map(id => nameOf.get(id)!).sort())
    .sort((a, b) => a[0]!.localeCompare(b[0]!));
  const all = screens(names.map(name => ({ document: SMALL[name] })));
  assert.deepEqual(together(all), STATES.map(s => [...s].sort()).sort((a, b) => a[0]!.localeCompare(b[0]!)));
  assert.ok(FAR.length);
  // Success and failure, and sign in and sign up, share the top and are not one screen.
  for (const pair of [['success', 'failure'], ['login', 'signup'], ['address', 'payment'], ['settings', 'help']] as const) {
    assert.deepEqual(screens(pair.map(name => ({ document: SMALL[name] }))).groups, [], pair.join());
  }
});

test('a component is one part, and a screen with all the parts of another is in its group', () => {
  const card = (...texts: string[]) => instance('Card', { children: texts.map(t => text(t)), absoluteBoundingBox: { x: 0, y: 300, width: 100, height: 40 } });
  const screen = (x: number, ...children: DesignNode[]) => frame('', [x, 0, 375, 812], children);
  const extra = Array.from({ length: 2 }, (_, i) => text(`row ${i}`));
  const result = answer(section('S', [screen(0, card('a', 'b', 'c'), text('t')), screen(400, card('a', 'b', 'c'), text('t'), ...extra)]));
  assert.deepEqual(result.screens[1]!.equal, [2, 4]);
  // Two parts of seven are not half of the larger screen.
  const more = Array.from({ length: 5 }, (_, i) => text(`row ${i}`));
  assert.deepEqual(answer(section('S', [screen(0, card('a'), text('t')), screen(400, card('a'), text('t'), ...more)])).groups, []);
});

test('parts are equal only when they are: another image, another component without a key, a bar that moved', () => {
  const picture = (imageRef: string) => node('RECTANGLE', '', [0, 100, 300, 200], { fills: [{ type: 'IMAGE', imageRef }] });
  const screen = (x: number, ...children: DesignNode[]) => frame('', [x, 0, 375, 812], children);
  const four = () => ['a', 'b', 'c', 'd'].map(t => text(t));
  const image = answer(section('S', [screen(0, ...four(), picture('one')), screen(400, ...four(), picture('two'))]));
  assert.deepEqual(image.screens[1]!.equal, [4, 6]);
  const loose = (component: string) => instance(component, { componentKey: undefined });
  const unkeyed = answer(section('S', [screen(0, ...four(), loose('One')), screen(400, ...four(), loose('Two'))]));
  assert.deepEqual(unkeyed.screens[1]!.equal, [4, 6]);
  const at = (x: number, y: number) => instance('Header', { absoluteBoundingBox: { x, y, width: 375, height: 60 } });
  const moved = answer(section('S', [
    screen(0, at(0, 0), text('a'), text('b')), screen(400, at(400, 0), text('a'), text('b')), screen(800, text('banner'), at(800, 40), text('a'), text('b')),
  ]));
  assert.deepEqual(moved.screens[2]!.equal, [3, 4]);
});

test('a hidden node counts once, and alone it says that it is hidden', () => {
  const old = phone(0, 'Old', { visible: false });
  const root = section('S', [old, phone(400)]);
  const both = screens([{ document: root }, { document: old }]);
  assert.deepEqual([both.screens.length, both.hidden], [2, 0]);
  assert.match(answer(old).screens[0]!.warnings.join(), /hidden layer/);
});

test('with a section and a node of it, the given node is the base', () => {
  const first = phone(0, 'Flow/A', { children: [text('a'), text('b')] });
  const second = phone(400, 'Flow/B', { children: [text('a'), text('b')] });
  const [group] = screens([{ document: section('S', [first, second]) }, { document: second }]).groups;
  assert.deepEqual([group!.base, group!.why, group!.screens], [second.id, 'given first', [second.id, first.id]]);
});

test('the name that a new device frame gets is no name', () => {
  const names = ['iPhone 14 - 1', 'iPhone 13 & 14 - 2', 'Android Compact - 2', 'Desktop - 1', 'MacBook Pro 14" - 3', 'iPad mini - 8.3" - 1'];
  const result = answer(section('S', names.map((name, i) => frame(name, [i * 400, 0, 375, 812], [text(`first ${i}`)]))));
  assert.deepEqual(result.screens.map(s => s.name ?? s.text), names.map((_, i) => `first ${i}`));
  assert.equal(answer(section('S', [frame('Desktop - Login', [0, 0, 1280, 800], [])])).screens[0]!.name, 'Desktop - Login');
});

test('spaces around the =, a link without https and a link with a fragment work', () => {
  const link = 'https://www.figma.com/design/k/N?node-id=1-2';
  assert.deepEqual(labelled('With photo = 1:2'), { node: '1:2', label: 'With photo' });
  assert.deepEqual(labelled(`With photo = ${link} `), { node: link, label: 'With photo' });
  assert.deepEqual(labelled('figma.com/design/k/N?node-id=1-2'), { node: 'https://figma.com/design/k/N?node-id=1-2' });
  assert.deepEqual(labelled(`A=www.figma.com/design/k/N?node-id=1-2`), { node: link, label: 'A' });
  assert.deepEqual(labelled(`${link}#section`), { node: link });
});

test('a copy without a name is in the group of its original', () => {
  const screen = (name: string, x: number, ...texts: string[]) => frame(name, [x, 0, 375, 812], texts.map(t => text(t, { absoluteBoundingBox: { x: x + 8, y: 8, width: 80, height: 20 } })));
  const named = answer(section('S', [screen('Login', 0, 'a', 'b'), screen('Login/Error', 400, 'a', 'b', 'c'), screen('', 800, 'a', 'b')]));
  assert.deepEqual(named.groups.map(g => g.screens.length), [3]);
  const single = answer(section('S', [screen('Splash', 0, 'x'), screen('', 400, 'x')]));
  assert.deepEqual(single.groups.map(g => [g.reason, g.guess, g.screens.length]), [['same structure', true, 2]]);
});

const button = (label: string | undefined, state = 'Default', component = 'Button') => instance(component, {
  absoluteBoundingBox: { x: 0, y: 300, width: 100, height: 40 }, componentProperties: { State: { type: 'VARIANT', value: state } },
  ...(label === undefined ? {} : { children: [text(label)] }),
});
const plain = (x: number, ...children: DesignNode[]) => frame('', [x, 0, 375, 812], children);

test('the same components with the same variant and other content are not one screen', () => {
  const two = (x: number, ...labels: string[]) => plain(x, ...labels.map(l => button(l)));
  assert.deepEqual(answer(section('S', [two(0, 'Street', 'City', 'Save'), two(400, 'Number', 'Expiry', 'Pay')])).groups, []);
  // Sign in and create account, with 2 of 5 equal.
  const form = (x: number, title: string, first: string, action: string) =>
    plain(x, button(title), button(first), button('Email'), button('Password'), button(action));
  const signIn = form(0, 'Sign in', 'Company', 'Enter'), create = form(400, 'Create account', 'Name', 'Register');
  assert.deepEqual(answer(section('S', [signIn, create])).groups, []);
  // Two dialogs over one page.
  const dialog = (x: number, body: string) => plain(x, instance('Page'), button(body, 'Default', 'Dialog'));
  assert.deepEqual(answer(section('S', [dialog(0, 'Upgrade?'), dialog(400, 'Cookies')])).groups, []);
});

test('a component without content and with the same variant is equal, and another variant is not', () => {
  const screen = (x: number, state: string) => plain(x, text('a'), text('b'), text('c'), button(undefined, state, 'Icon'));
  assert.deepEqual(answer(section('S', [screen(0, 'On'), screen(400, 'On')])).screens[1]!.equal, [4, 4]);
  assert.deepEqual(answer(section('S', [screen(0, 'On'), screen(400, 'Off')])).screens[1]!.equal, [3, 4]);
});

test('another variant or component inside a component makes it not equal', () => {
  const actions = (...inside: DesignNode[]) => instance('Actions', { children: inside });
  const line = (...inside: DesignNode[]) =>
    textOf(section('S', [plain(0, text('a'), text('b'), actions(button('Save'))), plain(400, text('a'), text('b'), actions(...inside))]));
  assert.match(line(button('Save')), /3 of 3 parts equal/);
  assert.match(line(button('Save', 'Disabled')), /2 of 3 parts equal, not equal: "Actions"/);
  assert.match(line(button('Save'), instance('Heart')), /2 of 3 parts equal, not equal: "Actions"/);
});

test('the line says what is not equal, with two names and the number of the others', () => {
  const rows = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(t => text(t));
  const base = plain(0, ...rows, button('Save'), text('old'));
  const changed = plain(400, ...rows, button('Save', 'Disabled'), text('one\ntwo'), text('three'), text('x'.repeat(60)));
  const output = textOf(section('S', [base, changed]));
  assert.match(output, /8 of 13 parts equal, not equal: "Button", extra: "one two", "three" \+1, missing: "old"/);
});

test('a frame of the size of a screen with a fill is one screen, and a split is said to be a guess', () => {
  const card = (x: number, y: number, width: number, height: number) =>
    frame('Card', [x, y, width, height], [text('c')], { fills: [{ type: 'SOLID' }] });
  const filledFrame = (width: number, height: number, ...children: DesignNode[]) =>
    node('FRAME', 'Planos', [0, 0, width, height], { fills: [{ type: 'SOLID' }], children });
  for (const root of [
    filledFrame(1280, 900, text('Plans'), card(100, 150, 400, 650), card(600, 150, 400, 650)),
    filledFrame(1366, 1024, card(0, 0, 400, 1024), card(420, 0, 900, 1024)),
    filledFrame(1280, 1240, card(0, 0, 1280, 600), card(0, 640, 1280, 600)),
  ]) {
    const { screens: found } = answer(root);
    assert.equal(found.length, 1);
    assert.match(found[0]!.warnings.join(), /holds 2 possible screens/);
  }
  const wide = filledFrame(2400, 900, card(0, 0, 375, 812), card(500, 0, 375, 812));
  assert.match(textOf(wide), new RegExp(`^${wide.id} "Planos" read as a section \\(guess\\)$`, 'm'));
});

test('two screens with one part in common besides the header group only when the rest is equal', () => {
  const screen = (x: number, ...texts: string[]) =>
    plain(x, instance('Header', { absoluteBoundingBox: { x, y: 0, width: 375, height: 60 } }), ...texts.map(t => text(t)));
  assert.deepEqual(answer(section('S', [screen(0, 'welcome', 'photo'), screen(400, 'welcome')])).groups, []);
});

test('300 screens with 40 instances of one component are compared in a few seconds', () => {
  const screen = (s: number) => plain(s * 400, ...Array.from({ length: 40 }, (_, i) =>
    instance('Row', { children: [0, 1, 2, 3].map(k => text(`${s} ${i} ${k}`)) })));
  const root = section('S', Array.from({ length: 300 }, (_, s) => screen(s)));
  const start = performance.now();
  answer(root);
  // Under 1 s on a laptop, without coverage. The bound leaves room for a slow runner.
  assert.ok(performance.now() - start < 8000, `${Math.round(performance.now() - start)} ms`);
});

test('a screen in no group is told apart from the screens of the groups too', () => {
  const screen = (x: number, ...texts: string[]) => plain(x, ...texts.map(t => text(t)));
  const result = answer(section('S', [screen(0, 'Keywords', 'x', 'y'), screen(400, 'Keywords', 'x', 'y'), screen(800, 'Keywords', 'Upgrade?')]));
  assert.equal(result.screens[2]!.text, 'Upgrade?');
});

test('with a group, the next command compares its screens, the base first', () => {
  const login = (id: string, x: number) => ({ ...frame('Login', [x, 0, 375, 812], [instance('Header'), instance('Input'), instance('Button')]), id });
  const output = textOf(section('Flow', ['3:1', '3:2', '3:3', '3:4', '3:5'].map((id, i) => login(id, i * 400))));
  assert.match(output, /\nnext: underpeel compare a\.fig 3:1 3:2 3:3 3:4; underpeel props a\.fig 3:1; underpeel measure a\.fig 3:1 --all$/);
});

test('a screen with a dialog over its page is not read again as a possible board', () => {
  const layer = (id: string, type: string, width: number, height: number, children?: DesignNode[]): DesignNode =>
    ({ id, name: id, type, absoluteBoundingBox: { x: 0, y: 0, width, height }, ...(children ? { children } : {}) });
  const pair = [layer('a', 'INSTANCE', 768, 480), layer('b', 'INSTANCE', 768, 480)];
  assert.equal(mayBeBoard([layer('over', 'FRAME', 768, 480, pair)]), undefined);
  assert.equal(mayBeBoard([layer('wide', 'FRAME', 1700, 600, pair)])?.id, 'wide');
  assert.equal(mayBeBoard([layer('tall', 'FRAME', 800, 1100, pair)])?.id, 'tall');
  assert.equal(mayBeBoard([layer('mixed', 'FRAME', 1700, 600, [...pair, layer('c', 'INSTANCE', 100, 40)])]), undefined);
});
