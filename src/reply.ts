import { lstat, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { UsageError, usageOf, type Command } from './command.ts';
import { assertLocal } from './engine.ts';
import { explain, PRIVACY } from './failure.ts';
import { bytes, clip, fit } from './limit.ts';

interface Common { rest: string[]; help?: boolean; from?: number; out?: string }

/** Takes the options of every command out of the arguments, before the command reads them. */
function common(command: Command, args: string[]): Common {
  const { tokens } = parseArgs({
    args, strict: false, tokens: true,
    options: { help: { type: 'boolean', short: 'h' }, from: { type: 'string' }, out: { type: 'string' } },
  });
  const taken = new Set<number>();
  const result: Common = { rest: args };
  const plain = command.plain && !command.long?.(args);
  for (const token of tokens) {
    if (token.kind !== 'option') continue;
    const { name, index, value, inlineValue } = token;
    if (name === 'help') result.help = true;
    if (plain || (name !== 'from' && name !== 'out')) continue;
    if (value === undefined || value === '' || (!inlineValue && value.startsWith('-'))) {
      throw new UsageError(`--${name} needs ${name === 'out' ? 'a file' : 'a number'}`);
    }
    taken.add(index);
    if (!inlineValue) taken.add(index + 1);
    if (name === 'out') result.out = value;
    else {
      result.from = Number(value);
      if (!Number.isInteger(result.from) || result.from < 1) throw new UsageError('--from takes a number of 1 or more');
    }
  }
  result.rest = args.filter((_, i) => !taken.has(i));
  return result;
}

const occupied = (out: string): Error => new Error(`--out does not write over a file that exists: ${out}`);

const WHY: Record<string, string> = {
  ENOSPC: 'the disk is full.\nFree space on that disk, or use another path.',
  ENOENT: 'the folder does not exist.\nCreate the folder, or use another path.',
  EACCES: 'no permission.\nUse another folder.',
  EPERM: `no permission.\nUse another folder.${process.platform === 'darwin' ? PRIVACY : ''}`,
  EROFS: 'the disk is read-only.\nUse another folder.',
};

/** Writes the whole response to a new file. Returns where it went, its size and its first line. */
async function save(out: string, text: string): Promise<string> {
  const path = resolve(out);
  // `wx` fails on any path that is there, also a link: the .fig can never be written over.
  await writeFile(path, `${text}\n`, { flag: 'wx' }).catch(async (e: NodeJS.ErrnoException) => {
    if (e.code === 'EEXIST') throw occupied(out);
    // A full disk leaves a part of the file, which would stop the next try.
    await rm(path, { force: true }).catch(() => {});
    throw new Error(`cannot write ${out}: ${WHY[e.code ?? ''] ?? e.message}`, { cause: e });
  });
  const lines = text.split('\n');
  const isJson = /^[[{]/.test(text) && lines.length === 1;
  const size = `wrote ${path}: ${bytes(`${text}\n`)} bytes`;
  return isJson ? `${size} of JSON` : `${size}, ${lines.length} lines\n${lines[0]}`;
}

async function answer(command: Command, args: string[]): Promise<string> {
  const { rest, help, from, out } = common(command, args);
  if (help) return usageOf(command);
  if (out !== undefined) {
    if (from !== undefined) throw new UsageError('--out writes the whole response: do not add --from');
    assertLocal(out);
    // Before the command: reading the .fig is the slow step.
    if (await lstat(out).catch(() => undefined)) throw occupied(out);
  }
  const reply = await command.run(rest);
  const { full, map } = typeof reply === 'string' ? { full: reply, map: undefined } : reply;
  return fit(out === undefined ? map ?? full : await save(out, full), from);
}

/**
 * The only way to the response of a command, for the CLI and for MCP: no command text and no error message passes the
 * cap.
 */
export async function respond(command: Command, args: string[]): Promise<string> {
  try {
    return await answer(command, args);
  } catch (thrown) {
    const error = explain(thrown);
    if (error instanceof Error) error.message = clip(error.message);
    throw error;
  }
}
