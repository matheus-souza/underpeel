import { constants } from 'node:fs';
import { access, readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir, release } from 'node:os';
import { delimiter, isAbsolute, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { engineState } from '../engine.ts';
import { listAgents, loads } from '../kiro.ts';
import { oneLine } from '../text.ts';
import { AGENTS, exists, INSIDE, isIntact, NAMES, packagedSkill, type Agent } from './init.ts';

/**
 * `doctor` only reads, and its output can be pasted anywhere: no path of the person, no name of a project, no key of
 * Figma and no content of a configuration. So an error shows only its code.
 */

/** The folders where an agent reads skills, apart from its own: [in the home, in the project]. */
const OTHER_SKILLS: Record<Agent, [string[], string[]]> = {
  claude: [[], []],
  copilot: [['.agents'], ['.claude', '.agents']],
  // Kiro CLI 3.7.1 and later.
  kiro: [['.agents'], ['.agents']],
};

const MAX_CONFIG = 32 * 1024 * 1024;

interface System { home: string; cwd: string; node: string; platform: string; arch: string; release: string; path: string; wsl: boolean }

/** The text of a regular file, or null when it is not there. */
async function read(path: string): Promise<string | null> {
  const stats = await stat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  });
  if (!stats) return null;
  if (!stats.isFile() || stats.size > MAX_CONFIG) throw new Error('not a file to read');
  return readFile(path, 'utf8');
}

const atLeast = (version: string, minimum: string): boolean => {
  const [a = 0, b = 0] = version.split('.').map(Number);
  const [c = 0, d = 0] = minimum.split('.').map(Number);
  return a > c || (a === c && b >= d);
};

async function inPath(path: string): Promise<boolean> {
  for (const folder of path.split(delimiter)) {
    if (!isAbsolute(folder)) continue;
    const file = join(folder, 'underpeel');
    try {
      await access(file, constants.X_OK);
      if ((await stat(file)).isFile()) return true;
    } catch {
      // Not in this folder.
    }
  }
  return false;
}

/** The skill of one agent in each place where it reads one. */
async function skillLine(agent: Agent, { home, cwd }: System, wanted: string): Promise<string> {
  const places = [
    ...[AGENTS[agent].global, ...OTHER_SKILLS[agent][0]].map(folder => ({ base: home, folder, shown: `~/${folder}`, global: true })),
    // In the home folder, the project folders are the same ones.
    ...(resolve(cwd) === resolve(home) ? [] : [AGENTS[agent].project, ...OTHER_SKILLS[agent][1]])
      .map(folder => ({ base: cwd, folder, shown: folder, global: false })),
  ];
  const found: { state: string; shown: string; global: boolean }[] = [];
  for (const { base, folder, shown, global } of places) {
    let content: string | null;
    try {
      content = await read(join(base, folder, ...INSIDE));
    } catch {
      found.push({ state: 'not readable', shown, global });
      continue;
    }
    if (content === null) continue;
    found.push({ state: content === wanted ? 'current' : isIntact(content) ? 'old' : 'changed', shown, global });
  }
  const list = found.map(one => `${one.state} in ${one.shown}`).join(', ');
  const old = found.find(one => one.state === 'old');
  if (old) return `${agent} skill: ${list}: run underpeel init${old.global ? ' -g' : ''} --agent ${agent}`;
  if (found.some(one => one.state !== 'current')) return `${agent} skill: ${list}: move or delete that file, then run underpeel init`;
  if (found.length) return `ok ${agent} skill: ${list}`;
  if (!await exists(join(home, AGENTS[agent].global)).catch(() => null)) return `ok ${agent}: not found on this computer`;
  return `${agent} skill: absent: run underpeel init -g --agent ${agent}`;
}

async function customAgentLines({ home, cwd }: System, names: boolean): Promise<string[]> {
  const agents = await listAgents(home, cwd);
  if (!agents.length) return [];
  // Without an installed skill, the question is only whether the agent declares it.
  const paths = [...new Set([cwd, home].flatMap(base => ['.kiro', '.agents'].map(folder => join(base, folder, ...INSIDE))))];
  const found: string[] = [];
  for (const path of paths) if (await exists(path).catch(() => null)) found.push(path);
  const files = found.length ? found : paths;
  const unread = agents.filter(agent => agent.problem);
  const missing = agents.filter(agent => !agent.problem && !loads(agent.skills, files, home, cwd));
  const listed = (list: typeof agents) => names ? `: ${list.map(agent => oneLine(agent.name || agent.shown)).join(', ')}` : '';
  const hint = names ? '' : ' (--names shows them)';
  const lines: string[] = [];
  if (missing.length) {
    lines.push(`Kiro custom agents without the skill: ${missing.length}${listed(missing)}${hint}: run underpeel init --agent kiro --kiro-agent <name> (CLI 3 and IDE; CLI 2: see the README)`);
  }
  if (unread.length) lines.push(`Kiro custom agents not read: ${unread.length}${listed(unread)}${hint}: run underpeel init --agent kiro to see why`);
  if (lines.length) return lines;
  return [`ok Kiro custom agents: ${agents.length} load the skill by skill:// (CLI 3 and IDE; CLI 2: see the README)`];
}

const object = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};

/** True when a server of this list runs underpeel. */
const runsUnderpeel = (servers: unknown): boolean => Object.entries(object(servers)).some(([name, server]) => {
  const { command, args } = object(server);
  const parts = [command, ...(Array.isArray(args) ? args : [])];
  return name === 'underpeel' || parts.some(part => typeof part === 'string' && /(^|[\\/])underpeel([\\/@]|$)/.test(part));
});

async function mcpLine({ home, cwd }: System): Promise<{ line: string; configured: boolean }> {
  const files: [Agent, string][] = [
    ['claude', join(home, '.claude.json')], ['claude', join(cwd, '.mcp.json')],
    ['copilot', join(home, '.copilot', 'mcp-config.json')], ['copilot', join(cwd, '.mcp.json')],
    ['copilot', join(cwd, '.github', 'mcp.json')], ['copilot', join(cwd, '.vscode', 'mcp.json')],
    ['kiro', join(home, '.kiro', 'settings', 'mcp.json')], ['kiro', join(cwd, '.kiro', 'settings', 'mcp.json')],
  ];
  const agents = new Set<Agent>();
  // One file can serve two agents.
  const unread = new Set<string>();
  for (const [agent, file] of files) {
    try {
      const content = await read(file);
      if (content === null) continue;
      const config = object(JSON.parse(content));
      // ~/.claude.json also has the servers of each project: only those of this one count.
      const lists = [config['mcpServers'], config['servers'], object(object(config['projects'])[resolve(cwd)])['mcpServers']];
      if (lists.some(runsUnderpeel)) agents.add(agent);
    } catch {
      unread.add(file);
    }
  }
  const skipped = unread.size ? `, ${unread.size} configuration ${unread.size === 1 ? 'file' : 'files'} not read` : '';
  const line = agents.size
    ? `ok mcp: a configuration names underpeel for ${NAMES.filter(agent => agents.has(agent)).join(', ')}${skipped}`
    : `ok mcp: no configuration names underpeel (only an agent that runs no commands needs one)${skipped}`;
  return { line, configured: agents.size > 0 };
}

/** One line for each item: `ok`, or what to do. `failed` is true when something stops the use. */
export async function doctor(system: System, names = false): Promise<{ text: string; failed: boolean }> {
  const { version, engines } = createRequire(import.meta.url)('../../package.json') as { version: string; engines: { node: string } };
  const minimum = engines.node.replace(/^>=/, '');
  const { node, platform, arch, wsl, home } = system;
  if (!isAbsolute(home)) throw new Error('the home folder is not known: set HOME');
  let failed = false;
  const stop = (line: string) => {
    failed = true;
    return line;
  };
  const lines = [
    `ok underpeel ${version}`,
    atLeast(node, minimum) ? `ok Node ${node}` : stop(`Node ${node} is too old: install Node ${minimum} or newer`),
    // Only the numbers of the release: a kernel can carry any text after them.
    `ok system ${platform} ${arch} ${/^\d+(\.\d+)*/.exec(system.release)?.[0] ?? ''}${wsl ? ' (WSL)' : ''}`,
  ];
  const engine = engineState();
  lines.push(engine === 'ready' ? 'ok engine: ready'
    : engine === 'download' ? 'ok engine: the first command downloads it, with a network'
      : engine === 'missing' ? stop('engine: UNDERPEEL_ENGINE names no file: unset it')
        : stop(`engine: there is none for ${platform} ${arch}`));
  const mcp = await mcpLine(system);
  if (await inPath(system.path)) lines.push('ok underpeel is in PATH');
  else {
    const line = 'underpeel is not in PATH: the skill cannot run it. Install it, or add its folder to PATH';
    // With MCP, an agent can start it by its full path.
    lines.push(mcp.configured ? line : stop(line));
  }
  const wanted = await packagedSkill();
  for (const agent of NAMES) lines.push(await skillLine(agent, system, wanted));
  lines.push(...await customAgentLines(system, names), mcp.line);
  return { text: lines.join('\n'), failed };
}

export const doctorCommand: Command<string> = {
  plain: true,
  usage: ['doctor [--names]   what is missing for your agents. It only reads'],
  async run(args) {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { names: { type: 'boolean' } } });
    if (positionals.length) throw new UsageError('doctor takes no file');
    const system = release();
    const { text, failed } = await doctor({
      home: homedir(), cwd: process.cwd(), node: process.versions.node, platform: process.platform, arch: process.arch,
      release: system, path: process.env['PATH'] ?? '',
      wsl: process.platform === 'linux' && (!!process.env['WSL_DISTRO_NAME'] || /microsoft/i.test(system)),
    }, values.names);
    if (failed) process.exitCode = 1;
    return text;
  },
};
