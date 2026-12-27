/** One known change at a time in real screens: the answer has that change and nothing else. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compareCommand } from '../../src/commands/compare.ts';
import { compare, type Change } from '../../src/compare.ts';
import { readNodes } from '../../src/engine.ts';
import { bytes, MAX_BYTES } from '../../src/limit.ts';
import type { DesignNode } from '../../src/node.ts';
import { respond } from '../../src/reply.ts';

const SDS = 'samples/simple-design-system.fig';

assert.ok(existsSync(SDS), 'run `npm run samples` first');

/** A landing page in Auto Layout, and a screen without Auto Layout and without a name. */
const LANDING = '175:6523';
const DIALOG = '315:30280';
const [landing, dialog] = await readNodes(SDS, [LANDING, DIALOG]) as [DesignNode, DesignNode];

/** Without names, Auto Layout and links to components. */
function mess(node: DesignNode): DesignNode {
  const { layoutMode: _, component: __, componentKey: ___, componentProperties: ____, children, ...rest } = node;
  return { ...rest, name: '', type: node.type === 'INSTANCE' ? 'FRAME' : node.type, ...(children ? { children: children.map(mess) } : {}) };
}

/** The nodes from the root to `id`. */
function chain(node: DesignNode, id: string): DesignNode[] | undefined {
  if (node.id === id) return [node];
  for (const child of node.children ?? []) {
    const found = chain(child, id);
    if (found) return [node, ...found];
  }
  return undefined;
}

/** The node whose id ends with `end`. */
function find(root: DesignNode, end: string): DesignNode {
  const all = (n: DesignNode): DesignNode[] => [n, ...(n.children ?? []).flatMap(all)];
  const found = all(root).find(n => n.id.endsWith(end));
  assert.ok(found, end);
  return found;
}

function move(node: DesignNode, dx: number, dy: number): void {
  if (node.absoluteBoundingBox) { node.absoluteBoundingBox.x += dx; node.absoluteBoundingBox.y += dy; }
  node.children?.forEach(child => move(child, dx, dy));
}

/**
 * Makes `id` taller by `dy`, and each holder below the screen that hugs its content, and moves down what comes after
 * each one.
 */
function grow(root: DesignNode, id: string, dy: number): void {
  const path = chain(root, id)!;
  for (let i = path.length - 1; i > 0 && (i === path.length - 1 || path[i]!.layoutSizingVertical === 'HUG'); i--) {
    const node = path[i]!;
    const bottom = node.absoluteBoundingBox!.y + node.absoluteBoundingBox!.height;
    // A row is as tall as its tallest child: a child that gets shorter does not change it.
    const beside = (n: DesignNode): boolean => n !== node && n.absoluteBoundingBox!.y < bottom
      && n.absoluteBoundingBox!.y + n.absoluteBoundingBox!.height >= bottom - 0.5;
    node.absoluteBoundingBox!.height += dy;
    if (dy < 0 && path[i - 1]!.children!.some(beside)) break;
    for (const next of path[i - 1]!.children!) {
      if (next !== node && next.absoluteBoundingBox!.y >= bottom - 0.5) move(next, 0, dy);
    }
  }
}

/** Removes a child of a column, and closes the place that it had. */
function remove(root: DesignNode, end: string): DesignNode {
  const node = find(root, end);
  const parent = chain(root, node.id)!.at(-2)!;
  const at = parent.children!.indexOf(node);
  const step = node.absoluteBoundingBox!.height + (parent.itemSpacing ?? 0);
  parent.children!.splice(at, 1);
  parent.children!.slice(at).forEach(next => move(next, 0, -step));
  grow(root, parent.id, -step);
  return node;
}

/** Puts a copy of a layer after it, in a column. */
function copyAfter(root: DesignNode, end: string, change: (copy: DesignNode) => void): DesignNode {
  const node = find(root, end);
  const parent = chain(root, node.id)!.at(-2)!;
  const at = parent.children!.indexOf(node);
  const step = node.absoluteBoundingBox!.height + (parent.itemSpacing ?? 0);
  const copy = structuredClone(node);
  const rename = (n: DesignNode): void => { n.id = `${n.id}+`; n.children?.forEach(rename); };
  rename(copy);
  move(copy, 0, step);
  change(copy);
  parent.children!.slice(at + 1).forEach(next => move(next, 0, step));
  parent.children!.splice(at + 1, 0, copy);
  grow(root, parent.id, step);
  return copy;
}

/** The kind, the end of the id and the details of each change. */
type Found = [Change['kind'], string, string[]];

interface Alteration {
  what: string;
  screen: DesignNode;
  change(root: DesignNode): void;
  expected: Found[];
  /** Without names, Auto Layout and components, when the answer differs. Null: the alteration needs a component. */
  messy?: Found[] | null;
}

const solid = (r: number, g: number, b: number) => [{ type: 'SOLID', color: { r, g, b, a: 1 } }];

const ALTERATIONS: Alteration[] = [
  {
    what: 'text', screen: dialog,
    change: root => { find(root, ':31517;280:12051').characters = 'Upgrade later?'; },
    expected: [['change', ':31517;280:12051', ['text "Would you like to upgrade?" → "Upgrade later?"']]],
  },
  {
    what: 'color', screen: dialog,
    change: root => { find(root, ':31517;280:12051').fills = solid(1, 0, 0); },
    expected: [['change', ':31517;280:12051', ['fill #1e1e1e (unnamed variable) → #ff0000']]],
  },
  {
    what: 'radius', screen: landing,
    change: root => { Object.assign(find(root, '18:9402;18:9047'), { cornerRadius: 24, rectangleCornerRadii: [24, 24, 24, 24] }); },
    expected: [['change', '18:9402;18:9047', ['radius 8 (unnamed variable) → 24 (unnamed variable)']]],
  },
  {
    what: 'space', screen: dialog,
    change: root => {
      const form = find(root, '31207;2143:13764');
      form.itemSpacing! += 8;
      form.children!.forEach((child, i) => move(child, 0, 8 * i));
      grow(root, form.id, 8 * (form.children!.length - 1));
    },
    expected: [['change', '31207;2143:13764', ['space "Input Field" → "Input Field" and 3 more: 24 → 32']]],
    messy: [['change', '31207;2143:13764', ['space frame with "Name" → frame with "Surname" and 3 more: 24 → 32']]],
  },
  {
    what: 'variant', screen: dialog,
    change: root => {
      const button = find(root, '5108;280:19106');
      const variant = Object.entries(button.componentProperties!).find(([name]) => name === 'Variant')![1];
      variant.value = 'Neutral';
      button.fills = solid(0.5, 0.5, 0.5);
      find(button, '19106;4185:3781').fills = solid(0, 0, 0);
    },
    expected: [['change', '5108;280:19106', ['Variant: Primary → Neutral', 'fill #2c2c2c (unnamed variable) → #808080', 'inside not compared: props']]],
    messy: null,
  },
  {
    what: 'a layer more', screen: dialog,
    change: root => { copyAfter(root, '6:7364;280:14320', copy => { copy.characters = 'Required'; }); },
    expected: [['enters', '6:7364;280:14320+', ['after text "Email"', 'space above 8', 'space below 8']]],
  },
  {
    what: 'a layer less', screen: dialog, change: root => { remove(root, ':31517;280:12090'); },
    expected: [['leaves', ':31517;280:12090', []]],
  },
  {
    what: 'another order', screen: dialog,
    change: root => {
      const form = find(root, '31207;2143:13764');
      const [first, second] = form.children!;
      const step = second!.absoluteBoundingBox!.y - first!.absoluteBoundingBox!.y;
      move(first!, 0, step);
      move(second!, 0, -step);
    },
    expected: [['change', '2106:7349', ['moved: now before "Input Field" with "Name"']]],
    messy: [['change', '2106:7349', ['moved: now before frame with "Name"', 'top 118 → 24']]],
  },
  {
    what: 'one of equal items less', screen: landing, change: root => { remove(root, '8659;2153:7982'); },
    expected: [['leaves', '8659;2153:7982', []]],
    // The item only wraps its text: without the component, the text takes its place.
    messy: [['leaves', '7982;2153:7955', []]],
  },
  {
    what: 'one of equal cards less', screen: landing, change: root => { find(root, ':6350;2143:14362').children!.pop(); },
    expected: [['leaves', '2143:14368', []]],
  },
];

const EMPTY = { styles: {}, components: {}, variables: {} };

function run(screen: DesignNode, change: Alteration['change']): Change[] {
  const copy = structuredClone(screen);
  change(copy);
  return compare({ document: screen }, [{ document: { ...copy, id: 'copy' } }], EMPTY).changes;
}

for (const { what, screen, change, expected, messy = expected } of ALTERATIONS) {
  for (const [kind, base, wanted] of [['', screen, expected], [', without names, Auto Layout and components', mess(screen), messy]] as const) {
    if (wanted === null) continue;
    test(`${screen.id}: ${what}${kind}`, () => {
      const answer = run(base, change);
      // Each id of the file is long: its end tells the layer.
      assert.deepEqual(answer.map((c, i): Found => [c.kind, c.id.endsWith(wanted[i]?.[1] ?? '') ? wanted[i]![1] : c.id, c.details]), wanted);
    });
  }
}

test('the same screen twice has no difference', () => {
  for (const screen of [landing, dialog, mess(landing), mess(dialog)]) assert.deepEqual(run(screen, () => {}), []);
});

test('the command reads the file once and its answer fits the limit', async t => {
  for (const args of [['321:9427', '321:9718'], ['227:18235', '321:9427']]) {
    const start = performance.now();
    const text = await respond(compareCommand, [SDS, ...args]);
    t.diagnostic(`${args.join(' ')}: ${bytes(text)} bytes, ${Math.round(performance.now() - start)} ms\n${text}`);
    assert.ok(bytes(text) < MAX_BYTES);
  }
});

/** The landing page and the component set of its header: variations of one part. */
const HEADERS = '2287:22651';

test('a component set of headers replaces the header of the page, with its spaces', async t => {
  const [page, set] = await readNodes(SDS, [LANDING, HEADERS]) as [DesignNode, DesignNode];
  const answer = compare({ document: page }, [{ document: set }], EMPTY);
  assert.equal(answer.screens.length, 3);
  for (const screen of answer.screens) {
    assert.deepEqual(screen.part && [screen.part.guess, screen.part.candidates.map(c => c.id)], [false, ['175:6347']]);
  }
  assert.equal(answer.screens[0]!.changes, 0);
  assert.ok(answer.changes.every(c => c.kind === 'change'), 'a variant summarizes its inside');
  const text = await respond(compareCommand, [SDS, LANDING, HEADERS]);
  t.diagnostic(`${bytes(text)} bytes\n${text}`);
  assert.ok(bytes(text) < MAX_BYTES);
});

test('a copy of the header without its component is found as a guess', () => {
  const header = mess(find(landing, '175:6347'));
  const [first] = compare({ document: mess(landing) }, [{ document: { ...header, id: 'copy' } }], EMPTY).screens;
  assert.deepEqual(first!.part && [first!.part.guess, first!.part.candidates.map(c => c.id), first!.changes], [true, ['175:6347'], 0]);
});

test('the response of two large pages that differ in all fits the limit', async () => {
  const text = await respond(compareCommand, [SDS, LANDING, '175:4449', '315:30280']);
  assert.ok(bytes(text) < MAX_BYTES);
});

test('the examples of the README are what the command says', async () => {
  const blocks = [...readFileSync('README.md', 'utf8').matchAll(/^```console\n\$ underpeel compare design\.fig (.+)\n([\s\S]*?)```$/gm)];
  assert.equal(blocks.length, 2);
  for (const [, args, shown] of blocks) {
    const output = await respond(compareCommand, [SDS, ...args!.split(' ')]);
    assert.ok(`${output}\n`.startsWith(shown!), output);
  }
});
