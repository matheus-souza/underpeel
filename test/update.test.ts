import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, afterEach, test, type TestContext } from 'node:test';
import { update, updateCommand } from '../src/commands/update.ts';

const dir = realpathSync(mkdtempSync(join(tmpdir(), 'underpeel-update-test-')));
const inherited = { ...process.env };
after(() => rmSync(dir, { recursive: true, force: true }));
afterEach(() => {
  for (const key of Object.keys(process.env)) if (!(key in inherited)) delete process.env[key];
  Object.assign(process.env, inherited);
});

function put(path: string, content: string, mode = 0o644): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  chmodSync(path, mode);
  return path;
}
/** A program of underpeel that writes its arguments, and answers as `init`. */
const program = (log: string, answer: string) => `#!/bin/sh\necho "$@" >>'${log}'\n${answer}\n`;

/** A home with version 1.0.0 of the installer, whose installer runs `body`. */
function packaged(name: string, body: string, answer = 'echo "updated x"; echo "other line"') {
  const home = join(dir, name), share = join(home, '.local/share/underpeel'), log = join(home, 'log');
  for (const version of ['1.0.0', '2.0.0']) {
    put(join(share, version, '.underpeel-install'), '');
    put(join(share, version, 'bin/underpeel'), program(log, answer), 0o755);
  }
  const link = join(home, '.local/bin/underpeel');
  mkdirSync(dirname(link), { recursive: true });
  symlinkSync(join(share, '1.0.0/bin/underpeel'), link);
  put(join(share, '1.0.0/app/install.sh'), `echo "mode $UNDERPEEL_UPDATE" >>'${log}'\n${body.replaceAll('LINK', `'${link}'`).replaceAll('SHARE', `'${share}'`)}\n`);
  return { home, root: join(share, '1.0.0/app/'), said: () => readFileSync(log, 'utf8') };
}
const SWITCH = 'ln -sfn SHARE/2.0.0/bin/underpeel LINK';
const skill = (home: string, agent: string) => put(join(home, agent, 'skills/underpeel/SKILL.md'), 'x');

test('a package runs its installer, then the new version updates the skills that are there', async () => {
  const one = packaged('one', SWITCH);
  skill(one.home, '.claude');
  skill(one.home, '.kiro');
  mkdirSync(join(one.home, '.copilot'));
  assert.equal(await update(one), 'updated x\nunderpeel: 1.0.0 -> 2.0.0. Restart your agent if it uses underpeel by MCP');
  assert.equal(one.said(), 'mode yes\ninit -g --agent claude --agent kiro\n');
});

test('--check, the same version, and a home without a skill change nothing', async () => {
  const same = packaged('same', 'true');
  assert.equal(await update({ ...same, check: true }), '');
  assert.equal(await update(same), '');
  assert.equal(same.said(), 'mode check\nmode yes\n');
});

test('without the link of the command, the installer creates it again', async () => {
  const lost = packaged('lost', SWITCH);
  rmSync(join(lost.home, '.local/bin/underpeel'));
  assert.match(await update(lost), /^underpeel: no version -> 2\.0\.0/);
});

test('a failed installer and a failed init are said', async () => {
  const stopped = packaged('stopped', 'exit 1');
  skill(stopped.home, '.claude');
  await assert.rejects(update(stopped), /^Error: the installer stopped: see its message above/);
  assert.equal(stopped.said(), 'mode yes\n');
  const broken = packaged('broken', SWITCH, 'echo "bad thing" >&2; exit 1');
  skill(broken.home, '.claude');
  assert.match(await update(broken), /^The skill was not updated\. Run: underpeel init -g\nbad thing\nunderpeel: 1\.0\.0 -> 2\.0\.0/);
});

/** An npm that has `latest`, and a global folder with version 1.0.0. */
function npm(t: TestContext, name: string, latest: string) {
  const home = join(dir, name), modules = join(home, 'lib/node_modules'), root = join(modules, 'underpeel');
  const manifest = put(join(root, 'package.json'), '{"version":"1.0.0"}');
  put(join(root, 'dist/cli.js'), 'console.log("skipped y: changed by you")');
  put(join(home, 'tools/npm'), `#!/bin/sh
case $1 in
  root) echo '${modules}' ;;
  view) [ '${latest}' ] || { echo E404 >&2; exit 1; }; echo '${latest}' ;;
  install) [ '${latest}' ] || exit 1; echo "$3" >'${home}/asked'; echo '{"version":"${latest}"}' >'${manifest}' ;;
esac
`, 0o755);
  process.env['PATH'] = `${join(home, 'tools')}:${inherited['PATH']}`;
  const printed: string[] = [];
  t.mock.method(console, 'log', (line: string) => { printed.push(line); });
  return { home, root, printed, asked: () => readFileSync(join(home, 'asked'), 'utf8').trim() };
}

test('a global installation of npm is updated by npm', async t => {
  const one = npm(t, 'npm', '1.1.0');
  skill(one.home, '.claude');
  await update({ ...one, check: true });
  assert.deepEqual(one.printed, ['underpeel: 1.1.0 is available, and 1.0.0 is installed. Run: underpeel update']);
  assert.equal(await update(one), 'skipped y: changed by you\nunderpeel: 1.0.0 -> 1.1.0. Restart your agent if it uses underpeel by MCP');
  assert.equal(one.asked(), 'underpeel@latest');
  await update({ ...one, check: true });
  assert.equal(one.printed[1], 'underpeel: 1.1.0 is installed already');
  process.env['UNDERPEEL_VERSION'] = 'v1.0.0';
  await update(one);
  assert.equal(one.asked(), 'underpeel@1.0.0');
  process.env['UNDERPEEL_VERSION'] = 'npm:other';
  await assert.rejects(update(one), /UNDERPEEL_VERSION is not a version: npm:other/);
  assert.equal(one.asked(), 'underpeel@1.0.0');
});

test('a failure of npm is said', async t => {
  const none = npm(t, 'none', '');
  await assert.rejects(update({ ...none, check: true }), /npm gives no version of underpeel\.\nE404/);
  await assert.rejects(update(none), /^Error: npm stopped/);
  process.env['PATH'] = join(dir, 'empty');
  await assert.rejects(update(none), /^Error: npm is not in PATH/);
});

test('a copy that update cannot change says what to do', async t => {
  const { home } = npm(t, 'other', '1.1.0');
  await assert.rejects(updateCommand.run([]), /runs from the code. Run `git pull`/);
  await assert.rejects(updateCommand.run(['1.2.3']), /UNDERPEEL_VERSION=0\.1\.0 underpeel update/);
  await assert.rejects(update({ root: dir, home: 'x' }), /set HOME/);
  const local = join(dir, 'project/node_modules/underpeel');
  put(join(local, 'package.json'), '{}');
  await assert.rejects(update({ root: local, home }), /not a global installation of this npm/);
  await assert.rejects(update({ root: packaged('ana', 'true').root, home }), /with the user that installed it/);
});
