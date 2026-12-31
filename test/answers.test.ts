import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { answerKey, answersFolder, answersSize, clearAnswers, sweepAnswers } from '../src/answers.ts';
import { cacheCommand } from '../src/commands/cache.ts';
import { findNodes, listPages, readNode, readNodes, readStyleNodes } from '../src/engine.ts';

const dir = mkdtempSync(join(tmpdir(), 'underpeel-answers-'));
after(() => rmSync(dir, { recursive: true, force: true }));
process.env['XDG_CACHE_HOME'] = join(dir, 'cache');
delete process.env['UNDERPEEL_CUT'];

const fig = join(dir, 'a.fig'), calls = join(dir, 'calls'), engine = join(dir, 'engine');
/** A fake engine that counts its calls. `$2` is the .fig. */
function answers(script: string): void {
  writeFileSync(engine, `#!/bin/sh\necho x >> '${calls}'\n${script}\n`);
  chmodSync(engine, 0o755);
}
const called = (): number => existsSync(calls) ? readFileSync(calls, 'utf8').length / 2 : 0;
const files = (): string[] => existsSync(answersFolder()) ? readdirSync(answersFolder()) : [];
const DOCUMENT = `printf '{\\n"document":{"id":"%s","name":"%s","type":"FRAME"}}\\n' "$3" "$(cat "$2")"`;

beforeEach(() => {
  delete process.env['UNDERPEEL_CACHE'];
  process.env['UNDERPEEL_ENGINE'] = engine;
  rmSync(join(dir, 'cache'), { recursive: true, force: true });
  rmSync(calls, { force: true });
  writeFileSync(fig, 'one');
  answers(DOCUMENT);
});

test('the second read of a node does not call the engine, and gives the same', async () => {
  const first = await readNode(fig, '1:1');
  assert.deepEqual(await readNode(fig, '1:1'), first);
  assert.equal(called(), 1);
  await readNode(fig, '1:2');
  assert.equal(called(), 2);
});

test('only the person can read the answers', async () => {
  await readNode(fig, '1:1');
  assert.equal(statSync(answersFolder()).mode & 0o777, 0o700);
  assert.equal(statSync(join(answersFolder(), files()[0]!)).mode & 0o777, 0o600);
  chmodSync(answersFolder(), 0o755);
  await readNode(fig, '1:1');
  assert.equal(statSync(answersFolder()).mode & 0o777, 0o700);
});

test('a file that changed is read again, also with the same size and date', async () => {
  const { atime, mtime } = statSync(fig);
  assert.equal((await readNode(fig, '1:1')).name, 'one');
  writeFileSync(fig, 'two');
  utimesSync(fig, atime, mtime);
  assert.equal((await readNode(fig, '1:1')).name, 'two');
});

test('a file that changes during the read is not saved', async () => {
  answers(`${DOCUMENT}\nprintf ' more' >> "$2"`);
  await readNode(fig, '1:1');
  assert.deepEqual(files(), []);
});

test('another engine answers again', async () => {
  await readNode(fig, '1:1');
  answers(`${DOCUMENT} # new`);
  await readNode(fig, '1:1');
  assert.equal(called(), 2);
});

test('another version of underpeel asks again, because it can have another cut', () => {
  const key = (version?: string) => answerKey(engine, ['tree', fig], undefined, version);
  assert.equal(key(), key());
  assert.notEqual(key(), key('9.9.9'));
});

test('an error, a bad answer and a search that ran out of time are not saved', async () => {
  answers('echo "figlens: no" >&2; exit 1');
  await assert.rejects(readNode(fig, '1:1'));
  answers(`echo '{"nodeId":"1:1","error":"out of memory"}'`);
  await assert.rejects(readNodes(fig, ['1:1']));
  answers(`echo '{"document":'`);
  await assert.rejects(readNode(fig, '1:1'));
  answers(`echo '{"results":[],"coverage":{"complete":false,"limits":{"deadlineMs":15000},"reasons":[{"code":"deadline"}]}}'`);
  await findNodes(fig, 'x', 5);
  assert.deepEqual(files(), []);
  answers(`echo '{"results":[],"coverage":{"complete":true,"limits":{"deadlineMs":15000}}}'`);
  await findNodes(fig, 'x', 5);
  assert.equal(files().length, 1);
});

test('the answers by line and the list of pages are saved too', async () => {
  answers(`case "$1" in nodes) printf '{"document":{"id":"1:1"}}\\n{"document":{"id":"1:2"}}\\n' ;; *) echo '{"children":[]}' ;; esac`);
  for (let i = 0; i < 2; i++) {
    assert.equal((await readNodes(fig, ['1:1', '1:2'])).length, 2);
    assert.deepEqual(await listPages(fig), []);
  }
  assert.equal(called(), 2);
});

test('a style that the file does not have is saved as such', async () => {
  answers(`echo '{"nodeId":"9:9","error":"node 9:9 not found; list ids"}'`);
  for (let i = 0; i < 2; i++) assert.deepEqual(await readStyleNodes(fig, ['9:9']), { '9:9': null });
  assert.equal(called(), 1);
});

test('a damaged answer is read again and replaced', async () => {
  await readNode(fig, '1:1');
  const path = join(answersFolder(), files()[0]!);
  truncateSync(path, 20);
  assert.equal((await readNode(fig, '1:1')).name, 'one');
  await readNode(fig, '1:1');
  assert.equal(called(), 2);
});

test('UNDERPEEL_CACHE=off and UNDERPEEL_CUT=off neither read nor write answers', async () => {
  process.env['UNDERPEEL_CACHE'] = 'off';
  await readNode(fig, '1:1');
  delete process.env['UNDERPEEL_CACHE'];
  process.env['UNDERPEEL_CUT'] = 'off';
  await readNode(fig, '1:1').finally(() => { delete process.env['UNDERPEEL_CUT']; });
  assert.deepEqual([called(), files()], [2, []]);
  process.env['UNDERPEEL_CACHE'] = 'no';
  await assert.rejects(readNode(fig, '1:1'), /UNDERPEEL_CACHE takes only "off", not "no"/);
});

test('a folder that is a link is not used, and a disk that refuses does not stop the command', async () => {
  const other = join(dir, 'other');
  mkdirSync(other, { recursive: true });
  mkdirSync(join(dir, 'cache', 'underpeel'), { recursive: true });
  symlinkSync(other, answersFolder());
  await readNode(fig, '1:1');
  assert.deepEqual(readdirSync(other), []);
  rmSync(answersFolder());
  writeFileSync(answersFolder(), '');
  assert.equal((await readNode(fig, '1:1')).name, 'one');
  rmSync(answersFolder());
  const args = ['nodes', fig, '1:1'];
  mkdirSync(join(answersFolder(), `${answerKey(engine, args, ['1:1'])}.gz`), { recursive: true });
  mkdirSync(join(answersFolder(), `${answerKey(engine, args, ['1:1'])}.gz.${process.pid}`));
  assert.equal((await readNode(fig, '1:1')).name, 'one');
});

test('the oldest answers leave first, and other files stay', async () => {
  for (const id of ['1:1', '1:2', '1:3']) await readNode(fig, id);
  const [a, b, c] = files().map(name => join(answersFolder(), name)) as [string, string, string];
  const foreign = join(answersFolder(), 'notes.txt'), now = Date.now();
  writeFileSync(foreign, 'mine');
  utimesSync(a, new Date(now), new Date(now - 8 * 86_400_000));
  utimesSync(b, new Date(now), new Date(now - 2000));
  sweepAnswers();
  assert.deepEqual([a, b, c].map(existsSync), [false, true, true]);
  sweepAnswers(statSync(c).size);
  assert.deepEqual([b, c, foreign].map(existsSync), [false, true, true]);
  assert.equal(clearAnswers().count, 1);
  assert.deepEqual([answersSize().count, existsSync(foreign)], [0, true]);
});

test('underpeel cache says what is saved, and removes it', async () => {
  await readNode(fig, '1:1');
  assert.match(await cacheCommand.run([]), /answers: 1 saved answer, 0\.0 MB\nlimit: 200 MB, and 7 days without use/);
  assert.equal(await cacheCommand.run(['--clear']), 'removed 1 saved answer, 0.0 MB');
  process.env['UNDERPEEL_CACHE'] = 'off';
  assert.match(await cacheCommand.run([]), /0 saved answers, 0\.0 MB, off by UNDERPEEL_CACHE/);
  await assert.rejects(cacheCommand.run(['clear']), /cache takes only --clear/);
});
