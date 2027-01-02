import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { promisify } from 'node:util';
import { NATIVE } from '../src/fig/entry.ts';
import { doctor } from '../src/commands/doctor.ts';
import { init } from '../src/commands/init.ts';
import { engineState } from '../src/engine.ts';

// A temporary home, project and PATH for each test. Nothing reads the real agent folders.
const root = mkdtempSync(join(tmpdir(), 'underpeel-doctor-'));
after(() => rmSync(root, { recursive: true, force: true }));
const engine = join(root, 'engine');
writeFileSync(engine, '');
process.env['UNDERPEEL_ENGINE'] = engine;

function setup() {
  const dir = mkdtempSync(join(root, 'case-'));
  const home = join(dir, 'home-of-ana'), cwd = join(dir, 'secret-project'), bin = join(dir, 'bin');
  for (const path of [home, cwd, bin]) mkdirSync(path);
  writeFileSync(join(bin, 'underpeel'), '#!/bin/sh\n');
  chmodSync(join(bin, 'underpeel'), 0o755);
  const system = { home, cwd, node: '24.1.0', platform: 'linux', arch: 'x64', release: '6.6.1-custom-ana', path: `relative:${bin}`, wsl: false };
  const put = (base: string, path: string, content: string) => {
    mkdirSync(dirname(join(base, path)), { recursive: true });
    writeFileSync(join(base, path), content);
  };
  return { system, home, cwd, put };
}

test('doctor says ok for each item, in a new computer', async () => {
  const { system, home, cwd } = setup();
  const { text, failed } = await doctor(system);
  assert.equal(failed, false);
  assert.match(text, /^ok underpeel \d+\.\d+\.\d+\nok Node 24\.1\.0\nok system linux x64 6\.6\.1\nok engine: ready\nok underpeel is in PATH\n/);
  assert.match(text, /\nok claude: not found on this computer\nok copilot: not found on this computer\nok kiro: not found on this computer\nok codex: not found on this computer\nok antigravity: not found on this computer\nok mcp: no configuration/);
  assert.deepEqual(readdirSync(home), []);
  assert.deepEqual(readdirSync(cwd), []);
});

test('doctor says which skill is absent, current, old or changed', async () => {
  const { system, home, cwd, put } = setup();
  for (const folder of ['.claude', '.copilot', '.kiro']) mkdirSync(join(home, folder));
  const absent = await doctor(system);
  for (const agent of ['claude', 'copilot', 'kiro']) {
    assert.match(absent.text, new RegExp(`\n${agent} skill: absent: run underpeel init -g --agent ${agent}\n`));
  }
  await init({ global: true }, home, cwd);
  assert.match((await doctor(system)).text, /ok claude skill: current in ~\/\.claude\nok copilot skill: current in ~\/\.copilot\nok kiro skill: current in ~\/\.kiro\n/);
  const old = 'old\n';
  const { createHash } = await import('node:crypto');
  put(home, '.claude/skills/underpeel/SKILL.md', `${old}<!-- underpeel:sha256=${createHash('sha256').update(old).digest('hex')} -->\n`);
  put(home, '.copilot/skills/underpeel/SKILL.md', 'mine\n');
  mkdirSync(join(cwd, '.kiro/skills/underpeel/SKILL.md'), { recursive: true });
  const { text, failed } = await doctor(system);
  assert.equal(failed, false);
  assert.match(text, /\nclaude skill: old in ~\/\.claude: run underpeel init -g --agent claude\n/);
  assert.match(text, /\ncopilot skill: changed in ~\/\.copilot: move or delete that file/);
  assert.match(text, /\nkiro skill: current in ~\/\.kiro, not readable in \.kiro: /);
});

test('doctor reads the skill and the MCP configuration of codex and antigravity', async () => {
  const { system, home, cwd, put } = setup();
  put(home, '.codex/config.toml', 'model = "x"\n# [mcp_servers.underpeel]\n');
  mkdirSync(join(home, '.gemini/antigravity-cli'), { recursive: true });
  // The agent can leave this file empty.
  put(home, '.gemini/config/mcp_config.json', '');
  const absent = await doctor(system);
  assert.match(absent.text, /\ncodex skill: absent: run underpeel init -g --agent codex\nantigravity skill: absent: run underpeel init -g --agent antigravity\nok mcp: no configuration names underpeel \(only an agent that runs no commands needs one\)$/);
  await init({ global: true }, home, cwd);
  put(home, '.codex/config.toml', 'model = "x"\n\n[mcp_servers.underpeel]\ncommand = "underpeel"\n');
  put(cwd, '.agents/mcp_config.json', '{"mcpServers": {"underpeel": {"command": "underpeel", "args": ["mcp"]}}}');
  assert.match((await doctor(system)).text, /\nok codex skill: current in ~\/\.agents\nok antigravity skill: current in ~\/\.agents\nok mcp: a configuration names underpeel for codex, antigravity$/);
});

test('the command for an old skill updates the folder that has it', async () => {
  const { system, home, cwd, put } = setup();
  for (const folder of ['.copilot', '.codex']) mkdirSync(join(home, folder));
  const { createHash } = await import('node:crypto');
  const old = `old\n<!-- underpeel:sha256=${createHash('sha256').update('old\n').digest('hex')} -->\n`;
  put(home, '.agents/skills/underpeel/SKILL.md', old);
  assert.match((await doctor(system)).text, /\ncopilot skill: old in ~\/\.agents: run underpeel init -g --agent codex\n/);
  await init({ global: true, agents: ['codex'] }, home, cwd);
  assert.match((await doctor(system)).text, /\nok copilot skill: current in ~\/\.agents\n/);
  // In a project, Copilot also reads the folder of Claude.
  put(cwd, '.claude/skills/underpeel/SKILL.md', old);
  assert.match((await doctor(system)).text, /\ncopilot skill: .*old in \.claude: run underpeel init --agent claude\n/);
});

test('doctor shows no name, path or content of the person, and --names shows the agent names', async () => {
  const { system, home, cwd, put } = setup();
  put(cwd, '.kiro/agents/secret-client.json', '{"prompt": "secret-prompt"}');
  put(home, '.kiro/agents/acme.md', 'broken secret-text');
  put(home, '.kiro/agents/ok.json', '{"resources": ["skill://~/.kiro/skills/*/SKILL.md"]}');
  put(cwd, '.mcp.json', '{"mcpServers": {"x": {"command": "/opt/secret-path/underpeel", "args": ["mcp"], "env": {"K": "secret-key"}}}}');
  put(home, '.copilot/mcp-config.json', 'secret-broken');
  const plain = await doctor(system);
  assert.match(plain.text, /\nKiro custom agents without the skill: 1 \(--names shows them\): run/);
  assert.match(plain.text, /\nKiro custom agents not read: 1 \(--names shows them\): run/);
  assert.match(plain.text, /\nok mcp: a configuration names underpeel for claude, copilot, 1 configuration file not read$/);
  assert.doesNotMatch(plain.text, /secret|acme|ana|\/tmp/);
  const named = await doctor(system, true);
  assert.match(named.text, /without the skill: 1: secret-client: run/);
  assert.match(named.text, /not read: 1: acme: run/);
  assert.doesNotMatch(named.text, /secret-(prompt|text|path|key|broken|project)|home-of-ana/);
});

test('doctor counts the agents when all load the skill, and reads only the MCP servers of this project', async () => {
  const { system, home, cwd, put } = setup();
  put(home, '.kiro/agents/a.json', '{"resources": ["skill://~/.kiro/skills/*/SKILL.md"]}');
  const other = { mcpServers: { underpeel: { command: 'underpeel' } } };
  put(home, '.claude.json', JSON.stringify({ projects: { '/elsewhere': other } }));
  const first = await doctor(system);
  assert.match(first.text, /\nok Kiro custom agents: 1 load the skill by skill:\/\/ \(CLI 3 and IDE; CLI 2: see https:\S+agents\.md#cli-2\)\nok mcp: no configuration/);
  put(home, '.claude.json', JSON.stringify({ projects: { [cwd]: other } }));
  assert.match((await doctor(system)).text, /names underpeel for claude$/);
});

test('in the home folder, doctor counts each skill and each broken file once', async () => {
  const { system, home, put } = setup();
  await init({ agents: ['claude'] }, home, home);
  put(home, '.mcp.json', 'broken');
  const { text } = await doctor({ ...system, cwd: home });
  assert.match(text, /\nok claude skill: current in ~\/\.claude\n/);
  assert.match(text, /, 1 configuration file not read$/);
});

test('doctor fails when something stops the use', async () => {
  const { system, home, put } = setup();
  const old = await doctor({ ...system, node: '22.17.9', wsl: true });
  assert.equal(old.failed, true);
  assert.match(old.text, /\nNode 22\.17\.9 is too old: install Node 22\.18 or newer\nok system linux x64 6\.6\.1 \(WSL\)\n/);
  const nowhere = await doctor({ ...system, path: '' });
  assert.equal(nowhere.failed, true);
  assert.match(nowhere.text, /\nunderpeel is not in PATH/);
  put(home, '.kiro/settings/mcp.json', '{"mcpServers": {"underpeel": {"command": "/x/node"}}}');
  assert.equal((await doctor({ ...system, path: '' })).failed, false);
  process.env['UNDERPEEL_ENGINE'] = join(root, 'no-engine');
  try {
    const missing = await doctor(system);
    assert.equal(missing.failed, true);
    assert.match(missing.text, /\nengine: UNDERPEEL_ENGINE names no file/);
  } finally {
    process.env['UNDERPEEL_ENGINE'] = engine;
  }
  await assert.rejects(doctor({ ...system, home: '' }), /set HOME/);
});

test('the engine state asks for no download', () => {
  delete process.env['UNDERPEEL_ENGINE'];
  const cache = process.env['XDG_CACHE_HOME'];
  process.env['XDG_CACHE_HOME'] = join(root, 'cache');
  try {
    assert.equal(engineState(), 'download');
    assert.deepEqual(readdirSync(root).filter(name => name === 'cache'), []);
  } finally {
    process.env['UNDERPEEL_ENGINE'] = engine;
    if (cache === undefined) delete process.env['XDG_CACHE_HOME'];
    else process.env['XDG_CACHE_HOME'] = cache;
  }
});

test('the CLI runs doctor, only reads, and takes no file', async () => {
  const { home, cwd } = setup();
  symlinkSync(join(home, 'nowhere'), join(home, '.claude'));
  const env = { ...process.env, HOME: home, PATH: '' };
  const cli = (...args: string[]) => promisify(execFile)(process.execPath, [resolve('src/cli.ts'), 'doctor', ...args], { cwd, env });
  await assert.rejects(cli(), (e: { code?: number; stdout?: string }) => e.code === 1 && /^ok underpeel /.test(e.stdout ?? ''));
  await assert.rejects(cli('file.fig'), (e: { code?: number }) => e.code === 2);
  assert.deepEqual(readdirSync(cwd), []);
  assert.doesNotMatch(readFileSync(resolve('src/commands/doctor.ts'), 'utf8'), /writeFile|mkdir|fetch\(/);
});

test('doctor knows the installed package, and gives the line for PATH', async () => {
  const { system, home } = setup();
  const command = join(home, '.local', 'bin', 'underpeel');
  const { text, failed } = await doctor({ ...system, path: '', command });
  assert.equal(failed, true);
  assert.match(text, /\nok Node 24\.1\.0, the one of the installed package\n/);
  assert.match(text, /\nunderpeel is not in PATH: the skill cannot run it\. Add this line to your shell profile: export PATH="\$HOME\/\.local\/bin:\$PATH"\n/);
  assert.doesNotMatch(text, /home-of-ana/);
});

test('doctor says the free memory and the limit of the engine', async () => {
  const { system } = setup();
  const memory = process.env['UNDERPEEL_MEMORY'];
  try {
    process.env['UNDERPEEL_MEMORY'] = '700';
    if (process.platform === 'linux') assert.match((await doctor(system)).text, /\nok memory: \d+ MB free, the engine can use 700 MB\n/);
    assert.match((await doctor({ ...system, platform: 'darwin' })).text, /\nok memory: the engine can use 700 MB\n/);
    process.env['UNDERPEEL_MEMORY'] = 'much';
    const wrong = await doctor(system);
    assert.equal(wrong.failed, true);
    assert.match(wrong.text, /\nmemory: UNDERPEEL_MEMORY takes a whole number of MB of 128 or more, not "much"\n/);
  } finally {
    if (memory === undefined) delete process.env['UNDERPEEL_MEMORY'];
    else process.env['UNDERPEEL_MEMORY'] = memory;
  }
});

test('doctor says when the cut is off or in Node, and a wrong UNDERPEEL_CUT stops', async () => {
  const { system } = setup();
  const { path } = NATIVE;
  try {
    NATIVE.path = process.execPath;
    assert.doesNotMatch((await doctor(system)).text, /cut/);
    NATIVE.path = '/no/such/program';
    assert.match((await doctor(system)).text, /\nok cut: in Node, which takes more memory: this package has no program in Rust for this computer\n/);
    process.env['UNDERPEEL_CUT'] = 'node';
    assert.match((await doctor(system)).text, /\nok cut: in Node, as UNDERPEEL_CUT says/);
    process.env['UNDERPEEL_CUT'] = 'off';
    assert.match((await doctor(system)).text, /\nok cut: off by UNDERPEEL_CUT, so the engine always reads the whole file\n/);
    process.env['UNDERPEEL_CUT'] = 'on';
    const { text, failed } = await doctor(system);
    assert.equal(failed, true);
    assert.match(text, /\ncut: UNDERPEEL_CUT takes only "off" or "node", not "on"\n/);
  } finally {
    NATIVE.path = path;
    delete process.env['UNDERPEEL_CUT'];
  }
});
