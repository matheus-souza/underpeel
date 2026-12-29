/**
 * Opens the pull request of a new version. Merging it starts the release workflow, which publishes after an approval.
 *
 *   npm run release                    the next version, from the titles of the merged pull requests
 *   npm run release -- 0.2.0           that version
 *   npm run release -- --dry-run       only shows the version and its notes
 *   node scripts/release.ts --notes 0.2.0   prints the notes of a version, for the workflow
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const VERSION = /^\d+\.\d+\.\d+$/;
const TITLE = /^(\w+)(?:\([^)]*\))?(!)?: (.+)$/;

/** Before 1.0.0, a feature or a change that breaks something raises the second number. */
export function nextVersion(current: string, titles: string[]): string {
  const [major, minor, patch] = current.split('.').map(Number) as [number, number, number];
  const kinds = titles.map(title => TITLE.exec(title));
  const breaks = kinds.some(kind => kind?.[2]), adds = kinds.some(kind => kind?.[1] === 'feat');
  if (breaks && major > 0) return `${major + 1}.0.0`;
  return breaks || adds ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;
}

const HEADINGS: [string, string][] = [['feat', 'New'], ['fix', 'Fixed'], ['perf', 'Faster']];

/** The section of a version. Only what changes for a person who uses underpeel has a line. */
export function sectionOf(version: string, date: string, titles: string[]): string {
  const parts = HEADINGS.flatMap(([kind, heading]) => {
    const lines = titles.flatMap(title => {
      const [, type, breaks, text] = TITLE.exec(title) ?? [];
      return type === kind ? [`- ${breaks ? '**Breaking:** ' : ''}${text!.charAt(0).toUpperCase()}${text!.slice(1)}`] : [];
    });
    return lines.length ? [`**${heading}**\n${lines.join('\n')}`] : [];
  });
  return `## ${version} (${date})\n\n${parts.join('\n\n') || 'Internal changes only.'}\n`;
}

/** The new section goes before the newest one. */
export function addSection(changelog: string, section: string): string {
  const at = changelog.search(/^## /m);
  return at < 0 ? `${changelog.trimEnd()}\n\n${section}` : `${changelog.slice(0, at)}${section}\n${changelog.slice(at)}`;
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
  const changelog = readFileSync('CHANGELOG.md', 'utf8');
  if (args[0] === '--notes') {
    console.log(notesOf(changelog, args[1] ?? ''));
    return;
  }
  const dry = args.includes('--dry-run');
  const [asked, ...rest] = args.filter(arg => arg !== '--dry-run');
  if (rest.length || (asked !== undefined && !VERSION.test(asked))) throw new Error('usage: npm run release -- [X.Y.Z] [--dry-run]');
  if (!dry && run('git', 'status', '--porcelain')) throw new Error('there are changes without a commit');
  run('git', 'fetch', '--quiet', '--tags', 'origin', 'main');
  const { version: current } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
  const titles = run('git', 'log', '--format=%s', `v${current}..origin/main`).split('\n').filter(Boolean);
  if (!titles.length) throw new Error(`nothing new after ${current}`);
  const version = asked ?? nextVersion(current, titles);
  const section = sectionOf(version, new Date().toISOString().slice(0, 10), titles);
  console.log(section);
  if (dry) return;
  const branch = `chore/version-${version}`;
  run('git', 'switch', '--quiet', '--create', branch, 'origin/main');
  run('npm', 'version', version, '--no-git-tag-version');
  writeFileSync('CHANGELOG.md', addSection(readFileSync('CHANGELOG.md', 'utf8'), section));
  for (const file of ['README.md', 'README_pt.md']) {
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
