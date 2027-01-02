import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir, release } from 'node:os';
import { delimiter, isAbsolute, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { cutEnabled, cutInNode } from '../cuts.ts';
import { nativeCut } from '../fig/entry.ts';
import { engineState } from '../engine.ts';
import { GUIDE, listAgents, loads } from '../kiro.ts';
import { memoryLimit, readMemory, watchedLimit } from '../memory.ts';
import { mcpConfigs, read } from '../mcp-config.ts';
import { memoryOf } from '../ps.ts';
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
  codex: [[], []],
  antigravity: [[], []],
};

interface System { home: string; cwd: string; node: string; platform: string; arch: string; release: string; path: string; wsl: boolean;
  /** The command of an installed package, which brings its own Node. */
  command?: string | undefined }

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
  const found: { state: string; folder: string; shown: string; global: boolean }[] = [];
  for (const { base, folder, shown, global } of places) {
    let content: string | null;
    try {
      content = await read(join(base, folder, ...INSIDE));
    } catch {
      found.push({ state: 'not readable', folder, shown, global });
      continue;
    }
    if (content === null) continue;
    found.push({ state: content === wanted ? 'current' : isIntact(content) ? 'old' : 'changed', folder, shown, global });
  }
  const list = found.map(one => `${one.state} in ${one.shown}`).join(', ');
  const old = found.find(one => one.state === 'old');
  if (old) {
    // The folder can be the one of another agent: init writes in it only for that one.
    const owner = [agent, ...NAMES].find(name => AGENTS[name][old.global ? 'global' : 'project'] === old.folder) ?? agent;
    return `${agent} skill: ${list}: run underpeel init${old.global ? ' -g' : ''} --agent ${owner}`;
  }
  if (found.some(one => one.state !== 'current')) return `${agent} skill: ${list}: move or delete that file, then run underpeel init`;
  if (found.length) return `ok ${agent} skill: ${list}`;
  if (!await exists(join(home, AGENTS[agent].home)).catch(() => null)) return `ok ${agent}: not found on this computer`;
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
    lines.push(`Kiro custom agents without the skill: ${missing.length}${listed(missing)}${hint}: run underpeel init --agent kiro --kiro-agent <name> (CLI 3 and IDE; CLI 2: see ${GUIDE}#cli-2)`);
  }
  if (unread.length) lines.push(`Kiro custom agents not read: ${unread.length}${listed(unread)}${hint}: run underpeel init --agent kiro to see why`);
  if (lines.length) return lines;
  return [`ok Kiro custom agents: ${agents.length} load the skill by skill:// (CLI 3 and IDE; CLI 2: see ${GUIDE}#cli-2)`];
}

async function mcpLine({ home, cwd }: System): Promise<{ line: string; configured: boolean }> {
  const { agents, unread } = await mcpConfigs(home, cwd);
  const skipped = unread ? `, ${unread} configuration ${unread === 1 ? 'file' : 'files'} not read` : '';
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
    atLeast(node, minimum) ? `ok Node ${node}${system.command ? ', the one of the installed package' : ''}` : stop(`Node ${node} is too old: install Node ${minimum} or newer`),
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
    const fix = system.command === join(home, '.local', 'bin', 'underpeel')
      ? 'Add this line to your shell profile: export PATH="$HOME/.local/bin:$PATH"'
      : 'Install it, or add its folder to PATH';
    const line = `underpeel is not in PATH: the skill cannot run it. ${fix}`;
    // With MCP, an agent can start it by its full path.
    lines.push(mcp.configured ? line : stop(line));
  }
  try {
    const limit = memoryLimit(platform) ?? watchedLimit(platform);
    const memory = platform === 'linux' ? readMemory() : undefined;
    if (process.platform === 'darwin' && await new Promise(said => memoryOf(process.pid, said)) === undefined) {
      lines.push('ok memory: footprint and ps give no answer here, so underpeel sets no limit for the engine');
    } else lines.push(limit === undefined ? 'ok memory: underpeel sets no limit for the engine on this system'
      : `ok memory: ${memory ? `${memory.free} MB free, ` : ''}the engine can use ${limit} MB`);
  } catch (e) {
    lines.push(stop(`memory: ${(e as Error).message}`));
  }
  try {
    if (!cutEnabled()) lines.push('ok cut: off by UNDERPEEL_CUT, so the engine always reads the whole file');
    else if (cutInNode()) lines.push('ok cut: in Node, as UNDERPEEL_CUT says: it takes more memory than the program in Rust');
    else if (nativeCut() === undefined) lines.push('ok cut: in Node, which takes more memory: this package has no program in Rust for this computer');
  } catch (e) {
    lines.push(stop(`cut: ${(e as Error).message}`));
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
      release: system, path: process.env['PATH'] ?? '', command: process.env['UNDERPEEL_COMMAND'],
      wsl: process.platform === 'linux' && (!!process.env['WSL_DISTRO_NAME'] || /microsoft/i.test(system)),
    }, values.names);
    if (failed) process.exitCode = 1;
    return text;
  },
};
