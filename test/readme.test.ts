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
    const slugs = all(text, /^## .+$/gm).map(h => `#${h.slice(3).toLowerCase().replaceAll(' ', '-')}`);
    for (const [, target] of text.matchAll(/(?:href="|src="|\]\()([^")]+)/g)) {
      if (target!.startsWith('#')) assert.ok(slugs.includes(target!), `${file}: ${target}`);
      else if (!target!.startsWith('http')) assert.ok(existsSync(new URL(`../${target}`, import.meta.url)), `${file}: ${target}`);
    }
  }
});

