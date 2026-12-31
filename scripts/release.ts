/**
 * Opens the pull request of a new version. Merging it starts the release workflow, which publishes after an approval.
 *
 *   npm run release                    the next version, from the merged pull requests
 *   npm run release -- 0.2.0           that version
 *   npm run release -- --dry-run       only shows the version and its notes
 *   node scripts/release.ts --notes 0.2.0   prints the notes of a version, for the workflow
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const VERSION = /^\d+\.\d+\.\d+$/;
const TITLE = /^(\w+)(?:\([^)]*\))?(!)?: (.+)$/;

const numbersOf = (version: string) => version.split('.').map(Number) as [number, number, number];

/** Before 1.0.0, a feature or a change that breaks something raises the second number. */
export function nextVersion(published: string, titles: string[], current = published): string {
  const [major, minor, patch] = numbersOf(published);
  const kinds = titles.map(title => TITLE.exec(title));
  const breaks = kinds.some(kind => kind?.[2]), adds = kinds.some(kind => kind?.[1] === 'feat');
  const next = breaks && major > 0 ? `${major + 1}.0.0` : breaks || adds ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;
  // `current` never became a release: its number is not used again.
  const [a, b, c] = numbersOf(current), [x, y, z] = numbersOf(next);
  return (x - a || y - b || z - c) > 0 ? next : `${a}.${b}.${c + 1}`;
}

const HEADINGS: [string, string][] = [['!', 'Breaking'], ['feat', 'New'], ['fix', 'Fixed'], ['perf', 'Faster'], ['', 'Changed']];

/** The `Release note:` paragraph of a pull request, in one line. A heading or a block of code ends it too. */
export const releaseNote = (body: string): string | undefined =>
  /^(?:\*\*)?Release note:(?:\*\*)?[ \t]*(\S.*(?:\r?\n(?!\s*$|#|```).+)*)/im.exec(body)?.[1]!.replace(/\s+/g, ' ').trim();

/** The section of a version. Only what changes for a person who uses underpeel has a line. A note takes the place of its title. */
export function sectionOf(version: string, date: string, titles: string[], notes = new Map<string, string>()): string {
  const parts = HEADINGS.flatMap(([kind, heading]) => {
    const lines = titles.flatMap(title => {
      const [, type, breaks, text] = TITLE.exec(title) ?? [];
      const number = / \(#(\d+)\)$/.exec(title)?.[1], note = number && notes.get(number);
      const known = HEADINGS.some(([name]) => name === (breaks ?? type));
      if (known ? (breaks ?? type) !== kind : kind || !note) return [];
      const line = note ? `${note.replace(/\.$/, '')} (#${number})` : text!;
      return [`- ${line.charAt(0).toUpperCase()}${line.slice(1)}`];
    });
    return lines.length ? [`**${heading}**\n${lines.join('\n')}`] : [];
  });
  return `## ${version} (${date})\n\n${parts.join('\n\n') || 'Internal changes only.'}\n`;
}

/** The new section goes before the published one. It replaces the sections of versions that never became a release. */
export function addSection(changelog: string, section: string, published: string): string {
  const first = changelog.search(/^## /m), kept = changelog.indexOf(`\n## ${published} `) + 1;
  if (!kept) throw new Error(`CHANGELOG.md has no notes for ${published}`);
  return `${changelog.slice(0, first)}${section}\n${changelog.slice(kept)}`;
}

export function notesOf(changelog: string, version: string): string {
  const [, ...sections] = changelog.split(/^## /m);
  const found = sections.find(section => section.startsWith(`${version} `));
  const notes = found?.slice(found.indexOf('\n')).trim();
  if (!notes) throw new Error(`CHANGELOG.md has no notes for ${version}`);
  return notes;
}

const run = (command: string, ...args: string[]): string => execFileSync(command, args, { encoding: 'utf8' }).trim();

function main(args: string[]): void {
  if (args[0] === '--notes') {
    console.log(notesOf(readFileSync('CHANGELOG.md', 'utf8'), args[1] ?? ''));
    return;
  }
  const dry = args.includes('--dry-run');
  const [asked, ...rest] = args.filter(arg => arg !== '--dry-run');
  if (rest.length || (asked !== undefined && !VERSION.test(asked))) throw new Error('usage: npm run release -- [X.Y.Z] [--dry-run]');
  if (!dry && run('git', 'status', '--porcelain')) throw new Error('there are changes without a commit');
  run('git', 'fetch', '--quiet', '--tags', 'origin', 'main');
  const { version: current } = JSON.parse(run('git', 'show', 'origin/main:package.json')) as { version: string };
  const published = run('git', 'describe', '--tags', '--abbrev=0', '--match', 'v*', 'origin/main').slice(1);
  const titles = run('git', 'log', '--format=%s', `v${published}..origin/main`).split('\n').filter(Boolean);
  if (!titles.length) throw new Error(`nothing new after ${published}`);
  const version = asked ?? nextVersion(published, titles, current);
  const merged = JSON.parse(run('gh', 'pr', 'list', '--state', 'merged', '--base', 'main', '--limit', '200', '--json', 'number,body')) as { number: number; body: string }[];
  const notes = new Map<string, string>();
  for (const { number, body } of merged) {
    const note = releaseNote(body);
    if (note) notes.set(`${number}`, note);
    else if (/release note:/i.test(body) && titles.some(title => title.endsWith(` (#${number})`))) console.error(`warning: the release note of #${number} was not read`);
  }
  const section = sectionOf(version, new Date().toISOString().slice(0, 10), titles, notes);
  console.log(section);
  if (dry) return;
  const branch = `chore/version-${version}`;
  run('git', 'switch', '--quiet', '--create', branch, 'origin/main');
  run('npm', 'version', version, '--no-git-tag-version');
  writeFileSync('CHANGELOG.md', addSection(readFileSync('CHANGELOG.md', 'utf8'), section, published));
  for (const file of ['docs/guide/install.md', 'docs/guide/install_pt.md']) {
    writeFileSync(file, readFileSync(file, 'utf8').replaceAll(`UNDERPEEL_VERSION=${current} `, `UNDERPEEL_VERSION=${version} `));
  }
  run('git', 'commit', '--quiet', '--all', '--message', `chore: prepare version ${version}`);
  run('git', 'push', '--quiet', '--set-upstream', 'origin', branch);
  console.log(run('gh', 'pr', 'create', '--title', `chore: prepare version ${version}`, '--body',
    `${section}\nThese notes come from CHANGELOG.md: edit them there. Merging this pull request builds and tests the packages. `
    + 'The release then waits for an approval.'));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`release: ${(error as Error).message}`);
    process.exitCode = 1;
  }
}
