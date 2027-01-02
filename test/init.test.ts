import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { promisify } from 'node:util';
import { init, type InitOptions } from '../src/commands/init.ts';

// Every test uses its own temporary home and project. Nothing touches the real agent folders.
const root = mkdtempSync(join(tmpdir(), 'underpeel-init-'));
after(() => rmSync(root, { recursive: true, force: true }));
const SKILL = readFileSync(new URL('../skills/underpeel/SKILL.md', import.meta.url), 'utf8');
const CLI = resolve('src/cli.ts');
const run = promisify(execFile);
const PATH = 'skills/underpeel/SKILL.md';

/** A temporary home with the folders of these agents, and an empty project. */
function setup(...present: string[]): { home: string; cwd: string } {
  const dir = mkdtempSync(join(root, 'case-'));
  const home = join(dir, 'home'), cwd = join(dir, 'project');
  for (const path of [home, cwd]) mkdirSync(path);
  for (const agent of present) mkdirSync(join(home, `.${agent}`));
  return { home, cwd };
}

const files = (dir: string): string[] =>
  (readdirSync(dir, { recursive: true }) as string[]).filter(p => p.endsWith('SKILL.md')).sort();
const install = (at: { home: string; cwd: string }, options: InitOptions = {}) => init(options, at.home, at.cwd);
const marked = (body: string): string => `${body}<!-- underpeel:sha256=${createHash('sha256').update(body).digest('hex')} -->\n`;

test('the skill is a short Agent Skills file that the package ships', () => {
  const [, frontmatter] = /^---\n([\s\S]*?)\n---\n/.exec(SKILL) ?? [];
  assert.match(frontmatter!, /^name: underpeel$/m);
  const description = /^description: (.+)$/m.exec(frontmatter!)![1]!;
  assert.ok(description.length <= 1024);
  // A colon and a space would end a plain YAML value.
  assert.doesNotMatch(description, /: | #/);
  assert.ok(SKILL.split('\n').length < 60);
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { files: string[] };
  assert.ok(pkg.files.includes('skills'));
});

test('each agent has its folder, in the project and with -g', async () => {
  const cases: [string, string, string][] = [['claude', '.claude', '.claude'], ['copilot', '.github', '.copilot'], ['kiro', '.kiro', '.kiro'],
    ['codex', '.agents', '.agents'], ['antigravity', '.agents', '.agents']];
  for (const [agent, project, user] of cases) {
    const at = setup();
    const local = await install(at, { agents: [agent] });
    assert.deepEqual(files(at.cwd), [`${project}/${PATH}`]);
    assert.deepEqual(files(at.home), []);
    assert.match(local.text, new RegExp(`^installed ${project.replace('.', '\\.')}/${PATH} \\(${agent}\\)`));
    const global = await install(at, { agents: [agent], global: true });
    assert.deepEqual(files(at.home), [`${user}/${PATH}`]);
    assert.ok(global.text.startsWith(`installed ${join(at.home, user, PATH)} (${agent})`));
    assert.equal(readFileSync(join(at.home, user, PATH), 'utf8'), marked(SKILL));
  }
});

test('claude and copilot share one project folder, but not one global folder', async () => {
  const at = setup();
  const local = await install(at, { agents: ['copilot', 'claude', 'claude'] });
  assert.equal(local.text, `installed .claude/${PATH} (claude and copilot)`);
  assert.deepEqual(files(at.cwd), [`.claude/${PATH}`]);
  await install(at, { agents: ['copilot', 'claude'], global: true });
  assert.deepEqual(files(at.home), [`.claude/${PATH}`, `.copilot/${PATH}`]);
});

test('codex and antigravity share one folder, and ~/.agents does not say that they are here', async () => {
  const at = setup('codex');
  mkdirSync(join(at.home, '.gemini', 'antigravity-cli'), { recursive: true });
  assert.equal((await install(at)).text, `installed .agents/${PATH} (codex and antigravity)`);
  await install(at, { global: true });
  assert.deepEqual(files(at.home), [`.agents/${PATH}`]);
  // A file in the place of the folder is no agent, and stops no other one.
  const odd = setup('claude');
  writeFileSync(join(odd.home, '.gemini'), '');
  assert.equal((await install(odd)).text, `installed .claude/${PATH} (claude)`);
  await assert.rejects(install(setup('agents', 'gemini')), /no agent found .*\.codex, \.gemini\/antigravity-cli/);
});

test('without --agent, the folders in the home say which agents to use', async () => {
  const at = setup('copilot', 'kiro');
  await install(at);
  assert.deepEqual(files(at.cwd), [`.github/${PATH}`, `.kiro/${PATH}`]);
  await install(at, { global: true });
  assert.deepEqual(files(at.home), [`.copilot/${PATH}`, `.kiro/${PATH}`]);
  await assert.rejects(install(setup()), /no agent found .*--agent/);
});

test('the Kiro note appears only when kiro is a target', async () => {
  const at = setup();
  assert.doesNotMatch((await install(at, { agents: ['claude'] })).text, /skill:/);
  assert.ok((await install(at, { agents: ['kiro'] })).text.endsWith(`"skill://.kiro/${PATH}" to "resources"`));
  assert.ok((await install(at, { agents: ['kiro'], global: true })).text.endsWith(`"skill://~/.kiro/${PATH}" to "resources"`));
});

test('an intact skill is unchanged, an intact older one is updated', async () => {
  const at = setup();
  const file = join(at.cwd, '.claude', PATH);
  const again = async () => (await install(at, { agents: ['claude'] })).text.split(' ')[0];
  assert.equal(await again(), 'installed');
  assert.equal(await again(), 'unchanged');
  writeFileSync(file, marked('an older version\n'));
  assert.equal(await again(), 'updated');
  assert.equal(readFileSync(file, 'utf8'), marked(SKILL));
});

test('a file that a person changed stays as it is', async () => {
  const at = setup();
  const file = join(at.cwd, '.claude', PATH);
  await install(at, { agents: ['claude'] });
  for (const content of [`my note\n${marked(SKILL)}`, `${marked(SKILL)}my note\n`, 'my own skill\n', '']) {
    writeFileSync(file, content);
    const { text, failed } = await install(at, { agents: ['claude'] });
    assert.equal(text, `skipped .claude/${PATH} (claude): changed by you. Move or delete the file, then run init again`);
    assert.equal(failed, true);
    assert.equal(readFileSync(file, 'utf8'), content);
  }
});

test('--dry-run says what would change and writes nothing', async () => {
  const at = setup();
  const fresh = await install(at, { agents: ['claude', 'kiro'], dryRun: true });
  assert.match(fresh.text, /^would install \.claude\/.*\nwould install \.kiro\//);
  assert.deepEqual(readdirSync(at.cwd), []);
  const file = join(at.cwd, '.claude', PATH);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, marked('old\n'));
  assert.match((await install(at, { agents: ['claude'], dryRun: true })).text, /^would update /);
  assert.equal(readFileSync(file, 'utf8'), marked('old\n'));
});

test('a symbolic link never takes a write out of the destination folder', async () => {
  // The path that is a link, from the project or from the home.
  const cases: [string, boolean][] = [
    ['.claude', false], ['.claude/skills', false], ['.claude/skills/underpeel', false], [`.claude/${PATH}`, false],
    ['.claude/skills/underpeel', true], [`.claude/${PATH}`, true],
  ];
  for (const [link, global] of cases) {
    const at = setup();
    const outside = join(dirname(at.home), 'outside');
    mkdirSync(outside);
    const path = join(global ? at.home : at.cwd, link);
    mkdirSync(dirname(path), { recursive: true });
    symlinkSync(link.endsWith('.md') ? join(outside, 'target') : outside, path);
    const { text, failed } = await install(at, { agents: ['claude'], global });
    assert.match(text, /^skipped .*: a symbolic link/, link);
    assert.equal(failed, true);
    assert.deepEqual(readdirSync(outside), [], link);
  }
});

test('with -g, a linked agent folder is the choice of the person', async () => {
  const at = setup();
  const dotfiles = join(dirname(at.home), 'dotfiles');
  mkdirSync(dotfiles);
  symlinkSync(dotfiles, join(at.home, '.claude'));
  assert.equal((await install(at, { agents: ['claude'], global: true })).failed, false);
  assert.ok(existsSync(join(dotfiles, PATH)));
});

test('a folder or a file in the way is skipped, and the other agents still get the skill', async () => {
  const at = setup();
  mkdirSync(join(at.cwd, '.claude', PATH), { recursive: true });
  writeFileSync(join(at.cwd, '.github'), '');
  const claude = await install(at, { agents: ['claude', 'kiro'] });
  assert.match(claude.text, /^skipped \.claude\/.*: not a file\..*\ninstalled \.kiro\//);
  assert.match((await install(at, { agents: ['copilot'] })).text, /^skipped \.github\/.*: .*ENOTDIR/);
});

test('the CLI installs, and exits with 1 on a skipped file and 2 on wrong arguments', async () => {
  const at = setup('claude');
  const cli = (...args: string[]) => run(process.execPath, [CLI, 'init', ...args], { cwd: at.cwd, env: { ...process.env, HOME: at.home } });
  assert.equal((await cli('-g')).stdout, `installed ${join(at.home, '.claude', PATH)} (claude)\n`);
  assert.equal((await cli('--agent', 'claude', '--agent', 'kiro', '--dry-run')).stdout.split('\n').length, 4);
  writeFileSync(join(at.home, '.claude', PATH), 'mine\n');
  await assert.rejects(cli('--global'), (e: { code?: number; stdout?: string }) => e.code === 1 && /^skipped /.test(e.stdout ?? ''));
  for (const args of [['--agent', 'cursor'], ['extra'], ['--agent']]) {
    await assert.rejects(cli(...args), (e: { code?: number; stderr?: string }) => e.code === 2 && /underpeel init/.test(e.stderr ?? ''));
  }
});

test('a write leaves no partial file behind, and an unknown home is an error', async () => {
  const at = setup('claude');
  await install(at);
  assert.deepEqual(readdirSync(join(at.cwd, '.claude/skills/underpeel')), ['SKILL.md']);
  for (const home of ['', 'relative']) await assert.rejects(init({ global: true, agents: ['claude'] }, home, at.cwd), /set HOME/);
});

test('init of an installed package shows the MCP configuration with the full path, only without one', async () => {
  const at = setup();
  const command = '/home/a b/.local/bin/underpeel';
  const shown = await install(at, { global: true, agents: ['claude'], command });
  const last = shown.text.split('\n').at(-1)!;
  assert.deepEqual(JSON.parse(last), { mcpServers: { underpeel: { command, args: ['mcp'] } } });
  assert.doesNotMatch((await install(at, { global: true, agents: ['claude'] })).text, /MCP/);
  writeFileSync(join(at.home, '.claude.json'), '{"mcpServers": {"underpeel": {"command": "underpeel"}}}');
  assert.doesNotMatch((await install(at, { global: true, agents: ['claude'], command })).text, /MCP/);
});
