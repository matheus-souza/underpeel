import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkPage } from '../src/check-page.ts';
import { isIos, parseIos } from '../src/ios.ts';
import type { DesignNode } from '../src/node.ts';
import type { Page, Rect } from '../src/page.ts';

/** One element, two spaces deeper than the one around it. */
const view = (depth: number, kind: string, [x, y, width, height]: Rect, about = ''): string =>
  `${'  '.repeat(depth + 1)}${kind}, 0x10${depth}, {{${x}.0, ${y}.0}, {${width}.0, ${height}.0}}${about && `, ${about}`}\n`;
const screen = (...lines: string[]): string => `Attributes: Application, 0x1, pid: 1, label: 'App'\nElement subtree:\n →Application, 0x1, pid: 1, label: 'App'\n`
  + `${view(1, 'Window (Main)', [0, 0, 200, 400])}${lines.join('')}Path to element:\n →Application, 0x1, {{0.0, 0.0}, {9.0, 9.0}}\n`;
const read = (text: string, root?: string, width = 200) => parseIos(text, 'tree.txt', width, root);
const kinds = (...lines: string[]): string[] => read(screen(...lines)).items.map(item => item.kind);

test('a tree has the texts, the images, the fields and the groups, in points', () => {
  assert.equal(isIos(screen()), true);
  assert.equal(isIos("Node #1 at (l=0.0, t=0.0, r=1.0, b=1.0)px"), false);
  assert.deepEqual(read(screen(view(2, 'Other', [0, 20, 200, 200]), view(3, 'StaticText', [16, 36, 50, 20], "identifier: 'x', label: 'It's\n two, lines', Selected"),
    view(3, 'Image', [16, 60, 24, 24], "label: 'star'"), view(3, 'TextField', [16, 90, 100, 20], 'value: Ana'), view(3, 'TextField', [16, 120, 100, 20], "placeholderValue: 'Name'"),
    view(3, 'SecureTextField', [16, 150, 100, 20]))), { root: [0, 0, 200, 400], native: true, open: ['top', 'bottom'], items: [
    { kind: 'box', box: [0, 20, 200, 200] },
    { kind: 'text', box: [16, 36, 50, 20], text: "It's two, lines", inset: true },
    { kind: 'image', box: [16, 60, 24, 24] },
    { kind: 'text', box: [16, 90, 100, 20], text: 'Ana', inset: true },
    { kind: 'text', box: [16, 120, 100, 20], text: 'Name', inset: true },
  ] });
});

test('a button with only a name can be a text or an icon', () => {
  assert.deepEqual(kinds(view(2, 'Button', [0, 0, 24, 24], "label: 'Close'")), ['box', 'image', 'text']);
  assert.deepEqual(kinds(view(2, 'Button', [0, 0, 90, 24], "label: 'Close'")), ['box', 'text']);
  assert.deepEqual(kinds(view(2, 'Button', [0, 0, 90, 44], "label: 'Close'"), view(3, 'StaticText', [20, 12, 50, 20], "label: 'Close'")), ['box', 'text']);
});

test('the keyboard, the bars of a list, a list and what has no place give no item', () => {
  assert.deepEqual(kinds(view(2, 'Keyboard', [0, 200, 200, 200]), view(3, 'Button', [0, 200, 20, 20], "label: 'q'")), []);
  assert.deepEqual(kinds(view(2, 'ScrollView', [0, 0, 200, 300]), view(3, 'StaticText', [9, 9, 50, 20], "label: 'a'"), view(3, 'Other', [170, 0, 30, 300], "label: 'Vertical scroll bar, 2 pages', value: 0%"), view(4, 'Other', [190, 9, 3, 90])), ['text']);
  assert.deepEqual(kinds('    StaticText, 0x1, {{inf, inf}, {0.0, 0.0}}, label: \'a\'\n', view(2, 'StaticText', [9, 9, 50, 20])), []);
});

test('a screen that is not at its start is refused, and a list moved to a side says nothing about the sides', () => {
  const list = (bar: string): string => screen(view(2, 'ScrollView', [0, 0, 200, 300]), view(3, 'StaticText', [9, 9, 50, 20], "label: 'a'"), bar);
  assert.throws(() => read(list(view(3, 'Other', [170, 0, 30, 300], "label: 'Vertical scroll bar, 2 pages', value: 40%"))), /is not at its start/);
  assert.deepEqual(read(list(view(3, 'Other', [0, 270, 200, 30], "label: 'Horizontal scroll bar, 2 pages', value: 40%"))).items[0]!.loose, ['x']);
  assert.equal(read(list(view(3, 'Other', [0, 270, 200, 30], "label: 'Horizontal scroll bar, 2 pages', value: 0%"))).items[0]!.loose, undefined);
});

test('--root gives an element, and the one around it when its box leaves the padding out', () => {
  const named = (box: Rect, around: Rect = [0, 20, 200, 200]): string => screen(view(2, 'Other', around), view(3, 'Other', box, "identifier: 'card'"), view(4, 'StaticText', [16, 36, 168, 20], "label: 'a'"));
  const place = (text: string, width = 200): unknown[] => { const { root, open } = read(text, 'card', width); return [root, open]; };
  assert.deepEqual(place(named([0, 20, 200, 200])), [[0, 20, 200, 200], undefined]);
  // Only the two sides come from the view around, because it can have other things above and below.
  assert.deepEqual(place(named([16, 36, 168, 20])), [[0, 36, 200, 20], ['top', 'bottom']]);
  assert.equal(read(named([16, 36, 168, 20]), 'card').items.length, 1);
  // The node can be as wide as its content, and no view can be as wide as the node.
  assert.deepEqual(place(named([16, 36, 168, 20]), 168), [[16, 36, 168, 20], undefined]);
  assert.deepEqual(place(named([16, 36, 168, 20]), 190), [[16, 36, 168, 20], ['top', 'right', 'bottom', 'left']]);
  // A view as large as the screen has the bar on top, and goes on to the end.
  assert.deepEqual(place(named([0, 0, 200, 400])), [[0, 0, 200, 400], ['top', 'bottom']]);
  assert.throws(() => read(screen(), 'none'), /has no element with the identifier "none"/);
});

test('another file and too many elements are refused', () => {
  assert.throws(() => read('Element subtree:\n'), /is not the tree of an iOS screen\.\nSave what/);
  assert.throws(() => read('hello'), /is not the tree/);
  assert.throws(() => read(screen(view(2, 'Other', [0, 0, 1, 1]).repeat(5000))), /more than 5000 elements/);
});

test('a button that is one element does not say where its text is in it', () => {
  const paint = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 } }];
  const node = (id: string, type: string, [x, y, width, height]: Rect, more: Partial<DesignNode> = {}): DesignNode => ({ id, name: id, type, absoluteBoundingBox: { x, y, width, height }, ...more });
  const root = node('root', 'FRAME', [0, 0, 200, 400], { layoutMode: 'VERTICAL', paddingLeft: 16, paddingTop: 40, children: [node('button', 'FRAME', [16, 40, 90, 44], { fills: paint, layoutMode: 'HORIZONTAL',
    children: [node('name', 'TEXT', [32, 52, 58, 20], { characters: 'Close', fills: paint, style: { lineHeightPx: 20 } })] })] });
  const { checked, differences } = checkPage(root, read(screen(view(2, 'Button', [16, 40, 90, 44], "label: 'Close'"))));
  assert.deepEqual([checked, differences], [1, []]);
});

test('a list without a bar, or with one in another language, still says that it moved', () => {
  const list = (x: number, y: number, bar = ''): string => screen(view(2, 'ScrollView', [0, 20, 200, 300]), view(3, 'StaticText', [x, y, 50, 20], "label: 'a'"), bar);
  assert.throws(() => read(list(9, 4)), /is not at its start/);
  assert.deepEqual(read(list(-20, 30)).items[0]!.loose, ['x']);
  assert.equal(read(list(0, 20)).items[0]!.loose, undefined);
  const bar = (value: string): string => view(3, 'Other', [170, 20, 30, 300], `label: 'Dikey', value: ${value}`);
  assert.throws(() => read(list(9, 30, bar('%40'))), /is not at its start/);
  assert.equal(read(list(9, 30, bar('%0'))).items.length, 1);
  // Only a list has a bar.
  assert.deepEqual(kinds(view(2, 'Other', [0, 20, 20, 60], "label: 'Battery', value: 40%"), view(3, 'Image', [5, 25, 9, 9])), ['box', 'image']);
});

test('the empty view behind a SwiftUI list starts before it, and the list did not move', () => {
  const list = (y: number, inside: string): string => screen(view(2, 'CollectionView', [0, 0, 200, 300], "identifier: 'list'"), view(3, 'Other', [-16, -900, 232, 2000]), view(3, 'Cell', [16, y, 168, 60]), inside);
  const text = (y: number): string => view(4, 'StaticText', [32, y, 50, 20], "label: 'a'");
  assert.deepEqual(read(list(62, text(72)), 'list').items.map(item => [item.text, item.loose]), [[undefined, undefined], ['a', undefined]]);
  assert.throws(() => read(list(-10, text(0)), 'list'), /is not at its start/);
  // An empty view that ends inside the list is a part of what moved.
  const moved = (empty: Rect): Page => read(screen(view(2, 'ScrollView', [0, 0, 200, 300], "identifier: 'list'"), view(3, 'Other', empty), view(3, 'StaticText', [32, 72, 50, 20], "label: 'a'")), 'list');
  assert.throws(() => moved([0, -80, 200, 120]), /is not at its start/);
  assert.deepEqual(moved([-60, 0, 100, 60]).items[0]!.loose, ['x']);
});

test('the end of a list, or of a view with more content than its place, is unknown', () => {
  const table = (kind: string, y: number): unknown => read(screen(view(2, kind, [0, 20, 200, 200], "identifier: 'list'"), view(3, 'StaticText', [9, y, 50, 20], "label: 'a'")), 'list').open;
  assert.deepEqual([table('Table', 40), table('Other', 40), table('Other', 210)], [['bottom'], undefined, ['bottom']]);
});

test('a state after a name or a value is not a part of it, and the main window is the screen', () => {
  const text = screen(view(2, 'TextField', [9, 40, 50, 20], "identifier: 'field', value: Ana, Keyboard Focused"), view(2, 'StaticText', [9, 70, 50, 20], "label: 'a', Keyboard Focused"));
  assert.deepEqual(read(text).items.map(item => item.text), ['Ana', 'a']);
  assert.equal(read(text, 'field', 50).root[1], 40);
  assert.deepEqual(read(text.replace('    Window (Main)', `${view(1, 'Window', [0, 0, 9, 9])}    Window (Main)`)).root, [0, 0, 200, 400]);
});

test('a page of a list that moved to a side does not take the sides of the list', () => {
  const page = (x: number): unknown => read(screen(view(2, 'ScrollView', [0, 20, 200, 200]), view(3, 'Other', [x, 36, 168, 20], "identifier: 'page'"), view(4, 'StaticText', [x, 36, 168, 20], "label: 'a'")), 'page').open;
  assert.deepEqual(page(16), ['top', 'bottom']);
  assert.deepEqual(page(-84), ['top', 'right', 'bottom', 'left']);
});
