import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseScreen } from '../src/android.ts';
import { checkPage } from '../src/check-page.ts';
import type { DesignNode } from '../src/node.ts';
import type { Rect } from '../src/page.ts';

const WHITE = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 } }];
const COMPOSE = 'android.view.View';
const view = (name: string, [left, top, right, bottom]: Rect, about: Record<string, string> = {}, ...inside: string[]): string =>
  `<node class="${name}" bounds="[${left},${top}][${right},${bottom}]"${Object.entries(about).map(([key, value]) => ` ${key}="${value}"`).join('')}>${inside.join('')}</node>`;
/** A screen of 400 x 800 px at 320 dpi, with a bar of 40 px on top. */
const screen = (...inside: string[]): string => `<?xml version="1.0"?><hierarchy rotation="0">${view('android.widget.FrameLayout', [0, 0, 400, 800], {},
  view('android.widget.FrameLayout', [0, 40, 400, 800], { 'resource-id': 'android:id/content' }, ...inside))}</hierarchy>`;
const read = (xml: string, root?: string) => parseScreen(xml, 'screen.xml', 320, root);
const label = (text: string, box: Rect, more = {}): string => view('android.widget.TextView', box, { text, ...more });

test('a screen is in dp, from the content of the app', () => {
  const page = read(screen(label('Tom &amp; &quot;J&#233;&#x21;&quot; &no;', [32, 72, 132, 112]), '<node class="android.widget.ImageView" bounds="[32,152][80,200]" />', view('android.view.View', [0, 210, 400, 212])));
  assert.deepEqual(page, { root: [0, 20, 200, 380], native: true, open: ['bottom'], items: [
    { kind: 'text', box: [16, 36, 50, 20], text: 'Tom & "J\u00e9!" &no;', inset: true },
    { kind: 'image', box: [16, 76, 24, 24] },
  ] });
});

test('--root gives one element, by its whole id or its name', () => {
  const xml = screen(view('android.widget.LinearLayout', [0, 40, 400, 440], { 'resource-id': 'app:id/card' }, label('A', [32, 72, 132, 112])), view('android.view.View', [0, 440, 400, 480], { 'resource-id': 'tag' }));
  assert.deepEqual(read(xml, 'card').root, [0, 20, 200, 200]);
  assert.equal(read(xml, 'card').open, undefined);
  assert.deepEqual(read(xml, 'app:id/card').root, [0, 20, 200, 200]);
  assert.deepEqual(read(xml, 'tag').root, [0, 220, 200, 20]);
  assert.throws(() => read(xml, 'none'), /has no view with the resource-id "none"/);
  assert.throws(() => read(screen(view('a', [0, 0, 1, 1], { 'resource-id': 'x' }), view('a', [0, 0, 1, 1], { 'resource-id': 'x' })), 'x'), /has 2 views/);
});

test('without the content of an app, the first view is the screen', () => {
  assert.deepEqual(read(`<hierarchy>${view('a', [0, 0, 400, 800])}</hierarchy>`).root, [0, 0, 200, 400]);
});

test('in Compose, what reacts to touch does not say where it is on a side of 48 dp or less', () => {
  const { items: [, ...items] } = read(screen(view(COMPOSE, [0, 40, 400, 800], {},
    label('Plain', [32, 72, 132, 112]), label('Link', [32, 120, 232, 216], { clickable: 'true' }), label('Ok', [32, 220, 128, 316], { clickable: 'true' }))));
  assert.deepEqual(items.map(({ loose, inset }) => [loose, inset]), [[undefined, true], [['y'], true], [['x', 'y'], true]]);
});

test('the text of a button or of a field is somewhere inside it', () => {
  const button = view('android.widget.Button', [32, 72, 232, 152], { text: 'Go' });
  assert.deepEqual(read(screen(button)).items, [{ kind: 'box', box: [16, 36, 100, 40], inset: true }, { kind: 'text', box: [16, 36, 100, 40], text: 'Go', loose: ['x', 'y'] }]);
  assert.deepEqual(read(screen(view(COMPOSE, [0, 40, 400, 800], {}, button, label('a', [32, 200, 232, 240])))).items.slice(1).map(item => item.kind), ['text', 'text']);
});

test('what touches an end of a list or the end of the screen can be cut there', () => {
  const list = view('android.widget.ScrollView', [0, 100, 400, 600], { scrollable: 'true' }, label('a', [32, 100, 132, 120]), label('b', [32, 200, 132, 240]), label('c', [32, 580, 132, 600]));
  assert.deepEqual(read(screen(list, label('d', [32, 780, 132, 800]))).items.map(item => item.loose), [['y'], undefined, ['y'], ['y']]);
});

test('a group as large as what is inside gives no box', () => {
  const inside = label('a', [32, 72, 132, 112]);
  assert.equal(read(screen(view('android.view.ViewGroup', [32, 72, 132, 112], {}, inside))).items.length, 1);
  assert.deepEqual(read(screen(view('android.view.ViewGroup', [0, 40, 200, 140], {}, inside))).items.map(item => item.kind), ['box', 'text']);
});

test('another file, and a screen with too many views, are refused', () => {
  assert.throws(() => read('<html></html>'), /is not the tree of an Android screen\.\nSave the tree/);
  assert.throws(() => read('ERROR: could not get idle state.'), /is not the tree/);
  assert.throws(() => read(screen('<node/>'.repeat(5000))), /more than 5000 views/);
  assert.deepEqual(read(screen('<node bounds="[0,0][x,1]" text="a" class="TextView"/>')).items, []);
});

const node = (id: string, type: string, [x, y, width, height]: Rect, more: Partial<DesignNode> = {}): DesignNode =>
  ({ id, name: id, type, absoluteBoundingBox: { x, y, width, height }, ...more });
const words = (id: string, box: Rect): DesignNode => node(id, 'TEXT', box, { characters: id, fills: WHITE, style: { lineHeightPx: box[3] } });
/** A title, an icon 8 below it and a text 8 below the icon, with 16 around. */
const design = (): DesignNode => node('card', 'FRAME', [0, 0, 200, 112], { fills: WHITE, layoutMode: 'VERTICAL', itemSpacing: 8, paddingTop: 16, paddingLeft: 16, paddingBottom: 16, paddingRight: 16,
  children: [words('title', [16, 16, 50, 20]), node('icon', 'RECTANGLE', [16, 44, 24, 24], { fills: WHITE }), words('text', [16, 76, 50, 20])] });
const lines = (...inside: string[]) => checkPage(design(), read(screen(view('android.widget.LinearLayout', [0, 40, 400, 264], { 'resource-id': 'card' }, ...inside)), 'card'))
  .differences.map(({ spacing: s, screen: value, inset }) => `${s.kind === 'pair' ? s.from.id : s.side} > ${s.to.id}: ${value}${inset ? ' or padding' : ''}`);

test('a smaller space next to a text can be a padding of the view, and a larger one cannot', () => {
  const icon = (top: number, size = 48): string => view('android.widget.ImageView', [32, top, 32 + size, top + size]);
  const title = label('title', [32, 72, 132, 112]), text = label('text', [32, 192, 132, 232]);
  assert.deepEqual(lines(title, icon(128), text), []);
  assert.deepEqual(lines(title, icon(120), text), ['title > icon: 4 or padding', 'icon > text: 12']);
  // A larger image can have a padding, so it does not say where its drawing is.
  assert.deepEqual(lines(title, icon(116, 72), text), []);
});

test('the app can draw under the bar on top, so the first space is unknown', () => {
  const edge = `<hierarchy>${view('a', [0, 0, 400, 800], {}, view('a', [0, 0, 400, 800], { 'resource-id': 'android:id/content' }, view('a', [0, 0, 400, 500], { 'resource-id': 'all' })))}</hierarchy>`;
  assert.deepEqual(read(edge).open, ['top', 'bottom']);
  assert.deepEqual(read(edge, 'all').open, ['top']);
});

test('a card of a list that goes sideways can be cut, and a row as wide as the list is not', () => {
  const list = view('a', [32, 100, 380, 300], { scrollable: 'true' }, ...([[32, 120, 132, 140], [200, 120, 300, 140], [320, 120, 380, 140], [32, 160, 380, 180]] as Rect[]).map(box => label('a', box)));
  assert.deepEqual(read(screen(list, label('b', [340, 400, 400, 420]))).items.map(item => item.loose), [['x'], undefined, ['x'], undefined, ['x']]);
});

test('the selected tab of Compose has the size of its touch target too', () => {
  assert.deepEqual(read(screen(view(COMPOSE, [0, 40, 400, 800], {}, label('Tab', [32, 72, 232, 168], { selected: 'true' })))).items[1]!.loose, ['y']);
});

test('views too deep are refused', () => {
  assert.throws(() => read(screen(`${'<node>'.repeat(600)}${'</node>'.repeat(600)}`)), /more than 500 views one inside the other/);
});

test('a group that is not the painted layer gives no value', () => {
  const card = node('card', 'FRAME', [16, 16, 168, 80], { fills: WHITE, layoutMode: 'VERTICAL', itemSpacing: 8, children: [words('one', [32, 32, 50, 20]), words('two', [32, 60, 50, 20])] });
  const root = node('root', 'FRAME', [0, 0, 200, 380], { layoutMode: 'VERTICAL', children: [card] });
  const texts = [label('one', [64, 104, 164, 144]), label('two', [64, 160, 164, 200])];
  const found = (box: Rect, about = {}) => checkPage(root, read(screen(view('a', box, about, ...texts)))).differences.map(({ screen: value }) => value);
  // The card itself, with another space below its texts.
  assert.deepEqual(found([32, 72, 368, 232]), []);
  assert.deepEqual(found([32, 72, 368, 248]), [24]);
  // A group around it, a taller one that starts with it, and the list.
  assert.deepEqual(found([32, 72, 368, 400]), []);
  assert.deepEqual(found([0, 40, 400, 790]), []);
  assert.deepEqual(found([32, 72, 368, 248], { scrollable: 'true' }), []);
});

test('a screen with too much to compare says to give a view', () => {
  const many = node('root', 'FRAME', [0, 0, 200, 380], { children: Array.from({ length: 2100 }, (_, i) => words(`${i}`, [0, 0, 10, 10])) });
  assert.throws(() => checkPage(many, read(screen(...Array.from({ length: 2100 }, () => label('a', [32, 72, 132, 112]))))), /and its view with --root\.$/);
});
