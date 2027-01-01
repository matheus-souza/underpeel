import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import type { Page } from '../../src/page.ts';

const SAMPLE = 'samples/simple-design-system.fig';
const LOG_IN = '197:19740';
const run = promisify(execFile);
const underpeel = async (...args: string[]) => (await run(process.execPath, ['src/cli.ts', ...args])).stdout.trimEnd();
const CHROME = [process.env['CHROME_PATH'], 'google-chrome', 'chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
  .find(name => name && !spawnSync(name, ['--version']).error);

assert.ok(existsSync(SAMPLE), 'run `npm run samples` first');
const dir = await mkdtemp(join(tmpdir(), 'underpeel-'));
after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));

/** The log in form of the design, written by hand. `gap` is the space between the fields: 24 in the design. */
const form = (gap: number, words = ['Email', 'Password', 'Sign In', 'Forgot password?']) => `<style>
*{box-sizing:border-box;margin:0} body{font:16px/22.4px Arial;width:320px}
form{display:flex;flex-direction:column;gap:${gap}px;padding:23px;border:1px solid #ccc;border-radius:8px;width:320px}
label{display:flex;flex-direction:column;gap:8px} input{font:16px/16px Arial;height:40px;padding:12px 16px;border:1px solid #ccc}
button{height:40px;padding:12px;border:1px solid #222;background:#222;color:#fff;font:16px/16px Arial}
.off{display:none} .reader{position:absolute;clip:rect(0 0 0 0)}</style>
<form id="log-in"><label>${words[0]}<input placeholder="Value"></label><label>${words[1]}<input type="text" value="Value"></label>
<button>${words[2]}</button><a>${words[3]}</a><p class="off">Hidden</p><p class="reader">For readers</p></form>`;

/** What the script gives in a real browser. */
async function treeOf(html: string, selector?: string, density = 1): Promise<string> {
  const script = await underpeel('review', '--page-script', ...selector ? [selector] : []);
  const file = join(dir, 'screen.html');
  await writeFile(file, `<!doctype html><meta charset="utf-8"><body>${html}<script>const tree = ${script}; const out = document.createElement('pre'); out.textContent = btoa(unescape(encodeURIComponent(tree))); out.id = 'out'; document.body.append(out)</script>`);
  const { stdout } = await run(CHROME!, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-sandbox', `--user-data-dir=${join(dir, 'profile')}`, '--window-size=800,900', `--force-device-scale-factor=${density}`, '--dump-dom', pathToFileURL(file).href], { timeout: 60_000 });
  return Buffer.from(/<pre id="out">([^<]*)</.exec(stdout)![1]!, 'base64').toString();
}

const skip = CHROME ? false : 'needs Chrome';

test('the spacings of a page built from the design, and of one with another gap', { skip }, async () => {
  const page = join(dir, 'page.json');
  const review = async (html: string) => {
    await writeFile(page, await treeOf(html, '#log-in'));
    return underpeel('review', SAMPLE, LOG_IN, page);
  };
  const equal = await review(form(24));
  // The font of the computer can move a centered text, so only the declared spaces are certain.
  assert.match(equal, /\b1[4-9] of 21 spacings checked/);
  assert.doesNotMatch(equal, /not compared|warning|not found| (top|bottom|left|right) → Input Field|Input Field →/);
  const changed = await review(form(16, ['Usuário', 'Senha', 'Entrar', 'Esqueci']));
  assert.match(changed, /Input Field → Input Field: 24 in the design, 1[5-6](\.\d)? on the screen \(-[89]/);
  assert.doesNotMatch(changed, /not compared|warning/);
});

test('the script gives what a person sees, and nothing else', { skip }, async () => {
  const { root, items } = JSON.parse(await treeOf(`${form(24)}<input type="password" value="never-this"><svg width="24" height="24"><path d="M4 6h10v8z"/></svg><div style="height:1px;background:#000"></div>
    <div id="host"></div><script>document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML = '<p>In the shadow</p>'</script>`)) as Page;
  assert.equal(root[2], 800);
  assert.deepEqual(items.filter(item => item.kind === 'text').map(item => item.text), ['Email', 'Value', 'Password', 'Value', 'Sign In', 'Forgot password?', 'In the shadow']);
  assert.deepEqual(items.filter(item => item.kind === 'image').map(({ box, ink }) => [box[2], box[3], ink?.slice(2)]), [[24, 24, [10, 8]], [320, 1, undefined]]);
  await assert.rejects(treeOf(form(24), '#missing'));
});

test('an icon is what it draws, a hidden text is out, and a field keeps its alignment', { skip }, async () => {
  const square = '<path d="M0 0h24v24H0z" fill="none"/><path d="M4 6h10v8z"/>';
  const { root, items } = JSON.parse(await treeOf(`<style>html,body{height:100%;margin:0} svg,input{display:block} input{box-sizing:border-box;width:200px;border:0;padding:0}</style>
    <svg width="24" height="24">${square}</svg><svg width="24" height="24" style="transform:rotate(180deg)">${square}</svg><svg width="24" height="24" style="transform:rotate(90deg)">${square}</svg>
    <input type="submit" value="Go"><input value="End" style="text-align:right">
    <div style="height:0;overflow:hidden">Closed</div><div style="position:absolute;width:1px;height:1px;overflow:hidden">Reader</div><div style="clip-path:inset(50%)">Clipped</div>
    <div style="width:50px;height:30px;overflow:hidden"><img width="80" height="60" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></div>
    <p style="margin:0;font:16px/40px Arial"><span id="cut" style="overflow:hidden">Inline</span></p>
    <details><summary>Open me</summary>Inside</details><div style="height:3000px"></div>`)) as Page;
  assert.deepEqual(items.filter(item => item.kind === 'image').map(({ box, ink }) => ink ? [ink[0] - box[0], ink[1] - box[1], ink[2], ink[3]] : box.slice(2)), [[4, 6, 10, 8], [10, 10, 10, 8], [10, 4, 8, 10], [50, 30]]);
  const texts = items.filter(item => item.kind === 'text');
  assert.deepEqual(texts.map(item => item.text), ['Go', 'End', 'Inline', 'Open me']);
  assert.ok(Math.abs(texts[2]!.box[3] - 40) < 1);
  assert.ok(Math.abs(texts[0]!.box[0] * 2 + texts[0]!.box[2] - 200) < 1);
  assert.ok(Math.abs(texts[1]!.box[0] + texts[1]!.box[2] - 200) < 1);
  assert.ok(root[3] > 3000);
  // A page that is not at its start is refused.
  await assert.rejects(treeOf('<div style="height:5000px"></div><script>scrollTo(0, 700)</script>'));
});

test('a text has the box of its lines, whatever the height of the font', { skip }, async () => {
  // With both 16 and 17 px, one leaves an odd rest around the font, and Chrome puts the larger half below. Far down the page,
  // the height that Chrome gives is less exact.
  const fonts = ['16px/16px Arial', '16px/17px Arial', '16px/22.4px Arial', '16px/40px Arial', '13px/20px Liberation Mono', '15px/20px Liberation Mono', '18px/17px Liberation Mono'];
  const html = [9, 20_000].map(top => `<div style="height:${top}px"></div>` + fonts.map(font => `<div style="width:60px;margin-bottom:7px;background:#eee;font:${font}">one two three</div>`).join('')).join('');
  for (const density of [1, 1.25, 1.5, 3]) {
    const { items } = JSON.parse(await treeOf(html, undefined, density)) as Page;
    const boxes = items.filter(item => item.kind === 'box'), texts = items.filter(item => item.kind === 'text');
    assert.equal(texts.length, 14);
    texts.forEach(({ box }, i) => {
      for (const side of [1, 3]) assert.ok(Math.abs(box[side]! - boxes[i]!.box[side]!) < 0.1, `${density}x, text ${i}: ${box} in ${boxes[i]!.box}`);
    });
  }
});

test('an icon of a sprite is what its symbol draws', { skip }, async () => {
  const P = '<path d="M4 6h10v8z"/>', square = 'M0 0h24v24H0z';
  const inkOf = async (...icons: string[]) => {
    const { items } = JSON.parse(await treeOf(`<style>body{margin:0} svg{display:block}</style>
      <svg style="display:none"><symbol id="x" viewBox="0 0 16 16"><path d="m12 4-8 8m0-8 8 8" fill="none" stroke="currentColor"/></symbol>
        <symbol id="own"><g fill="#000">${P}</g></symbol><symbol id="empty"><path d="${square}" fill="none"/></symbol><symbol id="around"><path d="${square}" fill="none"/>${P}</symbol>
        <symbol id="clear"><path d="${square}" opacity="0"/>${P}</symbol><symbol id="hidden"><path d="${square}" visibility="hidden"/>${P}</symbol>
        <symbol id="gone"><path d="${square}" display="none"/>${P}</symbol><symbol id="a b"><path d="${square}" fill="none"/>${P}</symbol>
        <symbol id="nested"><use href="#shape"/></symbol><defs><path id="shape" d="M4 6h10v8z"/></defs></svg>
      ${icons.map(icon => icon.startsWith('<div') ? icon : `<svg width="24" height="24"${icon.startsWith('<') ? '>' : ' '}${icon}</svg>`).join('\n')}`)) as Page;
    return items.filter(item => item.kind === 'image').map(({ box, ink }) => ink ? [ink[0] - box[0], ink[1] - box[1], ink[2], ink[3]].join(' ') : 'box');
  };
  const own = '4 6 10 8';
  assert.deepEqual(await inkOf('<use href="#x"/>', '<use xlink:href="#shape" x="2" y="3"/>', '<use href="#gone"/>',
    `<div><template shadowrootmode="open"><svg width="24" height="24"><symbol id="in">${P}</symbol><use href="#in"/></svg></template></div>`, 'fill="none"><use href="#x"/>', 'fill="none"><use href="#own"/>'), ['6 6 12 12', '6 9 10 8', own, own, '6 6 12 12', own]);
  // What the script cannot tell counts as the whole icon.
  assert.deepEqual(await inkOf(...['#missing', '#empty', '#around', '#clear', '#hidden', '#nested', '#a%20b', 'other.svg#x'].map(href => `<use href="${href}"/>`),
    `fill="none">${P}<use href="#shape"/>`), Array(9).fill('box'));
  // It does not take away the shapes that the icon has of its own.
  assert.deepEqual(await inkOf(...['<use href="#empty"/>', '<use/>', '<use style="display:none" href="#x"/>', '<use href="other.svg#x"/>',
    '<defs><g><use href="#around"/></g></defs>', '<mask><use href="#shape"/></mask>', '<g style="display:none"><use href="#x"/><path d="M0 0h3v3z"/></g>', `<path d="${square}" opacity="0"/>`].map(more => P + more)), Array(8).fill(own));
});
