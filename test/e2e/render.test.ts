import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { promisify } from 'node:util';

const SAMPLE = 'samples/simple-design-system.fig';
const FOOTER = '175:4454';
const run = promisify(execFile);
const render = async (...args: string[]) => (await run(process.execPath, ['src/cli.ts', 'render', ...args])).stdout.trimEnd();

assert.ok(existsSync(SAMPLE), 'run `npm run samples` first');
const dir = await mkdtemp(join(tmpdir(), 'underpeel-'));
after(() => rm(dir, { recursive: true, force: true }));

test('writes the image and shows path and size', async () => {
  for (const extension of ['png', 'jpg', 'webp', 'svg']) {
    const out = join(dir, `footer.${extension}`);
    assert.equal(await render(SAMPLE, FOOTER, out), `${out} 1200x468`);
    assert.ok((await readFile(out)).length > 0);
  }
});

test('--scale changes the size', async () => {
  const out = join(dir, 'double.png');
  assert.equal(await render(SAMPLE, FOOTER, out, '--scale', '2'), `${out} 2400x936`);
});

test('shows the engine warnings', async () => {
  const lines = (await render(SAMPLE, '315:31960', join(dir, 'dialog.png'))).split('\n');
  assert.match(lines[1] ?? '', /^warning: the drawn area differs/);
});

test('a section has its own size, with no margin', async () => {
  const out = join(dir, 'section.png');
  assert.equal(await render(SAMPLE, '348:13002', out), `${out} 1895x1159`);
});

test('an invalid extension or scale is a usage error and writes nothing', async () => {
  const gif = join(dir, 'footer.gif');
  const png = join(dir, 'never.png');
  for (const args of [[SAMPLE, FOOTER, gif], [SAMPLE, FOOTER], [SAMPLE, FOOTER, png, '--scale', '0'], [SAMPLE, FOOTER, png, '--scale', 'x'],
    [SAMPLE, FOOTER, png, '--scale', '9'], [SAMPLE, FOOTER, join(dir, 'never.svg'), '--scale', '2']]) {
    await assert.rejects(render(...args), (e: { code?: number; stderr?: string }) =>
      e.code === 2 && /underpeel render <file\.fig>/.test(e.stderr ?? ''));
  }
  assert.equal(existsSync(gif) || existsSync(png), false);
});

test('an unknown node fails with exit code 1', async () => {
  await assert.rejects(render(SAMPLE, '999999:1', join(dir, 'none.png')), (e: { code?: number; stderr?: string }) =>
    e.code === 1 && /^underpeel: /.test(e.stderr ?? ''));
});

test('the icons of a screen are .svg files with the box of each icon', async () => {
  const folder = join(dir, 'icons');
  const lines = (await render(SAMPLE, '348:13517', folder, '--icons')).split('\n');
  assert.equal(lines[0], `Page Product Results [348:13517]: 4 icons and drawings in ${folder}`);
  assert.match(lines[1]!, /^ic_x\.svg 16x16, drawing 8x8, stroke #1e1e1e \(Icon\/Default\/Default\) 1\.6 center: "X" \[I189:29089;315:32311\] \+2$/);
  const x = await readFile(join(folder, 'ic_x.svg'), 'utf8');
  assert.match(x, /width="16" height="16" viewBox="0 0 16 16"/);
  // No place of the page, and no clip that cuts nothing.
  assert.doesNotMatch(x, /transform|clip|\d{3}\./);
});

test('icons that change inside one component are not one icon, and the engine says what it does not draw', async () => {
  const lines = await render(SAMPLE, '4333:9150', '--icons');
  assert.match(lines, /"Chevron left"/i);
  assert.match(lines, /"Chevron right"/i);
});

test('a hundred public icons have their box, and start at 0', async () => {
  const folder = join(dir, 'sizes');
  let count = 0;
  for (const [section, size] of [['522:12152', 16], ['5633:9326', 32]] as const) {
    const lines = (await render(SAMPLE, section, join(folder, String(size)), '--icons', '--out', join(dir, `${size}.txt`)) && await readFile(join(dir, `${size}.txt`), 'utf8')).split('\n').slice(1);
    for (const line of lines) {
      const name = /^(ic_\w+\.svg) (\d+)x(\d+)/.exec(line);
      if (!name || Number(name[2]) !== size || / file /.test(line)) continue;
      const svg = await readFile(join(folder, String(size), name[1]!), 'utf8');
      assert.match(svg, new RegExp(`width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"`), line);
      assert.doesNotMatch(svg, /transform/, line);
      count++;
    }
  }
  assert.ok(count >= 100, `${count} icons`);
});

test('the original images of a page are written as the file has them', async () => {
  const folder = join(dir, 'originals');
  const { stdout } = await run(process.execPath, ['src/cli.ts', 'render', SAMPLE, '7641:2142', folder, '--originals']);
  assert.match(stdout, /^Examples \[7641:2142\]: 3 original images\n/);
  assert.match(stdout, /11dbcb982f9b\.png 512x512 png 516221 bytes: "Shape" \[/);
  // The name comes from the hash that Figma gives to the content.
  assert.match(createHash('sha1').update(await readFile(join(folder, 'image_11dbcb982f9b.png'))).digest('hex'), /^11dbcb982f9b/);
});
