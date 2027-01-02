import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCompose } from '../src/compose.ts';

const HEAD = "Printing with useUnmergedTree = 'true'\nNode #1 at (l=0.0, t=40.0, r=400.0, b=800.0)px\n";
/** One node inside the first one, with its properties. */
const node = (at: string, about: string[] = [], tag = '', depth = 1): string => {
  const [left, top, right, bottom] = at.split(' '), space = ' '.repeat(3 * depth - 2);
  return `${space}|-Node #2 at (l=${left}.0, t=${top}.0, r=${right}.0, b=${bottom}.0)px${tag && `, Tag: '${tag}'`}\n${about.map(line => `${space}| ${line}\n`).join('')}`;
};
const read = (text: string, root?: string) => parseCompose(text, 'tree.txt', 320, root);

test('a tree is in dp, with its texts, images and groups', () => {
  assert.deepEqual(read(HEAD + node('32 72 132 112', ["Text = '[Two\n | lines]'", 'Actions = [OnClick]']) + node('32 120 80 168', ["ContentDescription = '[A star]'", "Role = 'Image'"])
    + node('32 200 232 260', ["Role = 'Button'"]) + node('50 210 90 250', ["Text = '[Go]'"], '', 2) + node('32 300 232 360', ["EditableText = 'Ana'"])), { root: [0, 20, 200, 380], native: true, open: ['bottom'], items: [
    { kind: 'text', box: [16, 36, 50, 20], text: 'Two lines', inset: true },
    { kind: 'image', box: [16, 60, 24, 24] },
    { kind: 'box', box: [16, 100, 100, 30] },
    { kind: 'text', box: [25, 105, 20, 20], text: 'Go', inset: true },
    { kind: 'text', box: [16, 150, 100, 30], text: 'Ana', loose: ['x', 'y'] },
  ] });
});

test('what paints nothing known gives no item', () => {
  const text = node('32 72 132 112', ["Text = '[a]'"], '', 2);
  const kinds = (more: string): string[] => read(HEAD + more).items.map(item => item.kind);
  assert.deepEqual(kinds(node('0 40 400 300', ["VerticalScrollAxisRange = 'ScrollAxisRange(value=0.0, maxValue=9.0, reverseScrolling=false)'"]) + text), ['text']);
  assert.deepEqual(kinds(node('32 72 132 112') + text), ['text']);
  assert.deepEqual(kinds(node('32 72 132 112') + node('32 72 32 112', ["Text = '[]'"]) + node('32 72 132 112', ["Text = '[]'"])), []);
});

test('--root gives the node of a tag, and only what is inside it', () => {
  const tree = HEAD + node('0 40 400 300', [], 'card') + node('32 72 132 112', ["Text = '[in]'"], '', 2) + node('0 320 400 360', ["Text = '[out]'"], 'other');
  const page = read(tree, 'card');
  assert.deepEqual([page.root, page.open, page.items.map(item => item.text)], [[0, 20, 200, 130], undefined, ['in']]);
  assert.deepEqual(read(tree, 'other').items, []);
  assert.throws(() => read(tree, 'none'), /has no node with the tag "none"/);
  assert.throws(() => read(tree + node('0 0 1 1', [], 'card'), 'card'), /has 2 nodes with the tag "card"/);
});

test('an end that is not the one of the content is unknown', () => {
  const tree = HEAD + node('0 0 400 300', [], 'page') + node('32 272 132 312', ["Text = '[long]'"], '', 2);
  assert.deepEqual(read(tree, 'page').open, ['top', 'bottom']);
});

test('a screen that is not at its start, another file and too many nodes are refused', () => {
  const moved = (value: string): string => HEAD + node('0 40 400 300', [`VerticalScrollAxisRange = 'ScrollAxisRange(value=${value}, maxValue=90.0, reverseScrolling=false)'`]);
  assert.throws(() => read(moved('12.5')), /is not at its start/);
  assert.equal(read(moved('0.0')).items.length, 0);
  assert.throws(() => read('<hierarchy/>'), /is not the tree of a Compose screen\.\nSave what/);
  assert.throws(() => read(HEAD + node('0 0 1 1').repeat(5000)), /more than 5000 nodes/);
});

const range = (axis: string, value: string, most = '90.0'): string => `${axis}ScrollAxisRange = 'ScrollAxisRange(value=${value}, maxValue=${most}, reverseScrolling=false)'`;

test('a list that can go on makes the end of the screen unknown, also when only a padding is left', () => {
  const tree = (most: string): string => HEAD + node('0 40 400 300', [range('Vertical', '0.0', most)], 'list') + node('32 72 132 112', ["Text = '[a]'"], '', 2);
  assert.deepEqual(read(tree('12.0'), 'list').open, ['bottom']);
  assert.equal(read(tree('0.0'), 'list').open, undefined);
});

test('a node ends where its place does, and not where its content does', () => {
  const inside = (bottom: number, depth: number, ...about: string[]): string => node(`0 80 400 ${bottom}`, about, 'list', depth) + node('32 112 132 152', ["Text = '[a]'"], '', depth + 1);
  const open = (bottom: number, ...about: string[]) => read(HEAD + inside(bottom, 1, ...about), 'list').open;
  const still = range('Vertical', '0.0', '0.0');
  assert.deepEqual(open(600, still, 'Actions = [ScrollBy, IndexForKey, ScrollToIndex]'), ['bottom']);
  // A column that scrolls can be as high as its content, if it does not go to the end of the screen.
  assert.equal(open(600, still, 'Actions = [ScrollBy]'), undefined);
  assert.equal(open(600, "ContentDescription = '[ScrollToIndex]'"), undefined);
  assert.deepEqual([open(800, still), open(800)], [['bottom'], ['bottom']]);
  // The window of a dialog is as high as what it has.
  assert.equal(read(HEAD + node('0 40 400 800', ['[IsDialog]']) + inside(800, 2), 'list').open, undefined);
});

test('a list moved to a side says nothing about the sides of its items, and only of them', () => {
  const tree = HEAD + node('0 40 400 300', [range('Horizontal', '60.0')]) + node('32 72 132 112', ["Text = '[a]'"], '', 2)
    + node('150 72 200 112', ["ContentDescription = '[b]'"], '', 2) + node('32 320 132 360', ["Text = '[c]'"]);
  assert.deepEqual(read(tree).items.map(item => item.loose), [['x'], ['x'], undefined]);
});

test('a tag can be around a margin, so its group is a box only when it reacts to touch', () => {
  const kinds = (...about: string[]): string[] => read(HEAD + node('32 72 232 172', about, 'card') + node('50 100 132 140', ["Text = '[a]'"], '', 2)).items.map(item => item.kind);
  assert.deepEqual(kinds(), ['text']);
  assert.deepEqual(kinds("MergeDescendants = 'true'"), ['box', 'text']);
});

test('a number with an exponent is read, and a place that is not a number is refused', () => {
  const at = (left: string): string => `${HEAD} |-Node #2 at (l=${left}, t=72.0, r=132.0, b=112.0)px\n | Text = '[a]'\n`;
  assert.deepEqual(read(at('3.2E1')).items[0]!.box, [16, 36, 50, 20]);
  assert.throws(() => read(at('NaN')), /is not the tree/);
});

test('the merged tree is refused', () => {
  assert.throws(() => read(HEAD.replace('true', 'false')), /has the texts of each button as one with it\.\nSave what/);
});
