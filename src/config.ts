import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { assertLocal } from './engine.ts';
import type { Side } from './measure.ts';
import { oneLine } from './text.ts';

export interface Config {
  /** The key of a file in Figma, then the local .fig of it, from the folder of underpeel.json. */
  files?: Record<string, string>;
  /** The spacing values the app accepts. */
  scale?: number[];
  /** Platform, then component, then the inset the component already has in code. A missing side is 0. */
  profiles?: Record<string, Record<string, Partial<Record<Side, number>>>>;
}

const NAME = 'underpeel.json';
const SIDES = ['top', 'right', 'bottom', 'left'];

/** The text of the file, or null when it does not exist. */
async function read(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new Error(`cannot read ${path}: ${(error as Error).message}`, { cause: error });
  }
}

async function find(cwd: string): Promise<{ path: string; text: string } | null> {
  for (let dir = resolve(cwd); ; dir = dirname(dir)) {
    const path = join(dir, NAME);
    const text = await read(path);
    if (text !== null) return { path, text };
    if (dir === dirname(dir)) return null;
  }
}

function object(value: unknown, field: string): [string, unknown][] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${field && `${field}: `}expected an object`);
  }
  return Object.entries(value);
}

function amount(value: unknown, field: string): void {
  if (!Number.isFinite(value) || (value as number) < 0) throw new Error(`${field}: expected a number of 0 or more`);
}

function validate(value: unknown): Config {
  for (const [key, field] of object(value, '')) {
    if (key === 'scale') {
      if (!Array.isArray(field) || !field.length) throw new Error('scale: expected a non-empty list of numbers');
      field.forEach((n, i) => amount(n, `scale[${i}]`));
    } else if (key === 'files') {
      for (const [name, path] of object(field, key)) {
        if (!/^[A-Za-z0-9]+$/.test(name)) throw new Error(`files.${name}: expected the key of a Figma file, as in figma.com/design/<key>`);
        if (typeof path !== 'string' || !path) throw new Error(`files.${name}: expected a path to a .fig`);
        assertLocal(path);
      }
    } else if (key === 'profiles') {
      for (const [platform, components] of object(field, key)) {
        for (const [component, sides] of object(components, `profiles.${platform}`)) {
          const path = `profiles.${platform}.${component}`;
          for (const [side, n] of object(sides, path)) {
            if (!SIDES.includes(side)) throw new Error(`${path}.${side}: unknown field`);
            amount(n, `${path}.${side}`);
          }
        }
      }
    } else {
      throw new Error(`${key}: unknown field`);
    }
  }
  return value as Config;
}

type Loaded = { path: string; config: Config };

/** Reads and validates `explicit`, or the nearest underpeel.json in `cwd` or above. */
export async function loadConfig(explicit?: string, cwd = process.cwd()): Promise<Loaded> {
  const loaded = await findConfig(explicit, cwd);
  if (!loaded) throw new Error(`no ${NAME} in this folder or above. Create one like {"scale": [0, 4, 8, 16, 24, 32]}`);
  return loaded;
}

/** Like `loadConfig`, but null when no file was asked for and there is none. */
export async function findConfig(explicit?: string, cwd = process.cwd()): Promise<Loaded | null> {
  let found: { path: string; text: string } | null;
  if (explicit === undefined) {
    found = await find(cwd);
  } else {
    const path = resolve(cwd, explicit);
    const text = await read(path);
    if (text === null) throw new Error(`cannot read ${path}: no such file`);
    found = { path, text };
  }
  if (!found) return null;
  try {
    return { path: found.path, config: validate(JSON.parse(found.text)) };
  } catch (error) {
    const kind = error instanceof SyntaxError ? 'invalid JSON: ' : '';
    // Names and snippets from the file can have line breaks.
    throw new Error(oneLine(`${found.path}: ${kind}${(error as Error).message}`), { cause: error });
  }
}
