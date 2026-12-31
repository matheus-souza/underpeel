import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { promisify } from 'node:util';
import { init, type InitOptions } from '../src/commands/init.ts';
import { GUIDE, loads } from '../src/kiro.ts';

// A temporary home and project for each test. Nothing touches the real agent folders.
const root = mkdtempSync(join(tmpdir(), 'underpeel-kiro-'));
after(() => rmSync(root, { recursive: true, force: true }));
const run = promisify(execFile);
const LOCAL = 'skill://.kiro/skills/underpeel/SKILL.md';
const HOME = 'skill://~/.kiro/skills/underpeel/SKILL.md';

interface Case { home: string; cwd: string }
function setup(files: Record<string, string> = {}): Case {
  const dir = mkdtempSync(join(root, 'case-'));
  const at = { home: join(dir, 'home'), cwd: join(dir, 'project') };
  mkdirSync(join(at.home, '.kiro'), { recursive: true });
  mkdirSync(at.cwd);
  for (const [path, content] of Object.entries(files)) put(at, path, content);
  return at;
}
/** `~/x` is in the home, and `x` is in the project. */
const where = (at: Case, path: string) => path.startsWith('~/') ? join(at.home, path.slice(2)) : join(at.cwd, path);
function put(at: Case, path: string, content: string): void {
  mkdirSync(dirname(where(at, path)), { recursive: true });
  writeFileSync(where(at, path), content);
}
const get = (at: Case, path: string) => readFileSync(where(at, path), 'utf8');
const install = (at: Case, options: InitOptions = {}) => init({ agents: ['kiro'], ...options }, at.home, at.cwd);

test('init lists the agents of the project and of the home that do not declare the skill', async () => {
  const at = setup({
    '.kiro/agents/android.json': '{"name": "android", "tools": ["read"]}',
    '.kiro/agents/web.md': `---\nname: web\nresources:\n  - skill://.kiro/skills/**/SKILL.md\n---\nPrompt.\n`,
    '~/.kiro/agents/team/ios.json': '{"resources": ["file://README.md"]}',
    '~/.kiro/agents/all.json': '{"resources": ["skill://$HOME/.kiro/skills/*/SKILL.md", "skill://.kiro/skills/{a,underpeel}/SKILL.md"]}',
    '~/.kiro/agents/agent_config.json.example': '{}',
  });
  const { text, failed } = await install(at);
  assert.equal(failed, false);
  assert.deepEqual(text.split('\n').slice(1), [
    'Kiro agent without the skill: android (.kiro/agents/android.json)',
    'Kiro agent without the skill: team/ios (~/.kiro/agents/team/ios.json)',
    'Add it: underpeel init --agent kiro --kiro-agent <name> (with -g for an agent in ~)',
    `skill:// is for Kiro CLI 3 and the IDE. For CLI 2, see ${GUIDE}#cli-2`,
    `An agent that limits tools or commands must also allow underpeel: see ${GUIDE}`,
  ]);
  assert.equal(get(at, '.kiro/agents/android.json'), '{"name": "android", "tools": ["read"]}');
});

test('init says when every agent loads the skill', async () => {
  const at = setup({ '.kiro/agents/a.json': `{"resources": ["${LOCAL}"]}` });
  assert.match((await install(at)).text, /\nAll Kiro custom agents load the skill\nskill:\/\/ is for /);
});

/** The file before, the file after. The rest of the file keeps its bytes. */
const EDITS: [string, string, string][] = [
  ['a list in lines',
    '{\n  "name": "a",\n  "resources": [\n    "file://README.md"\n  ],\n  "x": { "resources": [] }\n}\n',
    `{\n  "name": "a",\n  "resources": [\n    "file://README.md",\n    "${LOCAL}"\n  ],\n  "x": { "resources": [] }\n}\n`],
  ['a list in one line', '{"resources":["a\\"]", {"type": "x"}],"b":1}', `{"resources":["a\\"]", {"type": "x"}, "${LOCAL}"],"b":1}`],
  ['an empty list', '{ "resources": [ ] }', `{ "resources": ["${LOCAL}"] }`],
  ['no resources, with CRLF and BOM', '\uFEFF{\r\n\t"name": "a",\r\n\t"n": 1\r\n}', `\uFEFF{\r\n\t"name": "a",\r\n\t"n": 1,\r\n\t"resources": ["${LOCAL}"]\r\n}`],
  ['an empty object', '{}\n', `{"resources": ["${LOCAL}"]}\n`],
];

const MARKDOWN: [string, string, string][] = [
  ['a list in lines, with comments',
    '---\n# mine\nresources:\n  # the docs\n  - "file://README.md" # keep\n  - type: knowledgeBase\n    source: file://docs\n\ntools: ["*"]\n---\nresources:\n',
    `---\n# mine\nresources:\n  # the docs\n  - "file://README.md" # keep\n  - type: knowledgeBase\n    source: file://docs\n  - "${LOCAL}"\n\ntools: ["*"]\n---\nresources:\n`],
  ['a list at the margin, with CRLF', '---\r\nresources:\r\n- file://a\r\n---\r\nText\r\n', `---\r\nresources:\r\n- file://a\r\n- "${LOCAL}"\r\n---\r\nText\r\n`],
  ['a list as the last key', '---\nresources:\n    - \'file://a\'\n---\n', `---\nresources:\n    - 'file://a'\n    - "${LOCAL}"\n---\n`],
  ['a list in one line', '---\nresources: ["file://a", file://b] # two\nname: x\n---\n', `---\nresources: ["file://a", file://b, "${LOCAL}"] # two\nname: x\n---\n`],
  ['an empty list in one line', '---\nresources: []\n---', `---\nresources: ["${LOCAL}"]\n---`],
  ['an empty key', '---\nresources:\nname: x\n---\n', `---\nresources:\n  - "${LOCAL}"\nname: x\n---\n`],
  ['no resources', '---\nname: x\n---\nPrompt.\n', `---\nname: x\nresources:\n  - "${LOCAL}"\n---\nPrompt.\n`],
];

for (const [extension, cases] of [['json', EDITS], ['md', MARKDOWN]] as const) {
  test(`--kiro-agent adds only the missing entry to a ${extension} agent`, async t => {
    for (const [title, before, after_] of cases) {
      await t.test(title, async () => {
        const path = `.kiro/agents/a.${extension}`;
        const at = setup({ [path]: before });
        chmodSync(where(at, path), 0o600);
        const planned = await install(at, { kiroAgents: ['a'], dryRun: true });
        assert.match(planned.text, new RegExp(`would add "${LOCAL}" to \\.kiro/agents/a\\.${extension}`));
        assert.equal(get(at, path), before);
        const { text, failed } = await install(at, { kiroAgents: ['a'] });
        assert.match(text, new RegExp(`\\nadded "${LOCAL}" to `));
        assert.equal(failed, false);
        assert.equal(get(at, path), after_);
        assert.equal(statSync(where(at, path)).mode & 0o777, 0o600);
        assert.deepEqual(readdirSync(join(at.cwd, '.kiro/agents')), [`a.${extension}`]);
        assert.match((await install(at, { kiroAgents: ['a'] })).text, /unchanged Kiro agent a .*already loads the skill/);
        assert.equal(get(at, path), after_);
      });
    }
  });
}

test('a file that underpeel does not understand is reported and stays as it is', async () => {
  const bad: [string, string, RegExp][] = [
    ['a.json', '{ // comment\n}', /invalid JSON/],
    ['b.json', '[]', /format is not known/],
    ['c.json', '{"resources": "x"}', /format is not known/],
    ['d.json', '{"resources": null}', /format is not known/],
    ['e.md', 'no header\n', /format is not known/],
    ['f.md', '---\n{resources: []}\n---\n', /format is not known/],
    ['g.md', '---\nresources: [\n  "a"\n]\n---\n', /format is not known/],
    ['h.md', '---\nresources:\n  - |\n    text\n---\n', /format is not known/],
    ['i.md', '---\nresources: *anchor\n---\n', /format is not known/],
    ['j.md', '---\n"resources": []\n---\n', /format is not known/],
    ['k.md', '---\nresources:\n  key: value\n---\n', /format is not known/],
    ['l.md', '---\nresources: []\nresources: []\n---\n', /format is not known/],
    ['m.md', '---\nresources:\n  - [a]\n---\n', /format is not known/],
    ['n.json', `{"a": "${'x'.repeat(1024 * 1024)}"}`, /too large/],
  ];
  for (const [file, content, reason] of bad) {
    const path = `.kiro/agents/${file}`;
    const at = setup({ [path]: content });
    const listed = await install(at);
    assert.equal(listed.failed, false, file);
    assert.match(listed.text, /Kiro agent not read: \.kiro\/agents\//, file);
    const { text, failed } = await install(at, { kiroAgents: [file.replace(/\..*/, '')] });
    assert.match(text, reason, file);
    assert.match(text, /skipped Kiro agent .*It was not changed/, file);
    assert.equal(failed, true);
    assert.equal(get(at, path), content, file);
  }
});

test('a symbolic link in the project is never read or written, and one in the home is never written', async () => {
  for (const link of ['.kiro/agents/a.json', '.kiro/agents', '.kiro/agents/team']) {
    const at = setup({ '.kiro/skills/x': '' });
    const outside = mkdtempSync(join(root, 'outside-'));
    writeFileSync(join(outside, 'a.json'), '{}');
    mkdirSync(dirname(where(at, link)), { recursive: true });
    symlinkSync(link.endsWith('.json') ? join(outside, 'a.json') : outside, where(at, link));
    assert.match((await install(at)).text, /Kiro agent not read: .*symbolic link/, link);
    if (link.endsWith('.json')) assert.equal((await install(at, { kiroAgents: ['a'] })).failed, true);
    assert.equal(readFileSync(join(outside, 'a.json'), 'utf8'), '{}');
  }
  const at = setup({ 'dotfiles/a.json': '{}' });
  mkdirSync(join(at.home, '.kiro/agents'));
  symlinkSync(where(at, 'dotfiles/a.json'), join(at.home, '.kiro/agents/a.json'));
  symlinkSync(join(at.home, 'nowhere'), join(at.home, '.kiro/agents/gone.json'));
  assert.match((await install(at, { global: true })).text, /without the skill: a .*\n(.*\n)*/);
  const { text } = await install(at, { global: true, kiroAgents: ['a'] });
  assert.match(text, /skipped Kiro agent a .*symbolic link/);
  assert.equal(get(at, 'dotfiles/a.json'), '{}');
});

test('the scope of the skill sets the entry, and the project wins over the home for one name', async () => {
  const at = setup({ '~/.kiro/agents/ios.json': '{}' });
  const local = await install(at, { kiroAgents: ['ios'] });
  assert.match(local.text, /skipped Kiro agent ios .*run init with -g/);
  await install(at, { kiroAgents: ['ios'], global: true });
  assert.equal(get(at, '~/.kiro/agents/ios.json'), `{"resources": ["${HOME}"]}`);
  put(at, '.kiro/agents/ios.json', '{}');
  put(at, '~/.kiro/agents/ios.json', '{}');
  await install(at, { kiroAgents: ['ios'] });
  assert.equal(get(at, '.kiro/agents/ios.json'), `{"resources": ["${LOCAL}"]}`);
  assert.equal(get(at, '~/.kiro/agents/ios.json'), '{}');
  put(at, '.kiro/agents/ios.md', '---\n---\n');
  assert.match((await install(at, { kiroAgents: ['ios'] })).text, /skipped .*has the same name/);
});

test('a wrong name stops the command before any write, and a skill that is not there stops the entry', async () => {
  const at = setup({ '.kiro/agents/a.json': '{}' });
  await assert.rejects(install(at, { kiroAgents: ['b'] }), /no Kiro custom agent named "b"/);
  assert.deepEqual(readdirSync(join(at.cwd, '.kiro')), ['agents']);
  put(at, '.kiro/skills/underpeel', 'a file in the way');
  const { text } = await install(at, { kiroAgents: ['a'] });
  assert.match(text, /skipped Kiro agent a .*the skill is not installed/);
  assert.equal(get(at, '.kiro/agents/a.json'), '{}');
});

test('a long list of agents is cut', async () => {
  const at = setup(Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`.kiro/agents/a${i}.json`, '{}'])));
  assert.match((await install(at)).text, /\nand 5 more Kiro agents\n/);
});

test('a skill pattern stays in one folder with *, and a hostile pattern does not match', () => {
  const file = ['/p/.kiro/skills/underpeel/SKILL.md'];
  const yes = [LOCAL, 'skill://./.kiro/**/SKILL.md', 'skill://**/SKILL.md', 'skill://.kiro/skills/under????/SKILL.md', 'skill:///p/.kiro/skills/*/*.md'];
  const no = ['skill://.kiro/*/SKILL.md', 'skill://.kiro/skills/[u]nderpeel/SKILL.md', HOME, `skill://${'*a'.repeat(20)}`];
  for (const pattern of yes) assert.ok(loads([pattern], file, '/h', '/p'), pattern);
  for (const pattern of no) assert.ok(!loads([pattern], file, '/h', '/p'), pattern);
});

test('the CLI takes --kiro-agent, and it works without --agent', async () => {
  const at = setup({ '.kiro/agents/a.json': '{}' });
  const cli = (...args: string[]) => run(process.execPath, [resolve('src/cli.ts'), 'init', ...args], { cwd: at.cwd, env: { ...process.env, HOME: at.home } });
  assert.match((await cli('--agent', 'claude', '--kiro-agent', 'a', '--dry-run')).stdout, /would add/);
  await assert.rejects(cli('--kiro-agent', 'z'), (e: { code?: number }) => e.code === 2);
});

test('a file that is not UTF-8 stays as it is', async () => {
  for (const [file, content] of [['a.json', '{"name": "Jos\u00e9"}'], ['a.md', '---\nname: a\n---\nRevis\u00e3o.\n']] as const) {
    const at = setup();
    const path = join(at.cwd, '.kiro/agents', file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content, 'latin1');
    const { text, failed } = await install(at, { kiroAgents: ['a'] });
    assert.match(text, /skipped Kiro agent a .*it is not UTF-8/);
    assert.equal(failed, true);
    assert.deepEqual(readFileSync(path), Buffer.from(content, 'latin1'));
  }
});

test('a hostile list in one line is read in linear time', async () => {
  const lists = [
    `resources: [${'a  , '.repeat(10_000)}`, `resources: [${'a  , '.repeat(10_000)}]`, `resources: [a${' '.repeat(100_000)}b`,
    `resources:\n  - a${' '.repeat(100_000)}b`, `resources:\n  -${' '.repeat(100_000)}a\u2028b`, `resources: ["${'\\"'.repeat(10_000)}`,
  ];
  for (const list of lists) {
    const at = setup({ '.kiro/agents/a.md': `---\n${list}\n---\n` });
    // Processor time, best of three: a busy machine does not change the result.
    let time = Infinity;
    for (let turn = 0; turn < 3 && time >= 100; turn++) {
      const start = process.cpuUsage();
      await install(at, { dryRun: true, kiroAgents: ['a'] });
      time = Math.min(time, process.cpuUsage(start).user / 1000);
    }
    assert.ok(time < 100, `${list.slice(0, 20)}: ${Math.round(time)} ms`);
  }
});

test('a read-only agent or skill is refused', async () => {
  const at = setup({ '.kiro/agents/a.json': '{}', '.kiro/skills/underpeel/SKILL.md': '' });
  chmodSync(where(at, '.kiro/agents/a.json'), 0o400);
  const skill = where(at, '.kiro/skills/underpeel/SKILL.md');
  writeFileSync(skill, `old\n<!-- underpeel:sha256=${createHash('sha256').update('old\n').digest('hex')} -->\n`);
  chmodSync(skill, 0o400);
  for (const dryRun of [true, false]) {
    const { text, failed } = await install(at, { kiroAgents: ['a'], dryRun });
    assert.match(text, /^skipped \.kiro\/skills\/.*: the file is read-only/);
    assert.match(text, /skipped Kiro agent a .*the file is read-only/);
    assert.equal(failed, true);
  }
  assert.equal(get(at, '.kiro/agents/a.json'), '{}');
  assert.match(get(at, '.kiro/skills/underpeel/SKILL.md'), /^old\n/);
});

test('a partial file of another process stays', async () => {
  const at = setup({ '.kiro/agents/a.json': '{}' });
  const parts = [`.kiro/skills/underpeel/SKILL.md.${process.pid}.part`, `.kiro/agents/a.json.${process.pid}.part`];
  for (const part of parts) put(at, part, 'not mine');
  const first = await install(at);
  assert.match(first.text, /^skipped .*EEXIST/);
  rmSync(where(at, parts[0]!));
  assert.match((await install(at, { kiroAgents: ['a'] })).text, /skipped Kiro agent a .*EEXIST/);
  assert.equal(get(at, parts[1]!), 'not mine');
  assert.equal(get(at, '.kiro/agents/a.json'), '{}');
});

test('init says that skill:// is for CLI 3 and the IDE', async () => {
  const none = await install(setup());
  assert.match(none.text, /For CLI 2, see https:\S+agents\.md#cli-2\. For CLI 3 and the IDE/);
  const some = await install(setup({ '.kiro/agents/a.json': '{}' }));
  assert.match(some.text, /\nskill:\/\/ is for Kiro CLI 3 and the IDE\. For CLI 2, see https:\S+agents\.md#cli-2/);
});
