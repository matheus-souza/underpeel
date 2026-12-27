import { spawn } from 'node:child_process';
import { readFile, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { AGENTS, exists, INSIDE, NAMES } from './init.ts';

/** The file that `install.sh` puts in a version folder. */
const MARKER = '.underpeel-install';

/** Runs a program. With `show`, the person sees its output and answers it. */
function run(program: string, args: string[], show = false, env = process.env): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((done, fail) => {
    const child = spawn(program, args, { env, stdio: show ? 'inherit' : ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout?.setEncoding('utf8').on('data', (text: string) => { out += text; });
    child.stderr?.setEncoding('utf8').on('data', (text: string) => { err += text; });
    child.on('error', (e: NodeJS.ErrnoException) => fail(e.code === 'ENOENT' ? new Error(`${program} is not in PATH: the update needs it`) : e));
    child.on('close', code => done({ code, out, err }));
  });
}

interface Installation {
  version(): Promise<string>;
  /** Says if there is another version. It changes nothing. */
  check(): Promise<void>;
  update(): Promise<void>;
  /** The program and the first arguments of the version that is installed now. */
  command: [string, ...string[]];
}

/** A package of a release. Its own installer updates it, and keeps the version before. */
function fromInstaller(root: string, home: string): Installation {
  const link = join(home, '.local', 'bin', 'underpeel');
  const installer = async (mode: string) => {
    const { code } = await run('sh', [join(root, 'install.sh')], true, { ...process.env, UNDERPEEL_UPDATE: mode });
    if (code !== 0) throw new Error('the installer stopped: see its message above. The installed version is the same as before');
  };
  return {
    // Without the link, the installer creates it again.
    version: async () => realpath(link).then(path => basename(dirname(dirname(path))), () => 'no version'),
    check: () => installer('check'),
    update: () => installer('yes'),
    command: [link],
  };
}

function fromNpm(root: string): Installation {
  const version = async () => (JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as { version: string }).version;
  return {
    version,
    async check() {
      const { code, out, err } = await run('npm', ['view', 'underpeel', 'version']);
      if (code !== 0) throw new Error(`npm gives no version of underpeel.\n${err.trim()}`);
      const now = await version(), latest = out.trim();
      console.log(latest === now ? `underpeel: ${now} is installed already` : `underpeel: ${latest} is available, and ${now} is installed. Run: underpeel update`);
    },
    async update() {
      const wanted = process.env['UNDERPEEL_VERSION']?.replace(/^v/, '') || 'latest';
      // npm also takes the name of another package there.
      if (wanted !== 'latest' && !/^\d[0-9A-Za-z.+-]*$/.test(wanted)) throw new Error(`UNDERPEEL_VERSION is not a version: ${wanted}`);
      const { code } = await run('npm', ['install', '--global', `underpeel@${wanted}`], true);
      if (code !== 0) throw new Error('npm stopped: see its message above');
    },
    command: [process.execPath, join(root, 'dist', 'cli.js')],
  };
}

/** How this copy of underpeel was installed. `root` is the folder of its package.json. */
async function installation(root: string, home: string): Promise<Installation> {
  const folder = await realpath(root);
  if (await exists(join(folder, '..', MARKER))) {
    if (await realpath(join(home, '.local', 'share', 'underpeel')).catch(() => '') === resolve(folder, '..', '..')) return fromInstaller(folder, home);
    throw new Error('this underpeel is not in ~/.local/share/underpeel of this user. Update it with the user that installed it');
  }
  if (basename(dirname(folder)) !== 'node_modules') {
    throw new Error('this underpeel runs from the code. Run `git pull` and `npm ci` in its folder, and install it again');
  }
  const { out } = await run('npm', ['root', '--global']);
  if (await realpath(out.trim()).catch(() => '') === dirname(folder)) return fromNpm(folder);
  throw new Error('this underpeel is not a global installation of this npm. Change its version where it is declared, or use the npm that installed it');
}

/** Updates the skill in the home of each agent that has it. An agent without it stays without it. */
async function refresh([program, ...first]: Installation['command'], home: string): Promise<string[]> {
  const agents: string[] = [];
  for (const agent of NAMES) {
    if (await exists(join(home, AGENTS[agent].global, ...INSIDE)).catch(() => null)) agents.push('--agent', agent);
  }
  if (!agents.length) return [];
  const { code, out, err } = await run(program, [...first, 'init', '-g', ...agents]);
  const lines = out.split('\n').filter(line => /^(updated|skipped) /.test(line));
  return code === 0 || lines.length ? lines : [`The skill was not updated. Run: underpeel init -g\n${err.trim()}`];
}

export async function update({ root, home, check }: { root: string; home: string; check?: boolean | undefined }): Promise<string> {
  if (!isAbsolute(home)) throw new Error('the home folder is not known: set HOME');
  const installed = await installation(root, home);
  if (check) {
    await installed.check();
    return '';
  }
  const before = await installed.version();
  await installed.update();
  const now = await installed.version();
  const lines = await refresh(installed.command, home);
  if (now !== before) lines.push(`underpeel: ${before} -> ${now}. Restart your agent if it uses underpeel by MCP`);
  return lines.join('\n');
}

export const updateCommand: Command<string> = {
  plain: true,
  usage: ['update [--check]   installs the latest version and updates the skill. --check only says if there is one'],
  async run(args) {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { check: { type: 'boolean' } } });
    if (positionals.length) throw new UsageError('update takes no version. For one version: UNDERPEEL_VERSION=0.1.0 underpeel update');
    return update({ root: fileURLToPath(new URL('../../', import.meta.url)), home: homedir(), check: values.check });
  },
};
