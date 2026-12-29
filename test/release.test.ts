import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { addSection, nextVersion, notesOf, sectionOf } from '../scripts/release.ts';

test('the next version follows the titles', () => {
  assert.equal(nextVersion('0.1.1', ['fix: a (#1)', 'docs: b (#2)']), '0.1.2');
  assert.equal(nextVersion('0.1.1', ['fix: a (#1)', 'feat(find): b (#2)']), '0.2.0');
  assert.equal(nextVersion('0.1.1', ['fix!: a (#1)']), '0.2.0');
  assert.equal(nextVersion('1.4.2', ['feat: a (#1)']), '1.5.0');
  assert.equal(nextVersion('1.4.2', ['refactor(mcp)!: a (#1)']), '2.0.0');
});

test('the notes have only what a person who uses underpeel sees', () => {
  const section = sectionOf('0.2.0', '2027-01-02', ['feat: list the tokens (#40)', 'ci: faster (#41)', 'fix!: say the page (#42)', 'not a title']);
  assert.equal(section, '## 0.2.0 (2027-01-02)\n\n**New**\n- List the tokens (#40)\n\n**Fixed**\n- **Breaking:** Say the page (#42)\n');
  assert.match(sectionOf('0.2.1', '2027-01-02', ['ci: faster (#41)']), /Internal changes only\.\n$/);
});

test('a new section comes first, and the notes of a version are only its own', () => {
  const old = '# Changelog\n\nText.\n\n## 0.1.1 (2026-12-28)\n\nOld.\n';
  const both = addSection(old, '## 0.1.10 (2027-01-02)\n\nNew.\n');
  assert.equal(both, '# Changelog\n\nText.\n\n## 0.1.10 (2027-01-02)\n\nNew.\n\n## 0.1.1 (2026-12-28)\n\nOld.\n');
  assert.equal(notesOf(both, '0.1.10'), 'New.');
  assert.equal(notesOf(both, '0.1.1'), 'Old.');
  assert.equal(notesOf(addSection('# Changelog\n', '## 0.1.0 (2026-12-28)\n\nFirst.\n'), '0.1.0'), 'First.');
  assert.throws(() => notesOf(both, '0.1.2'), /no notes for 0\.1\.2/);
});

test('the version of package.json has notes', () => {
  const read = (file: string): string => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  assert.ok(notesOf(read('CHANGELOG.md'), (JSON.parse(read('package.json')) as { version: string }).version));
});
