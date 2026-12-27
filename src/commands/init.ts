import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';

/** The folder of each agent, in a project and in the home. The home one also says the agent is present. */
const AGENTS = {
  claude: { project: '.claude', global: '.claude' },
  copilot: { project: '.github', global: '.copilot' },
  kiro: { project: '.kiro', global: '.kiro' },
};
type Agent = keyof typeof AGENTS;
const NAMES = Object.keys(AGENTS) as Agent[];
const INSIDE = ['skills', 'underpeel', 'SKILL.md'];

/** The last line of an installed skill. It tells an intact old version from a changed file. */
const MARK = /<!-- underpeel:sha256=([0-9a-f]{64}) -->\n$/;
const hash = (text: string): string => createHash('sha256').update(text).digest('hex');
const isIntact = (content: string): boolean => {
  const mark = MARK.exec(content);
  return mark !== null && hash(content.slice(0, mark.index)) === mark[1];
};

export interface InitOptions { global?: boolean; agents?: string[]; dryRun?: boolean }

interface State { status: 'installed' | 'updated' | 'unchanged' | 'skipped'; reason?: string }

const exists = async (path: string) => lstat(path).catch((error: NodeJS.ErrnoException) => {
  if (error.code === 'ENOENT') return null;
  throw error;
});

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
  if (isIntact(content)) return { status: 'updated' };
  return { status: 'skipped', reason: 'changed by you. Move or delete the file, then run init again' };
}

/** Writes the whole file or nothing: a cut file would look like one that a person changed. */
async function replace(file: string, content: string): Promise<void> {
  const part = `${file}.${process.pid}.part`;
  try {
    await writeFile(part, content, { flag: 'wx' });
    await rename(part, file);
  } catch (error) {
    await rm(part, { force: true });
    throw error;
  }
}

async function detect(home: string): Promise<Agent[]> {
  const found: Agent[] = [];
  for (const agent of NAMES) if (await exists(join(home, AGENTS[agent].global))) found.push(agent);
  if (!found.length) {
    const folders = NAMES.map(agent => AGENTS[agent].global).join(', ');
    throw new UsageError(`no agent found in ${home} (${folders}). Use --agent ${NAMES.join('|')}`);
  }
  return found;
}

/** Installs the skill that comes with the package, for the agents asked or found. */
export async function init(options: InitOptions, home: string, cwd: string): Promise<{ text: string; failed: boolean }> {
  const unknown = options.agents?.find(agent => !Object.hasOwn(AGENTS, agent));
  if (unknown !== undefined) throw new UsageError(`--agent takes ${NAMES.join(', ')}, not "${unknown}"`);
  if (!isAbsolute(home)) throw new Error('the home folder is not known: set HOME');
  const asked = options.agents?.length ? options.agents as Agent[] : await detect(home);
  const agents = NAMES.filter(agent => asked.includes(agent));
  const scope = options.global ? 'global' : 'project';

  const targets = new Map<string, Agent[]>();
  for (const agent of agents) {
    // In a project, Copilot reads .claude/skills too: one file serves both.
    const shared = agent === 'copilot' && !options.global && agents.includes('claude');
    const folder = AGENTS[shared ? 'claude' : agent][scope];
    targets.set(folder, [...targets.get(folder) ?? [], agent]);
  }

  const body = await readFile(new URL('../../skills/underpeel/SKILL.md', import.meta.url), 'utf8');
  const wanted = `${body}<!-- underpeel:sha256=${hash(body)} -->\n`;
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
    const path = `${options.global ? '~/' : ''}${join(AGENTS.kiro[scope], ...INSIDE)}`;
    lines.push(`Kiro custom agents do not load it on their own: add "skill://${path}" to "resources"`);
  }
  return { text: lines.join('\n'), failed };
}

export const initCommand: Command<string> = {
  plain: true,
  usage: [`init [-g] [--agent ${NAMES.join('|')}] [--dry-run]   install the skill for your agents`],
  async run(args) {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true,
      options: { global: { type: 'boolean', short: 'g' }, agent: { type: 'string', multiple: true }, 'dry-run': { type: 'boolean' } },
    });
    if (positionals.length) throw new UsageError('init takes no file');
    const { text, failed } = await init(
      { global: values.global, agents: values.agent, dryRun: values['dry-run'] }, homedir(), process.cwd(),
    );
    if (failed) process.exitCode = 1;
    return text;
  },
};
