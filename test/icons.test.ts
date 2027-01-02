import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { renderCommand } from '../src/commands/render.ts';
import type { DesignNode } from '../src/node.ts';
import { writeFig } from './fig-fixture.ts';

const dir = mkdtempSync(join(tmpdir(), 'underpeel-icons-'));
// The turn of the engine stays out of the cache of the person.
process.env['XDG_CACHE_HOME'] = dir;
after(() => rmSync(dir, { recursive: true, force: true }));

const node = (id: string, type: string, [x, y, width, height]: number[], over: Partial<DesignNode> = {}): DesignNode =>
  ({ id, type, name: id, absoluteBoundingBox: { x: x!, y: y!, width: width!, height: height! }, ...over });
const solid = (r: number) => [{ type: 'SOLID', color: { r, g: 0, b: 0, a: 1 } }];
const glyph = (id: string, [x, y, w, h]: number[], over: Partial<DesignNode> = {}) => node(id, 'VECTOR', [x!, y!, w!, h!], { fills: solid(0), ...over });
const icon = (id: string, name: string, x: number, over: Partial<DesignNode> = {}, inner: Partial<DesignNode> = {}) =>
  node(id, 'INSTANCE', [x, 0, 16, 16], { name, component: name, componentKey: name, children: [glyph(`${id};9:1`, [x + 1, 2, 14, 12], inner)], ...over });
const ROOT = node('1:1', 'FRAME', [0, 0, 400, 800], { name: 'Home\nPage', children: [
  icon('2:1', 'Arrow / Léft', 0), icon('2:2', 'Arrow / Léft', 20), icon('2:3', 'Arrow / Léft', 40, {}, { fills: solid(1) }),
  icon('2:4', 'Icon/24 ', 60, { clipsContent: true }), icon('2:5', '⭐', 80), icon('2:6', 'Gone', 100, { visible: false }),
  glyph('2:7', [120, 0, 10, 10], { name: 'Bare', strokes: solid(1), strokeWeight: 2, fills: [...solid(0), ...solid(0.2), ...solid(0.4)] }),
  icon('2:8', 'Glow', 140, { effects: [{ type: 'DROP_SHADOW', radius: 4, offset: { x: 0, y: 2 }, color: { r: 0, g: 0, b: 0, a: 1 } }] }),
  // A dot and a divider of the interface, a photo and a text are not icons.
  node('3:1', 'ELLIPSE', [0, 40, 8, 8], { fills: solid(1) }), node('3:2', 'FRAME', [0, 60, 400, 1], { children: [node('3:3', 'LINE', [0, 60, 400, 0], { strokes: solid(0) })] }),
  node('3:4', 'RECTANGLE', [0, 80, 40, 40], { fills: [{ type: 'IMAGE', imageRef: 'a' }] }), node('3:5', 'TEXT', [0, 120, 40, 20], { characters: 'Hi', fills: solid(0) }),
] });
/** What the engine draws: the ids of its `export` are in `calls`. */
const calls = join(dir, 'calls');
const answer = (document: DesignNode, failing = ''): void => {
  const engine = join(dir, 'engine');
  writeFileSync(join(dir, 'answer'), JSON.stringify({ document }));
  // A shell: the memory limit of the engine is too small for another program.
  writeFileSync(engine, `#!/bin/sh
svg() { printf '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><defs><clipPath id="a"><rect x="0" y="0" width="16" height="16"/></clipPath></defs><g clip-path="url(#a)"><path d="M%s 2L9 2L9 9Z" fill="#000000"/></g></svg>' "$1"; }
if [ "$1" != export ]; then cat '${join(dir, 'answer')}'
elif [ "$3" = --batch ]; then
  printf '{"items":['
  tr '{' '\\n' < "$4" | sed -n 's/^"node":"\\([^"]*\\)","out":"\\([^"]*\\)","bounds":"\\([^"]*\\)".*/\\1 \\2 \\3/p' | while read -r node out bounds || [ -n "$node" ]; do
    echo "$node $bounds" >> '${calls}'
    if [ "$node" = '${failing}' ]; then printf '%s{"error":"no size"}' "$comma"
    else
      case $node in 2:4|2:5) svg -3 ;; *) svg 2 ;; esac > "$out"
      why=; [ "$node" = 2:7 ] && why='"Render approximate [9:9]: no outline"'
      printf '%s{"path":"%s","warnings":["the drawn area differs by 1"%s]}' "$comma" "$out" "\${why:+,$why}"
    fi
    comma=,
  done
  printf ']}'
else
  echo "$@" >> '${calls}'
  svg 2 > "$4"
  printf '{"path":"%s","width":16,"height":16}' "$4"
fi
`);
  chmodSync(engine, 0o755);
  process.env['UNDERPEEL_ENGINE'] = engine;
};
process.env['UNDERPEEL_CACHE'] = 'off';
answer(ROOT);
const fig = writeFig(join(dir, 'a.fig'), []);
const run = (...args: string[]) => renderCommand.run([fig, '1:1', ...args, '--icons']) as Promise<string>;

test('each icon comes once, with its box, its drawing, its colors and its places', async () => {
  assert.deepEqual((await run()).split('\n'), [
    `Home Page [1:1]: 6 icons and drawings, write them: underpeel render ${fig} 1:1 <folder> --icons`,
    'ic_arrow_left.svg 16x16, drawing 14x12, fill #000000: "Arrow / Léft" [2:1] +1',
    'ic_arrow_left_2.svg 16x16, drawing 14x12, fill #ff0000: "Arrow / Léft" [2:3]',
    'ic_24.svg 16x16, drawing 14x12, fill #000000: "Icon/24" [2:4]',
    'ic_icon.svg 16x16, drawing 14x12, fill #000000: "⭐" [2:5]',
    'ic_bare.svg 10x10, fill #000000, fill #330000, fill #660000, +1 paints: "Bare" [2:7]',
    'ic_glow.svg 16x16, fill #000000: "Glow" [2:8]',
  ]);
});

test('two icons that look different are never one', async () => {
  const swapped = icon('I4:1;5:1', 'Left', 0, { componentKey: undefined }), other = icon('I4:2;5:1', 'Left', 20, { componentKey: undefined });
  other.children![0]!.id = 'I4:2;5:1;9:2';
  const all = [swapped, icon('I4:3;5:1', 'Left', 40, { componentKey: undefined }), other, icon('2:1', 'Left', 60, { rotation: Math.PI }), icon('2:2', 'Left', 80, { opacity: 0.4 }), icon('2:3', 'Left', 100),
    node('6:1', 'FRAME', [120, 0, 40, 40], { rotation: Math.PI / 2, children: [icon('2:4', 'Left', 120), node('6:2', 'TEXT', [120, 20, 9, 9], { characters: 'T' })] })];
  answer({ ...ROOT, children: all });
  const lines = (await run()).split('\n').slice(1);
  assert.deepEqual(lines.map(l => /\[(.*)$/.exec(l)![1]), ['I4:1;5:1] +1', 'I4:2;5:1]', '2:1]', '2:2]', '2:3]', '2:4]']);
  answer(ROOT);
});

test('with a folder, each icon is a clean file with its box, and a cut that the design does not make is said', async () => {
  answer(ROOT, '2:3');
  const folder = join(dir, 'new', 'icons');
  const lines = (await run(folder)).split('\n');
  assert.equal(lines[0], `Home Page [1:1]: 6 icons and drawings in ${folder}`);
  assert.match(lines[2]!, /, not written: no size: "Arrow/);
  // The frame of the first one clips, so the design cuts it too.
  assert.doesNotMatch(lines[3]!, /cut/);
  assert.match(lines[4]!, /, cut: it draws outside its box: "⭐"/);
  assert.deepEqual(readdirSync(folder).sort(), ['ic_24.svg', 'ic_arrow_left.svg', 'ic_bare.svg', 'ic_glow.svg', 'ic_icon.svg']);
  assert.equal(readFileSync(join(folder, 'ic_arrow_left.svg'), 'utf8'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="none">\n<path d="M2 2L9 2L9 9Z" fill="#000000"/>\n</svg>\n');
  assert.match(lines[5]!, /, not exact: see the warning: "Bare"/);
  assert.equal(lines.filter(l => l.startsWith('warning: ')).length, 1);
  // The stroke of a bare shape and a shadow go out of the box.
  assert.match(lines[5]!, /^ic_bare\.svg 10x10, file 16x16, /);
  assert.deepEqual(readFileSync(calls, 'utf8').trim().split('\n'), ['2:1 layout', '2:3 layout', '2:4 layout', '2:5 layout', '2:7 render', '2:8 render']);
  writeFileSync(join(folder, 'ic_24.svg'), 'mine');
  await assert.rejects(run(folder), /ic_24\.svg is there, and it is another file\.\nUse another folder/);
  answer(ROOT);
});

test('a node without icons has no folder, and wrong arguments are usage errors', async () => {
  answer(node('1:1', 'FRAME', [0, 0, 40, 40], { name: 'Empty' }));
  const folder = join(dir, 'none');
  assert.equal(await run(folder), 'Empty [1:1]: 0 icons and drawings');
  assert.ok(!readdirSync(dir).includes('none'));
  answer(icon('1:1', 'One', 0));
  assert.match(await run(), /^One \[1:1\]: 1 icon or drawing, write/);
  await assert.rejects(renderCommand.run([fig, '--icons']) as Promise<string>, /--icons needs a file and a node/);
  await assert.rejects(run('--scale', '2'), /--icons takes no --scale/);
  await assert.rejects(run('--originals'), /takes no --scale and no --originals/);
});

test('the .svg of one icon has its box too, and another node has all that it draws', async () => {
  const out = join(dir, 'one.svg');
  for (const [asked, bounds] of [[icon('1:1', 'One', 0), /--bounds layout/], [ROOT, /one\.svg$/m]] as const) {
    writeFileSync(calls, '');
    answer(asked);
    assert.equal(await renderCommand.run([fig, '1:1', out]), `${out} 16x16`);
    assert.match(readFileSync(calls, 'utf8'), bounds);
    assert.match(readFileSync(out, 'utf8'), /^<path d="M2 2L9 2L9 9Z" fill="#000000"\/>$/m);
  }
});

test('a line has no height, so its file is what it draws', async () => {
  const line = (width: number, height: number) => node('1:1', 'INSTANCE', [0, 0, width, height], { name: 'Divider', children: [glyph('1:2', [0, 0, width, height], { fills: [], strokes: solid(0), strokeWeight: 1 })] });
  for (const asked of [line(343, 0.00003), line(0, 343)]) {
    answer(asked);
    writeFileSync(calls, '');
    const folder = mkdtempSync(join(dir, 'line-')), lines = (await run(folder)).split('\n');
    assert.match(lines[1]!, /^ic_divider\.svg (343x0|0x343), file 16x16, /);
    assert.match(readFileSync(join(folder, 'ic_divider.svg'), 'utf8'), / width="16" height="16" /);
    assert.equal(readFileSync(calls, 'utf8'), '1:1 render\n');
  }
  answer(ROOT);
});
