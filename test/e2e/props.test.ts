import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { promisify } from 'node:util';
import { propsCommand } from '../../src/commands/props.ts';
import type { Color, DesignNode } from '../../src/node.ts';
import type { NodeProps, Props, Slot } from '../../src/props.ts';
import { respond } from '../../src/reply.ts';

const SDS = 'samples/simple-design-system.fig';
/** The component sets of the screens in the page Examples. */
const EXAMPLES = ['562:8332', '562:9044', '562:9227', '562:9558', '562:9701', '562:10124', '562:10260', '562:10872', '562:11271', '562:11665', '5612:8819'];

assert.ok(existsSync(SDS), 'run `npm run samples` first');
const dir = await mkdtemp(join(tmpdir(), 'underpeel-props-e2e-'));
after(() => rm(dir, { recursive: true, force: true }));

/** The engine runs once for each question, and its answer is kept in `dir`. */
const figlens = join(dirname(createRequire(import.meta.url).resolve('@runkids/figlens/package.json')), 'bin', 'figlens.js');
const cached = join(dir, 'engine');
await writeFile(cached, `#!/bin/sh
key='${dir}'/$(printf '%s\\n' "$@" | cksum | tr ' ' -)
if [ ! -f "$key" ]; then '${process.execPath}' '${figlens}' "$@" > "$key.part" && mv "$key.part" "$key" || exit 1; fi
cat "$key"
`);
await chmod(cached, 0o755);
process.env['UNDERPEEL_ENGINE'] = cached;
const run = async (args: string[]): Promise<string> =>
  (await promisify(execFile)(process.execPath, [figlens, ...args], { maxBuffer: 1024 ** 3 })).stdout;

/** One decode of the file for every screen, kept as if each node was asked alone. */
const references = new Map<string, DesignNode>();
for (const line of (await run(['nodes', SDS, '--ids', ...EXAMPLES])).trimEnd().split('\n')) {
  const { nodeId, document } = JSON.parse(line) as { nodeId: string; document: DesignNode };
  references.set(nodeId, document);
  const key = execFileSync('cksum', { input: ['nodes', SDS, nodeId].map(a => `${a}\n`).join('') }).toString().trim().replace(' ', '-');
  writeFileSync(join(dir, key), line);
}

/** The whole response, also when it is over the limit. */
let files = 0;
async function whole(...args: string[]): Promise<string> {
  const out = join(dir, `answer-${files++}`);
  await respond(propsCommand, [SDS, ...args, '--out', out]);
  return readFileSync(out, 'utf8');
}

const shown = (n: DesignNode): boolean => n.visible !== false && n.opacity !== 0;
const all = (n: DesignNode): DesignNode[] => [n, ...(n.children ?? []).filter(shown).flatMap(all)];
const entries = (layers: NodeProps[]): NodeProps[] => layers.flatMap(l => [l, ...entries(l.children)]);
const each = (slot: Slot<string> | undefined): string[] => slot === undefined ? [] : typeof slot === 'string' ? [slot] : slot.each;
/** As the response writes a content: one space for each run of blanks, and the line breaks kept. */
const written = (text = ''): string => text.split(/\r\n|[\n\r\u2028\u2029]/).map(l => l.replace(/[\s\p{Cc}]+/gu, ' ').trim()).join('\n');
const hex = ({ r = 0, g = 0, b = 0 }: Partial<Color>): string =>
  `#${[r, g, b].map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;
const round = (n: number): number => Math.round(n * 100) / 100;

/** The nodes of the styles that give a fill to a node without one. */
const styleNodes = new Map<string, DesignNode>();
const fillStyle = (n: DesignNode): string | undefined => n.fills?.length ? undefined : n.styles?.['fill'] ?? n.styles?.['fills'];
const missing = [...new Set([...references.values()].flatMap(root => all(root).flatMap(n => fillStyle(n) ?? [])))];
// Since figlens 0.15.0, the engine gives these fills on the node. The engine takes no empty list.
for (const line of missing.length ? (await run(['nodes', SDS, '--ids', ...missing])).trimEnd().split('\n') : []) {
  const { nodeId, document } = JSON.parse(line) as { nodeId: string; document: DesignNode };
  styleNodes.set(nodeId, document);
}

/** `styles` has the values that the response lists once, by the name that stays on the node. */
function check(layer: NodeProps, node: DesignNode, closed: boolean, styles: Map<string, string>): void {
  const has = (pattern: RegExp): boolean => layer.attributes.some(a => pattern.test(a));
  const at = `${node.id}: ${layer.attributes.join(', ')}`;
  for (const [label, sizing, length] of [['w', node.layoutSizingHorizontal, node.absoluteBoundingBox?.width], ['h', node.layoutSizingVertical, node.absoluteBoundingBox?.height]] as const) {
    if (length === undefined) continue;
    const value = sizing === 'FILL' ? 'fill' : sizing === 'HUG' ? 'hug' : String(round(length));
    assert.ok(has(new RegExp(`^${label} ${value}( \\(|$)`)), `${at}: no ${label} ${value}`);
  }
  if (closed) return;
  const paints = styleNodes.get(fillStyle(node) ?? '')?.fills ?? node.fills ?? [];
  const fills = paints.filter(f => f.visible !== false && f.type === 'SOLID').map(f => hex(f.color!));
  const expanded = layer.attributes.map(a => styles.get(a) ?? a).join(', ');
  assert.deepEqual([...expanded.matchAll(/(?:^|, )fill (#[0-9a-f]{6})/g)].map(m => m[1]), fills, at);
  const radius = node.rectangleCornerRadii?.[0] ?? node.cornerRadius;
  if (radius) assert.ok(has(new RegExp(`^radius ${round(radius)}\\b`)), `${at}: no radius ${radius}`);
  if (node.type !== 'TEXT') return;
  const { fontFamily, fontWeight, fontSize, lineHeightPx } = node.style!;
  assert.ok(has(new RegExp(`^font ${fontFamily}.* ${fontWeight}( \\(.*\\))? ${round(fontSize!)}( \\(|$)`)), `${at}: font`);
  assert.ok(has(new RegExp(`^line ${round(lineHeightPx!)}\\b`)), `${at}: line height`);
}

test('the values of every screen of Examples agree with the nodes of the engine', async () => {
  for (const id of EXAMPLES) {
    const root = references.get(id)!;
    const nodes = new Map(all(root).map(n => [n.id, n]));
    for (const expand of [false, true]) {
      const { nodes: top, styles } = JSON.parse(await whole(id, '--json', ...(expand ? ['--expand'] : []))) as Props;
      const found = entries(top);
      for (const layer of found) {
        const node = nodes.get(layer.id)!;
        check(layer, node, !expand && node !== root && node.type === 'INSTANCE', new Map(styles));
      }
      // Every text of the screen is in the response, in a line, in a closed instance or in a property.
      const given = new Set(found.flatMap(l => [
        ...each(l.text),
        ...[l.texts ?? []].flatMap(t => Array.isArray(t) ? t : t.each.flat()),
        ...l.properties?.filter(p => p.text).flatMap(p => each(p.value)) ?? [],
      ]));
      for (const node of nodes.values()) {
        if (node.type === 'TEXT') assert.ok(given.has(written(node.characters)), `${id} ${node.id}: ${node.characters} is missing`);
      }
      // Open, each text of the screen is given once for each time that it shows.
      if (!expand) continue;
      const times = (list: NodeProps[], outer: number): string[] => list.flatMap(l => {
        const total = outer * (l.count ?? 1);
        const own = each(l.text);
        return [...own.length === 1 ? Array<string>(l.text === undefined ? 0 : total).fill(own[0]!) : own, ...times(l.children, total)];
      });
      assert.deepEqual(times(top, 1).sort(), [...nodes.values()].filter(n => n.type === 'TEXT').map(n => written(n.characters)).sort(), id);
    }
  }
});

test('the response is smaller than the flat inspect of the engine, on every screen of Examples', async t => {
  for (const id of EXAMPLES) {
    const ours = Buffer.byteLength(await whole(id));
    const theirs = Buffer.byteLength(await run(['inspect', SDS, id, '--flat', '--colors', '--depth', '10']));
    t.diagnostic(`${id}: props ${ours} bytes, inspect ${theirs} bytes`);
    assert.ok(ours < theirs, `${id}: ${ours} >= ${theirs}`);
  }
});

test('the CLI gives the screen with a dialog, its variables and its annotation whole', async () => {
  const { stdout } = await promisify(execFile)(process.execPath, ['src/cli.ts', 'props', SDS, '315:30280']);
  assert.match(stdout, /^315:30280 FRAME "" w 375, h 812, radius 16 \(Radius\/400\), shadow 0 4 4 -4 .*, effect style "Drop Shadow\/400", clips$/m);
  assert.match(stdout, /^ {4}annotation \(padding\): "This is an override set at the instance level\.\\nThe coded version .* handled differently\."$/m);
});

test('the shadow that a style gives has the values of the node of the style', async () => {
  const { document } = JSON.parse(await run(['nodes', SDS, '3613:22632'])) as { document: DesignNode };
  const shadows = document.effects!.map(e => `shadow ${e.offset!.x} ${e.offset!.y} ${e.radius} ${e.spread} ${hex(e.color!)}/${round(e.color!.a!)}`);
  assert.equal(shadows.length, 2);
  const [, root] = (await whole('315:30280')).split('\n');
  for (const shadow of shadows) assert.ok(root!.includes(shadow), `${root} without ${shadow}`);
  assert.match(root!, / effect style "Drop Shadow\/400", clips$/);
});

test('a set of variants starts with what a person can set on it', async () => {
  const { stdout } = await promisify(execFile)(process.execPath, ['src/cli.ts', 'props', SDS, '9762:426']);
  assert.deepEqual(stdout.split('\n').slice(1, 10), [
    'properties:',
    '  Variant: Primary (default) | Neutral | Subtle',
    '  State: Default (default) | Hover | Disabled',
    '  Size: Medium (default) | Small',
    '  Has Icon End: boolean, default false',
    '  Has Icon Start: boolean, default false',
    '  Icon End: component, default "X", 576 preferred',
    '  Icon Start: component, default "Star", 576 preferred',
    '  Label: text, default "Button"',
  ]);
});

test('a touch that opens a URL is on its node, and a change of state is not', async () => {
  const of = async (file: string, id: string) => (await promisify(execFile)(process.execPath, ['src/cli.ts', 'props', file, id])).stdout;
  assert.match(await of('samples/auto-layout-playground.fig', '1620:1526'), /^ {2}prototype on click: open a URL \(address not read\)$/m);
  const button = JSON.parse(await run(['nodes', SDS, '4185:3778'])) as { document: DesignNode };
  assert.match(JSON.stringify(button), /SWAP_STATE/);
  assert.doesNotMatch(await of(SDS, '4185:3778'), /prototype/);
});
