import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { renderCommand } from '../src/commands/render.ts';
import { respond } from '../src/reply.ts';
import { kindOf } from '../src/fig/images.ts';
import { MESSAGE } from '../src/fig/kiwi.ts';
import { canvasBytes, encode, entry, node as record, SPEC, writeFig, type Spec } from './fig-fixture.ts';

const dir = mkdtempSync(join(tmpdir(), 'underpeel-originals-'));
// The turn of the engine stays out of the cache of the person.
process.env['XDG_CACHE_HOME'] = dir;
after(() => rmSync(dir, { recursive: true, force: true }));

const png = (width: number, height: number): Buffer => {
  const data = Buffer.alloc(40);
  data.write('\x89PNG\r\n\x1a\n', 'latin1');
  data.writeUInt32BE(width, 16);
  data.writeUInt32BE(height, 20);
  return data;
};
const A = 'a'.repeat(40), B = 'b'.repeat(40), GONE = 'c'.repeat(40), HIDDEN = 'd'.repeat(40);
const image = (imageRef: string, over = {}) => ({ type: 'IMAGE', imageRef, ...over });
const layer = (id: string, name: string, over: object) => ({ id, name, type: 'RECTANGLE', ...over });
const NODE = { id: '1:1', name: 'Home\nPage', type: 'FRAME', children: [
  layer('1:2', 'Photo', { fills: [image(A), image(A)] }), layer('1:3', 'Photo', { fills: [image(A)] }), layer('1:4', 'Hero\n"x"', { strokes: [image(A)] }),
  layer('1:5', 'Other', { fills: [image(B), { type: 'SOLID' }, image(HIDDEN, { visible: false })] }),
  layer('1:6', 'Lost', { fills: [image(GONE)] }), layer('1:7', 'Trick', { fills: [image('../../evil')] }),
  layer('1:8', 'Hidden', { visible: false, fills: [image(HIDDEN)] }),
] };
const engine = join(dir, 'engine');
const answer = (node: object): void => {
  writeFileSync(engine, `#!/bin/sh\ncat <<'END'\n${JSON.stringify({ document: node })}\nEND\n`);
  chmodSync(engine, 0o755);
};
answer(NODE);
process.env['UNDERPEEL_ENGINE'] = engine;
const other = Buffer.from('not an image that underpeel knows, but it is long');
const fig = writeFig(join(dir, 'a.fig'), [
  entry(`images/${A}`, png(1200, 800)), entry(`images/${B}`, other, true),
  entry(`images/${HIDDEN}`, png(1, 1)), entry('images/../../evil', png(1, 1)),
]);
const run = (...args: string[]) => renderCommand.run([fig, '1:1', ...args, '--originals']) as Promise<string>;

test('each image comes once, with its size, its format and the layers that use it', async () => {
  assert.deepEqual((await run()).split('\n'), [
    'Home Page [1:1]: 4 original images',
    'aaaaaaaaaaaa 1200x800 png 40 bytes: "Photo" [1:2], "Hero \\"x\\"" [1:4] +1',
    `bbbbbbbbbbbb unknown format ${other.length} bytes: "Other" [1:5]`,
    'cccccccccccc not in the file: "Lost" [1:6]',
    '../../evil not in the file: "Trick" [1:7]',
  ]);
});

test('with a folder, each file is written there as it is, and never over another one', async () => {
  const folder = join(dir, 'new', 'images');
  const first = await run(folder);
  assert.match(first, new RegExp(`^${folder}/image_aaaaaaaaaaaa\\.png 1200x800 png`, 'm'));
  assert.deepEqual(readdirSync(folder).sort(), ['image_aaaaaaaaaaaa.png', 'image_bbbbbbbbbbbb.bin']);
  assert.deepEqual(readFileSync(join(folder, 'image_aaaaaaaaaaaa.png')), png(1200, 800));
  assert.deepEqual(readFileSync(join(folder, 'image_bbbbbbbbbbbb.bin')), other);
  assert.ok(!existsSync(join(dir, 'evil')));
  // The same images again are no problem.
  assert.equal(await run(folder), first);
  writeFileSync(join(folder, 'image_aaaaaaaaaaaa.png'), 'mine');
  await assert.rejects(run(folder), /image_aaaaaaaaaaaa\.png is there, and it is another file\.\nUse another folder/);
  assert.equal(readFileSync(join(folder, 'image_aaaaaaaaaaaa.png'), 'utf8'), 'mine');
});

test('a folder that cannot be made or written, a cloud address and --scale are errors', async () => {
  const file = join(dir, 'file');
  writeFileSync(file, '');
  await assert.rejects(run(file), /file is a file, or is inside one\.\nGive a folder/);
  await assert.rejects(run(join(file, 'in')), /is a file, or is inside one/);
  mkdirSync(join(dir, 'taken', 'image_aaaaaaaaaaaa.png'), { recursive: true });
  await assert.rejects(run(join(dir, 'taken')), /image_aaaaaaaaaaaa\.png is there, and it is another file/);
  await assert.rejects(run('gs://bucket/x'), /only local files/);
  await assert.rejects(run('--scale', '2'), /--originals takes no --scale/);
  await assert.rejects(renderCommand.run([fig, '--originals']) as Promise<string>, /needs a file and a node/);
});

test('a node without images says what to do with a drawing, and a damaged .fig is an error', async () => {
  answer({ id: '1:1', name: 'Icon', type: 'VECTOR' });
  const none = join(dir, 'none');
  assert.equal(await run(none), 'Icon [1:1]: 0 original images. A drawing or an icon has none: write it with render to a .svg');
  assert.ok(!existsSync(none));
  answer({ id: '1:1', name: 'Old', type: 'FRAME', fills: [image(A)] });
  const broken = writeFig(join(dir, 'broken.fig'), [{ ...entry(`images/${A}`, Buffer.from('not deflated')), method: 8 }]);
  await assert.rejects(renderCommand.run([broken, '1:1', '--originals']) as Promise<string>, /the image aaaaaaaaaaaa is damaged/);
  const old = join(dir, 'old.fig');
  writeFileSync(old, 'fig-kiwi and more');
  await assert.rejects(renderCommand.run([old, '1:1', '--originals']) as Promise<string>, /not a \.fig that underpeel can read/);
});

test('an old .fig, with no ZIP, gives the images that it keeps among its layers', async () => {
  const sha1 = (data: Buffer): Buffer => createHash('sha1').update(data).digest();
  // The file keeps a reduced copy next to the original, or only the copy. The engine gives the name of what there is.
  const photo = png(300, 200), copy = png(30, 20), alone = png(60, 40);
  const [name, lost] = [photo, alone].map(data => sha1(data).toString('hex')) as [string, string];
  answer({ id: '1:1', name: 'Old', type: 'FRAME', fills: [image(name), image(lost), image(GONE)] });
  const old = join(dir, 'photos.fig'), folder = join(dir, 'photos');
  const blobs = [Buffer.from('a shape'), photo, copy, alone, photo].map(data => ({ bytes: [...data] }));
  const spec: Spec = [...SPEC.map(([type, kind, fields]): Spec[number] => [type, kind, type === 'NodeChange' ? [...fields, 'fillPaints:Paint[]'] : fields]),
    ['Image', MESSAGE, ['hash:byte[]', 'name:string', 'dataBlob:uint']], ['Paint', MESSAGE, ['image:Image', 'imageThumbnail:Image']]];
  const kept = (data: Buffer, dataBlob: number): object => ({ hash: [...sha1(data)], name: 'image', dataBlob });
  const fillPaints = [{ image: kept(photo, 1), imageThumbnail: kept(copy, 2) }, { imageThumbnail: kept(alone, 3) }];
  writeFileSync(old, canvasBytes(encode({ nodeChanges: [record('0:0', 'DOCUMENT', undefined, { fillPaints })], blobs, pasteKey: 'x' }, spec), { spec }));
  assert.deepEqual((await renderCommand.run([old, '1:1', folder, '--originals']) as string).split('\n'), [
    'Old [1:1]: 3 original images',
    `${folder}/image_${name.slice(0, 12)}.png 300x200 png 40 bytes: "Old" [1:1]`,
    `${lost.slice(0, 12)} not in the file: "Old" [1:1]`,
    'cccccccccccc not in the file: "Old" [1:1]',
  ]);
  assert.deepEqual(readdirSync(folder), [`image_${name.slice(0, 12)}.png`]);
  assert.deepEqual(readFileSync(join(folder, `image_${name.slice(0, 12)}.png`)), photo);
});

test('the size of each format that Figma takes', () => {
  const bytes = (...parts: (string | number[])[]) => Buffer.concat([...parts.map(p => typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p)), Buffer.alloc(30)]);
  assert.deepEqual(kindOf(bytes('GIF89a', [44, 1, 200, 0])), { type: 'gif', width: 300, height: 200 });
  // A segment before the frame, a fill byte, and the frame.
  assert.deepEqual(kindOf(bytes([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 1, 0xff, 0xff, 0xc4, 0, 2, 0xff, 0xc2, 0, 17, 8, 0, 200, 1, 44])), { type: 'jpg', width: 300, height: 200 });
  assert.equal(kindOf(bytes([0xff, 0xd8, 0xff, 0xe0, 0, 2])), undefined);
  assert.deepEqual(kindOf(bytes('RIFF....WEBPVP8X', [0, 0, 0, 0, 0, 0, 0, 0, 43, 1, 0, 199, 0, 0])), { type: 'webp', width: 300, height: 200 });
  assert.deepEqual(kindOf(bytes('RIFF....WEBPVP8 ', [0, 0, 0, 0, 0, 0, 0, 0x9d, 1, 0x2a, 44, 1, 200, 0])), { type: 'webp', width: 300, height: 200 });
  const bits = 299 | 199 << 14;
  assert.deepEqual(kindOf(bytes('RIFF....WEBPVP8L', [0, 0, 0, 0, 0x2f, bits & 255, bits >> 8 & 255, bits >> 16 & 255, bits >>> 24])), { type: 'webp', width: 300, height: 200 });
  assert.equal(kindOf(bytes('RIFF....WEBPOTHER')), undefined);
  assert.equal(kindOf(bytes('RIFF....WAVE')), undefined);
  assert.equal(kindOf(Buffer.from('short')), undefined);
});

test('an image that is in the file is never said to be missing', async () => {
  answer({ id: '1:1', name: 'T', type: 'TEXT', characters: 'ab', characterStyleOverrides: [0, 1], styleOverrideTable: { 1: { fills: [image(A)] }, 2: { fills: [image(B)] } } });
  assert.match(await run(), /^T \[1:1\]: 1 original image\naaaaaaaaaaaa 1200x800 png/);
  // The list of the ZIP, with another size of the image.
  const huge = readFileSync(fig);
  huge.writeUInt32LE(300 * 1024 ** 2, huge.indexOf(Buffer.from('PK\x01\x02', 'latin1')) + 24);
  const large = join(dir, 'large.fig');
  writeFileSync(large, huge);
  assert.match(await renderCommand.run([large, '1:1', '--originals']) as string, /^aaaaaaaaaaaa not read: larger than 256 MB: "T" \[1:1\]$/m);
  const broken = join(dir, 'cut.fig');
  writeFileSync(broken, readFileSync(fig).subarray(0, -30));
  await assert.rejects(renderCommand.run([broken, '1:1', '--originals']) as Promise<string>, /not a \.fig that underpeel can read/);
});

test('a long list goes on with --from, and an image of a node still takes none', async () => {
  const many = Array.from({ length: 500 }, (_, i) => layer(`2:${i}`, `Photo number ${i}`, { fills: [image(i.toString(16).padStart(40, '0'))] }));
  answer({ id: '1:1', name: 'Many', type: 'FRAME', children: many });
  const first = await respond(renderCommand, [fig, '1:1', '--originals']);
  const [, from] = /--from (\d+)/.exec(first) ?? [];
  assert.ok(from);
  assert.match(await respond(renderCommand, [fig, '1:1', '--originals', '--from', from]), /Photo number 499/);
  await assert.rejects(respond(renderCommand, [fig, '1:1', 'a.png', '--from', '2']), /--from/);
});
