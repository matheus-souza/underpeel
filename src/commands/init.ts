import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { access, chmod, lstat, mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { GUIDE, listAgents, loads, type KiroAgent } from '../kiro.ts';
import { mcpConfigs } from '../mcp-config.ts';
import { oneLine } from '../text.ts';

/** The folder of each agent that has its skills, in a project and in the home. `home` is the one that says the agent is present. */
export const AGENTS = {
  claude: { project: '.claude', global: '.claude', home: '.claude' },
  copilot: { project: '.github', global: '.copilot', home: '.copilot' },
  kiro: { project: '.kiro', global: '.kiro', home: '.kiro' },
  codex: { project: '.agents', global: '.agents', home: '.codex' },
  antigravity: { project: '.agents', global: '.agents', home: '.gemini/antigravity-cli' },
};
export type Agent = keyof typeof AGENTS;
export const NAMES = Object.keys(AGENTS) as Agent[];
export const INSIDE = ['skills', 'underpeel', 'SKILL.md'];

/** The last line of an installed skill. It tells an intact old version from a changed file. */
const MARK = /<!-- underpeel:sha256=([0-9a-f]{64}) -->\n$/;
const hash = (text: string): string => createHash('sha256').update(text).digest('hex');
export const isIntact = (content: string): boolean => {
  const mark = MARK.exec(content);
  return mark !== null && hash(content.slice(0, mark.index)) === mark[1];
};

export interface InitOptions {
  global?: boolean;
  agents?: string[];
  dryRun?: boolean;
  kiroAgents?: string[];
  /** The full path of the command of an installed package. */
  command?: string | undefined;
}

interface State { status: 'installed' | 'updated' | 'unchanged' | 'skipped'; reason?: string }

/** The skill of the package, as `init` writes it. */
export async function packagedSkill(): Promise<string> {
  const body = await readFile(new URL('../../skills/underpeel/SKILL.md', import.meta.url), 'utf8');
  return `${body}<!-- underpeel:sha256=${hash(body)} -->\n`;
}

export const exists = async (path: string) => lstat(path).catch((error: NodeJS.ErrnoException) => {
  if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
  throw error;
});

const READ_ONLY = 'the file is read-only. Allow writes to it, then run init again';
/** A rename would take the place of a file that a person protects. */
const writable = (file: string): Promise<boolean> => access(file, constants.W_OK).then(() => true, () => false);

/** What to do with `file`. No path in `guarded`, from the outside in, may be a symbolic link. */
async function inspect(file: string, guarded: string[], wanted: string): Promise<State> {
  for (const path of guarded) {
    const stats = await exists(path);
    if (!stats) return { status: 'installed' };
    if (stats.isSymbolicLink()) return { status: 'skipped', reason: `a symbolic link is in the way: ${path}. Remove it, then run init again` };
  }
  if (!(await lstat(file)).isFile()) return { status: 'skipped', reason: 'not a file. Move or delete it, then run init again' };
  const content = await readFile(file, 'utf8');
  if (content === wanted) return { status: 'unchanged' };
  if (isIntact(content)) {
    return await writable(file) ? { status: 'updated' } : { status: 'skipped', reason: READ_ONLY };
  }
  return { status: 'skipped', reason: 'changed by you. Move or delete the file, then run init again' };
}

/** Writes the whole file or nothing: a cut file would look like one that a person changed. */
async function replace(file: string, content: string, mode?: number): Promise<void> {
  const part = `${file}.${process.pid}.part`;
  // Outside the `try`: a file with this name that this process did not create stays.
  const handle = await open(part, 'wx');
  try {
    await handle.writeFile(content).finally(() => handle.close());
    if (mode !== undefined) await chmod(part, mode);
    await rename(part, file);
  } catch (error) {
    await rm(part, { force: true });
    throw error;
  }
}

async function detect(home: string): Promise<Agent[]> {
  const found: Agent[] = [];
  for (const agent of NAMES) if (await exists(join(home, AGENTS[agent].home))) found.push(agent);
  if (!found.length) {
    const folders = NAMES.map(agent => AGENTS[agent].home).join(', ');
    throw new UsageError(`no agent found in ${home} (${folders}). Use --agent ${NAMES.join('|')}`);
  }
  return found;
}

/** The name of an agent comes from a file name: it is data. */
const described = (agent: KiroAgent): string => `${oneLine(agent.name)} (${oneLine(agent.shown)})`;
const MAX_LISTED = 20;

interface KiroRequest { agents: KiroAgent[]; names: string[]; global: boolean; dryRun: boolean; home: string; cwd: string }

/** The agents that `--kiro-agent` names. A project agent wins over a home agent with the same name, as in Kiro. */
function choose(agents: KiroAgent[], names: string[]): KiroAgent[][] {
  return [...new Set(names)].map(name => {
    const all = agents.filter(agent => agent.name === name);
    if (!name || !all.length) throw new UsageError(`--kiro-agent: no Kiro custom agent named "${oneLine(name)}"`);
    const project = all.filter(agent => !agent.home);
    return project.length ? project : all;
  });
}

/** Adds the skill to the agents asked, and says which of the others do not declare it. */
async function kiroLines({ agents, names, global, dryRun, home, cwd }: KiroRequest): Promise<{ lines: string[]; failed: boolean }> {
  const entry = `skill://${global ? '~/' : ''}${join(AGENTS.kiro.project, ...INSIDE)}`;
  if (!agents.length) return { lines: [`Kiro custom agents do not load it on their own. For CLI 2, see ${GUIDE}#cli-2. For CLI 3 and the IDE: add "${entry}" to "resources"`], failed: false };
  const paths = [...new Set([cwd, home].map(base => join(base, AGENTS.kiro.project, ...INSIDE)))];
  const installed: string[] = [];
  for (const path of paths) if (await exists(path).catch(() => null)) installed.push(path);
  // With --dry-run, the file that this run would write counts too.
  const planned = join(global ? home : cwd, AGENTS.kiro.project, ...INSIDE);
  const files = dryRun ? [...installed, planned] : installed;
  const covered = (agent: KiroAgent) => !agent.problem && loads(agent.skills, files, home, cwd);

  const lines: string[] = [];
  let failed = false, limits = false;
  const chosen = choose(agents, names);
  for (const [first, second] of chosen) {
    const agent = first!;
    const skip = (reason: string) => {
      failed = true;
      lines.push(`skipped Kiro agent ${described(agent)}: ${reason}. It was not changed`);
    };
    limits ||= agent.limits;
    if (second) skip(`${oneLine(second.shown)} has the same name`);
    else if (agent.problem) skip(agent.problem);
    else if (covered(agent)) lines.push(`unchanged Kiro agent ${described(agent)}: it already loads the skill`);
    else if (agent.link) skip('it is a symbolic link');
    else if (agent.home && !global && resolve(home) !== resolve(cwd)) skip('a home agent takes the home skill: run init with -g');
    else if (!files.includes(planned)) skip('the skill is not installed');
    else if (!await writable(agent.file)) skip('the file is read-only');
    else {
      const content = agent.add(entry);
      if (content === null) skip('underpeel cannot add the entry safely. Add it by hand');
      else {
        try {
          if (!dryRun) await replace(agent.file, content, (await lstat(agent.file)).mode & 0o777);
          lines.push(`${dryRun ? 'would add' : 'added'} "${entry}" to ${oneLine(agent.shown)}`);
        } catch (error) {
          skip(`it cannot be written (${(error as NodeJS.ErrnoException).code ?? 'error'})`);
        }
      }
    }
  }

  const others = agents.filter(agent => !chosen.flat().includes(agent));
  const report: string[] = [];
  const missing = others.filter(agent => !agent.problem && !covered(agent));
  for (const agent of others) {
    if (agent.problem) report.push(`Kiro agent not read: ${oneLine(agent.shown)}: ${agent.problem}`);
  }
  for (const agent of missing) {
    limits ||= agent.limits;
    report.push(`Kiro agent without the skill: ${described(agent)}`);
  }
  if (report.length > MAX_LISTED) report.splice(MAX_LISTED, report.length, `and ${report.length - MAX_LISTED} more Kiro agents`);
  lines.push(...report);
  if (missing.length) {
    const flag = missing.every(agent => agent.home) ? ' -g' : '';
    lines.push(`Add it: underpeel init${flag} --agent kiro --kiro-agent <name>${flag ? '' : ' (with -g for an agent in ~)'}`);
  } else if (!report.length && !names.length) lines.push('All Kiro custom agents load the skill');
  lines.push(`skill:// is for Kiro CLI 3 and the IDE. For CLI 2, see ${GUIDE}#cli-2`);
  if (limits) lines.push(`An agent that limits tools or commands must also allow underpeel: see ${GUIDE}`);
  return { lines, failed };
}

/** Installs the skill that comes with the package, for the agents asked or found. */
export async function init(options: InitOptions, home: string, cwd: string): Promise<{ text: string; failed: boolean }> {
  const unknown = options.agents?.find(agent => !Object.hasOwn(AGENTS, agent));
  if (unknown !== undefined) throw new UsageError(`--agent takes ${NAMES.join(', ')}, not "${unknown}"`);
  if (!isAbsolute(home)) throw new Error('the home folder is not known: set HOME');
  const names = options.kiroAgents ?? [];
  const asked = options.agents?.length ? options.agents as Agent[] : await detect(home);
  // --kiro-agent is about Kiro, whatever --agent says.
  const agents = NAMES.filter(agent => asked.includes(agent) || (agent === 'kiro' && names.length > 0));
  const custom = agents.includes('kiro') ? await listAgents(home, cwd) : [];
  // A wrong name stops the command before the first write.
  choose(custom, names);
  const scope = options.global ? 'global' : 'project';

  const targets = new Map<string, Agent[]>();
  for (const agent of agents) {
    // In a project, Copilot reads .claude/skills too: one file serves both.
    const shared = agent === 'copilot' && !options.global && agents.includes('claude');
    const folder = AGENTS[shared ? 'claude' : agent][scope];
    targets.set(folder, [...targets.get(folder) ?? [], agent]);
  }

  const wanted = await packagedSkill();
  const lines: string[] = [];
  let failed = false;
  for (const [folder, served] of targets) {
    const relative = join(folder, ...INSIDE);
    const base = options.global ? home : cwd;
    const file = join(base, relative);
    // In a project, the repository is not trusted: nothing below it may be a link.
    // In the home, people link their agent folders, so only the skill itself is checked.
    const parts = [folder, ...INSIDE];
    const guarded = parts.map((_, i) => join(base, ...parts.slice(0, i + 1))).slice(options.global ? 2 : 0);
    let state: State;
    try {
      state = await inspect(file, guarded, wanted);
      if (!options.dryRun && (state.status === 'installed' || state.status === 'updated')) {
        await mkdir(dirname(file), { recursive: true });
        await replace(file, wanted);
      }
    } catch (error) {
      state = { status: 'skipped', reason: (error as Error).message };
    }
    failed ||= state.status === 'skipped';
    const planned = { installed: 'would install', updated: 'would update' } as Record<string, string>;
    const status = (options.dryRun && planned[state.status]) || state.status;
    lines.push(`${status} ${options.global ? file : relative} (${served.join(' and ')})${state.reason ? `: ${state.reason}` : ''}`);
  }
  if (agents.includes('kiro')) {
    const kiro = await kiroLines({ agents: custom, names, global: !!options.global, dryRun: !!options.dryRun, home, cwd });
    lines.push(...kiro.lines);
    failed ||= kiro.failed;
  }
  // An application with a window may not have the PATH of the shell: the configuration takes the full path.
  if (options.command && !(await mcpConfigs(home, cwd)).agents.size) {
    const config = { mcpServers: { underpeel: { command: options.command, args: ['mcp'] } } };
    lines.push('MCP, only for an agent that runs no commands. This configuration works without your PATH:', JSON.stringify(config));
  }
  return { text: lines.join('\n'), failed };
}

export const initCommand: Command<string> = {
  plain: true,
  usage: [`init [-g] [--agent ${NAMES.join('|')}] [--kiro-agent NAME]... [--dry-run]   install the skill for your agents`],
  async run(args) {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true,
      options: {
        global: { type: 'boolean', short: 'g' }, agent: { type: 'string', multiple: true }, 'dry-run': { type: 'boolean' },
        'kiro-agent': { type: 'string', multiple: true },
      },
    });
    if (positionals.length) throw new UsageError('init takes no file');
    const { text, failed } = await init(
      {
        global: values.global, agents: values.agent, dryRun: values['dry-run'], kiroAgents: values['kiro-agent'],
        command: process.env['UNDERPEEL_COMMAND'],
      },
      homedir(), process.cwd(),
    );
    if (failed) process.exitCode = 1;
    return text;
  },
};
