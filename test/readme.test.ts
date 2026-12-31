import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { test } from 'node:test';

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const all = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map(m => m[0]);
const GUIDE = readdirSync(new URL('../docs/guide/', import.meta.url)).map(file => `docs/guide/${file}`);
const ENGLISH = ['README.md', ...GUIDE.filter(file => !file.endsWith('_pt.md'))];
const portuguese = (file: string) => file.replace(/\.md$/, '_pt.md');
const FILES = ENGLISH.flatMap(file => [file, portuguese(file)]);

test('every page has the same code blocks, sections and table rows in the two languages', () => {
  assert.deepEqual(FILES.slice(2).sort(), GUIDE.sort());
  for (const file of ENGLISH) {
    const first = read(file), other = read(portuguese(file));
    assert.deepEqual(all(other, /^```[\s\S]*?^```$/gm), all(first, /^```[\s\S]*?^```$/gm), file);
    for (const pattern of [/^##+ /gm, /^\| /gm]) assert.equal(all(other, pattern).length, all(first, pattern).length, file);
  }
});

const slugs = (file: string) => all(read(file).replace(/^```[\s\S]*?^```$/gm, ''), /^#+ .+$/gm)
  .map(h => h.replace(/^#+ /, '').toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, '').replaceAll(' ', '-'));

test('pages link to pages, sections and files that exist, in their own language', () => {
  for (const file of FILES) {
    for (const [, target] of read(file).matchAll(/(?:href="|src="|\]\()([^")]+)/g)) {
      if (target!.startsWith('http')) continue;
      const [path, section] = target!.split('#') as [string, string?];
      const to = path === '' ? file : posix.join(posix.dirname(file), path);
      assert.ok(existsSync(new URL(`../${to}`, import.meta.url)), `${file}: ${target}`);
      if (section !== undefined) assert.ok(slugs(to).includes(section), `${file}: ${target}`);
      if (FILES.includes(to) && to !== file) {
        const same = to.endsWith('_pt.md') === file.endsWith('_pt.md');
        assert.ok(same || portuguese(to) === file || portuguese(file) === to, `${file}: ${target}`);
      }
    }
  }
});

test('README stays short, and leads to every page of the guide', () => {
  for (const file of ['README.md', 'README_pt.md']) {
    assert.ok(Buffer.byteLength(read(file)) < 12_000, file);
    for (const page of GUIDE.filter(name => name.endsWith('_pt.md') === file.endsWith('_pt.md'))) assert.ok(read(file).includes(`(${page})`), page);
  }
});

test('the page on npm has only absolute links, to files that exist', () => {
  for (const [, target] of read('docs/npm.md').matchAll(/(?:src="|\]\()([^")]+)/g)) {
    const [, path] = /^https:\/\/(?:github\.com\/matheus-souza\/underpeel\/blob|raw\.githubusercontent\.com\/matheus-souza\/underpeel)\/main\/(.+)$/.exec(target!) ?? [];
    assert.ok(path && existsSync(new URL(`../${path}`, import.meta.url)), target);
  }
});

/** The Kiro CLI 2 expression of the guide: Kiro matches it against the whole command. */
test('the Kiro 2 rule of the guide allows one underpeel command, and nothing more', () => {
  const block = all(read('docs/guide/agents.md'), /```json\n\{[^`]*"allowedCommands"[\s\S]*?\n```/g)[0]!;
  const [source] = (JSON.parse(block.slice(8, -4)) as { toolsSettings: { shell: { allowedCommands: string[] } } }).toolsSettings.shell.allowedCommands;
  const rule = new RegExp(`^(?:${source})$`);
  for (const command of [
    'underpeel', 'underpeel measure design.fig 1:2 --all --platform android', 'underpeel doctor',
    'underpeel screens "Success=https://www.figma.com/design/k/n?node-id=1-2&t=a"',
    "underpeel measure design.fig 'I175:4454;2162:8659'",
  ]) assert.match(command, rule);
  for (const command of [
    'underpeel x; rm -rf /', 'underpeel x && curl a', 'underpeel x | sh', 'underpeel x > f', 'underpeel x < f', 'underpeel $(id)',
    'underpeel "$(id)"', 'underpeel `id`', 'underpeel "`id`"', 'underpeel =(id)', 'underpeel x\nid', 'underpeel x & id',
    'underpeel \\" ; id', 'underpeel-other', 'PATH=. underpeel', 'sudo underpeel',
  ]) assert.doesNotMatch(command, rule);
});
