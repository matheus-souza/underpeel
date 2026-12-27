import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const FILES = ['README.md', 'README_pt.md'];
const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const all = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map(m => m[0]);

test('every README has the same code blocks, sections and table rows', () => {
  const [first, ...others] = FILES.map(read);
  for (const other of others) {
    assert.deepEqual(all(other, /^```[\s\S]*?^```$/gm), all(first!, /^```[\s\S]*?^```$/gm));
    for (const pattern of [/^## /gm, /^\| /gm]) assert.equal(all(other, pattern).length, all(first!, pattern).length);
  }
});

test('README links to sections and files that exist', () => {
  for (const file of FILES) {
    const text = read(file);
    const slugs = all(text, /^##+ .+$/gm).map(h => `#${h.replace(/^#+ /, '').toLowerCase().replaceAll(' ', '-')}`);
    for (const [, target] of text.matchAll(/(?:href="|src="|\]\()([^")]+)/g)) {
      if (target!.startsWith('#')) assert.ok(slugs.includes(target!), `${file}: ${target}`);
      else if (!target!.startsWith('http')) assert.ok(existsSync(new URL(`../${target}`, import.meta.url)), `${file}: ${target}`);
    }
  }
});


/** The Kiro CLI 2 expression of the README: Kiro matches it against the whole command. */
test('the Kiro 2 rule of the README allows one underpeel command, and nothing more', () => {
  const block = all(read('README.md'), /```json\n\{[^`]*"allowedCommands"[\s\S]*?\n```/g)[0]!;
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
