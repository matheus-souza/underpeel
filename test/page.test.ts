import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkPage } from '../src/check-page.ts';
import type { DesignNode } from '../src/node.ts';
import { pageScript } from '../src/page-script.ts';
import { MAX_TEXT, parsePage, type Item, type Page, type Rect } from '../src/page.ts';
import { leavesOf } from '../src/pair-page.ts';

const WHITE = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 } }];
const node = (id: string, type: string, [x, y, width, height]: Rect, more: Partial<DesignNode> = {}): DesignNode =>
  ({ id, name: id, type, absoluteBoundingBox: { x, y, width, height }, ...more });
const label = (id: string, characters: string, box: Rect, align = 'LEFT'): DesignNode =>
  node(id, 'TEXT', box, { characters, fills: WHITE, style: { lineHeightPx: box[3], textAlignHorizontal: align } });
const text = (value: string, box: Rect): Item => ({ kind: 'text', box, text: value });
const page = (root: Rect, items: Item[]): Page => ({ root, items });
const lines = (root: DesignNode, screen: Page, ignore?: string[]) => {
  const { differences, checked, total } = checkPage(root, screen, ignore);
  return { checked, total, lines: differences.map(({ spacing: s, design, screen: value }) =>
    `${s.kind === 'pair' ? `${s.from.id} > ${s.to.id}` : `${s.side} > ${s.to.id}`}: ${design} ${value}`) };
};

/** A card of 200 x 100 at 1000,500: a title, a text 8 below it, and a button with its label. */
const card = (): DesignNode => node('card', 'FRAME', [1000, 500, 200, 124], {
  fills: WHITE, layoutMode: 'VERTICAL', itemSpacing: 8, paddingTop: 16, paddingLeft: 16, paddingBottom: 16, paddingRight: 16,
  children: [label('title', 'Title', [1016, 516, 40, 20]), label('body', 'Body', [1016, 544, 168, 20]),
    node('button', 'FRAME', [1016, 572, 168, 36], { fills: WHITE, layoutMode: 'HORIZONTAL', paddingTop: 8, paddingBottom: 8, paddingLeft: 12, paddingRight: 12,
      children: [label('go', 'Go', [1028, 580, 20, 20])] })],
});
const built = (gap = 8, words = ['Title', 'Body', 'Go']): Page => page([0, 0, 200, 116 + gap], [
  { kind: 'box', box: [0, 0, 200, 116 + gap] }, text(words[0]!, [16, 16, 40, 20]), text(words[1]!, [16, 36 + gap, 33, 20]),
  { kind: 'box', box: [16, 64 + gap, 168, 36] }, text(words[2]!, [28, 72 + gap, 20, 20]),
]);

test('a page as the design has no difference, and a gap that changed has one line', () => {
  assert.deepEqual(lines(card(), built()).lines, []);
  assert.deepEqual(lines(card(), built(12)).lines, ['title > body: 8 12']);
  // 1 px is inside the tolerance.
  assert.deepEqual(lines(card(), built(9)).lines, []);
});

test('other texts still find their layer, by the place and the box around them', () => {
  assert.deepEqual(lines(card(), built(12, ['Ana', 'A longer text', 'Save'])).lines, ['title > body: 8 12']);
});

test('a long text is found by its start, which is all that the tree of a screen keeps', () => {
  const long = 'We use cookies for your experience. '.repeat(9);
  const note = (gap: number, said: string): string[] => {
    const root = node('note', 'FRAME', [0, 0, 200, 292], { layoutMode: 'VERTICAL', itemSpacing: 12, children: [label('title', 'Title', [0, 0, 40, 20]),
      node('body', 'TEXT', [0, 32, 200, 220], { characters: long, fills: WHITE, style: { lineHeightPx: 22 } }), label('end', 'End', [0, 264, 30, 20])] });
    const screen = page([0, 0, 200, 292], [text('Title', [0, 0, 40, 20]), text(said, [0, 20 + gap, 200, 220]), text('End', [0, 252 + gap, 30, 20])]);
    return [...lines(root, screen).lines, ...checkPage(root, screen).missing.map(({ id }) => `no ${id}`)];
  };
  const cut = long.slice(0, MAX_TEXT);
  assert.deepEqual([note(12, cut), note(20, cut)], [[], ['title > body: 12 20']]);
  // A short text is never a cut one.
  assert.deepEqual(note(12, 'We use cookies').slice(-1), ['no body']);
});

test('a text narrower than its box says nothing on the side that it is not aligned to', () => {
  const { checked, total } = lines(card(), built());
  // The right side of the body, which fills the card in the design.
  assert.ok(checked < total);
  const centered = node('row', 'FRAME', [0, 0, 100, 20], { layoutMode: 'HORIZONTAL', children: [label('a', 'Name', [10, 0, 80, 20], 'CENTER')] });
  const { spacings } = { spacings: lines(centered, page([0, 0, 100, 20], [text('Another', [30, 0, 40, 20])])) };
  assert.equal(spacings.lines.length, 0);
});

test('with something else between two layers, their space is unknown', () => {
  const screen = built(40);
  screen.items.splice(2, 0, text('New line', [16, 40, 60, 20]));
  assert.ok(!lines(card(), screen).lines.some(line => line.startsWith('title > body')));
  // The same for an edge: a new text above the title.
  const moved = built();
  const below: Item[] = moved.items.slice(1).map(item => ({ ...item, box: [item.box[0], item.box[1] + 30, item.box[2], item.box[3]] }));
  const top = page([0, 0, 200, 154], [{ kind: 'box', box: [0, 0, 200, 154] }, text('Something with no place in the design at all', [16, 12, 180, 20]), ...below]);
  assert.ok(!lines(card(), top).lines.some(line => line.startsWith('top >')));
});

test('layers in a row under a title share its space, and each one is seen alone', () => {
  const row = node('row', 'FRAME', [0, 0, 100, 60], { layoutMode: 'VERTICAL', itemSpacing: 10, children: [label('title', 'Title', [0, 0, 100, 20]),
    node('items', 'FRAME', [0, 30, 100, 20], { layoutMode: 'HORIZONTAL', itemSpacing: 20, children: [label('a', 'One', [0, 30, 30, 20]), label('b', 'Two', [50, 30, 30, 20])] })] });
  const screen = page([0, 0, 100, 60], [text('Title', [0, 0, 40, 20]), text('One', [0, 34, 30, 20]), text('Two', [50, 34, 30, 20])]);
  assert.deepEqual(lines(row, screen).lines, ['title > items: 10 14']);
});

test('pieces of one text side by side are one text', () => {
  const price = node('box', 'FRAME', [0, 0, 100, 50], { layoutMode: 'VERTICAL', itemSpacing: 10, children: [label('price', '$ 50', [0, 0, 40, 20]), label('per', 'a month', [0, 30, 50, 20])] });
  const screen = page([0, 0, 100, 50], [text('$', [0, 2, 10, 16]), text('50', [12, 0, 28, 20]), text('a month', [0, 26, 50, 20])]);
  assert.deepEqual(lines(price, screen).lines, ['price > per: 10 6']);
});

test('an icon is measured by what it draws, and a photo by its element', () => {
  const icon = node('icon', 'FRAME', [0, 0, 24, 24], { children: [node('shape', 'VECTOR', [4, 4, 16, 16], { fills: WHITE })] });
  const row = node('row', 'FRAME', [0, 0, 100, 24], { layoutMode: 'HORIZONTAL', itemSpacing: 8, children: [icon, label('name', 'Name', [32, 2, 40, 20])] });
  const screen = (more: Partial<Item>) => page([0, 0, 100, 24], [{ kind: 'image', box: [0, 0, 24, 24], ...more }, text('Name', [36, 2, 40, 20])]);
  assert.deepEqual(lines(row, screen({ ink: [4, 4, 16, 16] })).lines, ['icon > name: 12 16']);
  assert.deepEqual(lines(row, screen({})).lines, ['icon > name: 12 16']);
  // What it draws goes to 24, so 12 px stay free. The end of the row still differs.
  assert.deepEqual(lines(row, screen({ ink: [4, 4, 20, 16] })).lines, ['right > name: 28 24']);
});

test('a painted layer with nothing inside is a shape, and hidden layers are out', () => {
  const root = node('root', 'FRAME', [0, 0, 100, 100], { children: [node('photo', 'FRAME', [0, 0, 100, 50], { fills: WHITE }),
    node('off', 'TEXT', [0, 60, 10, 10], { visible: false }), node('group', 'FRAME', [0, 60, 100, 20], { fills: WHITE, children: [label('t', 'T', [0, 60, 10, 20])] })] });
  assert.deepEqual(leavesOf(root).map(leaf => `${leaf.kind} ${leaf.node.id}`), ['image photo', 'box group', 'text t']);
});

test('a page with other content is not compared, and the layers that are not there are named', () => {
  const other = checkPage(card(), page([0, 0, 200, 100], [text('Title', [16, 16, 40, 20])]));
  assert.deepEqual([other.checked, other.differences.length, other.layers], [0, 0, 4]);
  assert.deepEqual(other.missing.map(layer => layer.id), ['body', 'button', 'go']);
  const screen = built();
  assert.equal(checkPage(card(), screen).widths, undefined);
  assert.deepEqual(checkPage(card(), { ...screen, root: [0, 0, 220, 124] }).widths, { design: 200, page: 220 });
});

test('an ignored layer takes its spaces out, and does not count as missing', () => {
  const screen = built(12);
  assert.deepEqual(lines(card(), screen, ['body']).lines, []);
  assert.ok(lines(card(), screen, ['body']).total < lines(card(), screen).total);
  assert.equal(checkPage(card(), screen, ['button']).layers, 2);
});

test('lists that are too long to align are an error that says what to do', () => {
  const many = node('root', 'FRAME', [0, 0, 100, 100], { children: Array.from({ length: 3000 }, (_, i) => label(`t${i}`, 'T', [0, i, 10, 10])) });
  assert.throws(() => checkPage(many, page([0, 0, 100, 100], Array.from({ length: 3000 }, (_, i) => text('T', [0, i, 10, 10])))), /too many to compare\.\nGive a smaller node/);
});

test('the file of the page is checked before it is used', () => {
  const good = { underpeel: 'page', root: [0, 0, 10, 10], items: [text('a', [0, 0, 5, 5]), { kind: 'image', box: [0, 0, 1, 1], ink: [0, 0, 1, 1] }] };
  assert.equal(parsePage(JSON.stringify(good), 'p.json').items.length, 2);
  // A tool can print the returned text as a JSON string.
  assert.deepEqual(parsePage(JSON.stringify(JSON.stringify(good)), 'p.json').root, [0, 0, 10, 10]);
  const fails = (data: unknown, what: RegExp) => assert.throws(() => parsePage(typeof data === 'string' ? data : JSON.stringify(data), 'p.json'), what);
  fails('<html>', /p\.json is not JSON\.\nRun the script/);
  for (const data of ['null', [], {}, { ...good, root: [0, 0, 10] }, { ...good, root: [0, 0, -1, 10] }, { ...good, items: {} }]) fails(data, /is not the tree of a page/);
  for (const item of [null, { kind: 'text', box: [0, 0, 1, 1] }, { kind: 'other', box: [0, 0, 1, 1] }, { kind: 'box', box: ['0', 0, 1, 1] },
    { kind: 'box', box: [0, 0, 1, 1], text: 'a' }, { kind: 'image', box: [0, 0, 1, 1], ink: [0] }]) fails({ ...good, items: [item] }, /element 1 is not valid/);
  fails({ ...good, root: [0, 0, 1e300, 10] }, /is not the tree of a page/);
  fails({ ...good, items: Array.from({ length: 5001 }, () => good.items[0]) }, /5001 elements, and the limit is 5000\.\nGive the script the CSS selector/);
});

test('the script is one expression, with the selector as text', () => {
  assert.doesNotThrow(() => new Function(`return () => ${pageScript()}`));
  assert.ok(pageScript().endsWith('()'));
  assert.ok(pageScript(`#a "b"`).endsWith(String.raw`("#a \"b\"")`));
});

test('a space that takes what is left says nothing next to a text of another size', () => {
  const button = (align: string) => node('button', 'FRAME', [0, 0, 200, 36], { fills: WHITE, layoutMode: 'HORIZONTAL', primaryAxisAlignItems: align, children: [label('go', 'Go', [90, 8, 20, 20])] });
  const screen = page([0, 0, 200, 36], [text('Save changes', [55, 8, 90, 20])]);
  assert.deepEqual(lines(button('CENTER'), screen).lines, []);
});

test('a card does not count the height that a text of its neighbor gives to the row', () => {
  const one = (id: string, x: number) => node(id, 'FRAME', [x, 0, 90, 52], { fills: WHITE, layoutMode: 'VERTICAL', paddingTop: 16, paddingBottom: 16, paddingLeft: 8, layoutSizingVertical: 'FILL', children: [label(`${id}t`, id, [x + 8, 16, 60, 20])] });
  const row = node('row', 'FRAME', [0, 0, 200, 52], { layoutMode: 'HORIZONTAL', itemSpacing: 20, children: [one('a', 0), one('b', 110)] });
  const screen = page([0, 0, 200, 72], [{ kind: 'box', box: [0, 0, 90, 72] }, text('Two long lines', [8, 16, 60, 40]), { kind: 'box', box: [110, 0, 90, 72] }, text('b', [118, 16, 60, 20])]);
  assert.deepEqual(lines(row, screen).lines, []);
  // The same with the row inside another one, such as the content next to a side menu.
  const content = node('content', 'FRAME', [0, 0, 200, 52], { layoutMode: 'VERTICAL', children: [row] });
  assert.deepEqual(lines(node('page', 'FRAME', [0, 0, 200, 52], { layoutMode: 'HORIZONTAL', children: [content] }), screen).lines, []);
  // The top of the card still counts.
  screen.items[3]!.box[1] = 22;
  assert.deepEqual(lines(row, screen).lines, ['top > bt: 16 22']);
});

test('the node is the page, and never a box inside it', () => {
  const root = node('root', 'FRAME', [0, 0, 1200, 148], { fills: WHITE, layoutMode: 'VERTICAL', paddingLeft: 200, paddingTop: 64, paddingRight: 200, paddingBottom: 64, children: [label('h', 'Hello', [200, 64, 800, 20])] });
  assert.deepEqual(lines(root, page([0, 0, 1200, 148], [{ kind: 'box', box: [184, 40, 832, 68] }, text('Hello', [200, 64, 50, 20])])).lines, []);
});

test('with an item more or less among other texts, nothing tells which one is which', () => {
  const cards = (count: number) => Array.from({ length: count }, (_, i) => i);
  const list = node('root', 'FRAME', [0, 0, 200, 196], { layoutMode: 'VERTICAL', itemSpacing: 8, children: cards(3).map(i => node(`card${i}`, 'FRAME', [0, i * 68, 200, 60], {
    fills: WHITE, layoutMode: 'VERTICAL', paddingTop: 8, paddingLeft: 8, itemSpacing: 4, children: [label(`t${i}`, 'Title', [8, 8 + i * 68, 40, 20]), label(`b${i}`, 'Body', [8, 32 + i * 68, 40, 20])] })) });
  const items = (words: (i: number) => [string, string]) => cards(3).flatMap((i): Item[] => [{ kind: 'box', box: [0, i * 68, 200, 60] },
    text(words(i)[0], [8, 8 + i * 68, 40, 20]), text(words(i)[1], [8, 32 + i * 68, 40, 20])]);
  const other = items(i => [`A${i}`, `Z${i}`]);
  const whole = lines(list, page([0, 0, 200, 196], other));
  assert.deepEqual([whole.lines, whole.checked > 0], [[], true]);
  assert.deepEqual(lines(list, page([0, 0, 200, 196], other.toSpliced(5, 1))).lines, []);
  // An equal text is found with an item less too.
  const same = lines(list, page([0, 0, 200, 196], items(() => ['Title', 'Body']).toSpliced(5, 1)));
  assert.deepEqual([same.lines, same.checked > 0], [[], true]);
});

test('an empty box between two texts makes their space unknown', () => {
  const column = node('root', 'FRAME', [0, 0, 200, 48], { layoutMode: 'VERTICAL', itemSpacing: 8, children: [label('a', 'Name', [0, 0, 60, 20]), label('b', 'Help', [0, 28, 60, 20])] });
  const screen = page([0, 0, 200, 96], [text('Name', [0, 0, 60, 20]), { kind: 'box', box: [0, 28, 200, 40] }, text('Help', [0, 76, 60, 20])]);
  assert.ok(!lines(column, screen).lines.some(line => line.startsWith('a >')));
});
