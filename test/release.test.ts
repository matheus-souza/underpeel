import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { addSection, nextVersion, notesOf, releaseNote, sectionOf } from '../scripts/release.ts';

test('the next version follows the titles', () => {
  assert.equal(nextVersion('0.1.1', ['fix: a (#1)', 'docs: b (#2)']), '0.1.2');
  assert.equal(nextVersion('0.1.1', ['fix: a (#1)', 'feat(find): b (#2)']), '0.2.0');
  assert.equal(nextVersion('0.1.1', ['fix!: a (#1)']), '0.2.0');
  assert.equal(nextVersion('1.4.2', ['feat: a (#1)']), '1.5.0');
  assert.equal(nextVersion('1.4.2', ['refactor(mcp)!: a (#1)']), '2.0.0');
});

test('a number that never became a release is not used again', () => {
  assert.equal(nextVersion('0.1.1', ['fix: a (#1)'], '0.1.2'), '0.1.3');
  assert.equal(nextVersion('0.1.1', ['feat: a (#1)'], '0.2.0'), '0.2.1');
  assert.equal(nextVersion('0.1.1', ['feat: a (#1)'], '0.1.2'), '0.2.0');
  assert.equal(nextVersion('0.1.9', ['fix: a (#1)'], '0.1.10'), '0.1.11');
  const failed = '# Changelog\n\n## 0.1.2 (2027-01-01)\n\nLost.\n\n## 0.1.1 (2026-12-28)\n\nOld.\n';
  assert.equal(addSection(failed, '## 0.1.3 (2027-01-02)\n\nNew.\n', '0.1.1'), '# Changelog\n\n## 0.1.3 (2027-01-02)\n\nNew.\n\n## 0.1.1 (2026-12-28)\n\nOld.\n');
});

test('the notes have only what a person who uses underpeel sees', () => {
  const section = sectionOf('0.2.0', '2027-01-02', ['feat: list the tokens (#40)', 'ci: faster (#41)', 'fix: say the page (#42)', 'refactor!: drop a flag (#43)', 'not a title']);
  assert.equal(section, '## 0.2.0 (2027-01-02)\n\n**Breaking**\n- Drop a flag (#43)\n\n**New**\n- List the tokens (#40)\n\n**Fixed**\n- Say the page (#42)\n');
  assert.match(sectionOf('0.2.1', '2027-01-02', ['ci: faster (#41)']), /Internal changes only\.\n$/);
});

test('the release note of a pull request takes the place of its title', () => {
  const notes = new Map([['40', '`tokens` lists the variables.'], ['41', 'Read files with a new engine'], ['99', 'Not in this version']]);
  const section = sectionOf('0.2.0', '2027-01-02', ['feat: list the tokens (#40)', 'build: engine 2 (#41)', 'ci: faster (#43)', 'fix: say the page (#42)', 'not a title (#98)'], notes);
  assert.equal(section, '## 0.2.0 (2027-01-02)\n\n**New**\n- `tokens` lists the variables (#40)\n\n**Fixed**\n- Say the page (#42)\n\n**Changed**\n- Read files with a new engine (#41)\n');
});

test('a release note is one paragraph that starts a line', () => {
  assert.equal(releaseNote('Text.\r\n\r\nRelease note: `find` says\r\nwhat failed.\r\n\r\nMore.'), '`find` says what failed.');
  assert.equal(releaseNote('Release note: one line'), 'one line');
  assert.equal(releaseNote('**Release note:** in bold\n## Verification'), 'in bold');
  assert.equal(releaseNote('release note: a\n```\ncode\n```'), 'a');
  assert.equal(releaseNote('Release note:\n\n## Verification'), undefined);
  assert.equal(releaseNote('See the Release note: of 0.1.1'), undefined);
  assert.equal(releaseNote(''), undefined);
});

test('a new section comes first, and the notes of a version are only its own', () => {
  const old = '# Changelog\n\nText.\n\n## 0.1.1 (2026-12-28)\n\nOld.\n';
  const both = addSection(old, '## 0.1.10 (2027-01-02)\n\nNew.\n', '0.1.1');
  assert.equal(both, '# Changelog\n\nText.\n\n## 0.1.10 (2027-01-02)\n\nNew.\n\n## 0.1.1 (2026-12-28)\n\nOld.\n');
  assert.equal(notesOf(both, '0.1.10'), 'New.');
  assert.equal(notesOf(both, '0.1.1'), 'Old.');
  assert.throws(() => addSection(old, 'x', '0.1'), /no notes for 0\.1$/);
  assert.throws(() => notesOf(both, '0.1.2'), /no notes for 0\.1\.2/);
});

test('the version of package.json has notes', () => {
  const read = (file: string): string => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  assert.ok(notesOf(read('CHANGELOG.md'), (JSON.parse(read('package.json')) as { version: string }).version));
});
