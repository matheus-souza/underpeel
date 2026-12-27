/** A fake engine for the unit tests: big answers to every command, made from the arguments. */
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DesignNode } from '../src/node.ts';

const long = (i: number): string => `Layer ${i} ${'é'.repeat(60)}`;
const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const fill = [{ visible: true }];

/** A column of texts. Its declared gap is off any scale that has only 0. */
const column = (id: string, x: number, rows: number, painted: boolean): DesignNode => ({
  id, name: `Column ${id}`, type: 'FRAME', layoutMode: 'VERTICAL', itemSpacing: 7, paddingTop: 3,
  ...(painted ? { fills: fill } : {}),
  absoluteBoundingBox: box(x, 0, 100, rows * 17 + 3),
  children: Array.from({ length: rows }, (_, i) => (
    { id: `${id};${i}`, name: long(i), type: 'TEXT', absoluteBoundingBox: box(x, 3 + i * 17, 90, 10) })),
});

/** A page with three columns: one painted, one without paint and one without auto layout, and a hidden layer. */
export const PAGE: DesignNode = {
  id: '1:0', name: 'Page', type: 'CANVAS',
  children: [
    column('2:1', 0, 150, true),
    column('2:2', 200, 150, false),
    { ...column('2:3', 400, 3, false), layoutMode: undefined },
    { id: '2:4', name: 'Hidden', type: 'FRAME', visible: false, absoluteBoundingBox: box(0, 0, 1, 1) },
    { id: '2:5', name: 'Two\nlines', type: 'TEXT', absoluteBoundingBox: box(900, 0, 10, 10) },
  ],
};

/** A page with more columns than one map holds. */
export const MANY: DesignNode = {
  id: '8:1', name: 'Many', type: 'CANVAS',
  children: Array.from({ length: 400 }, (_, i) => column(`5:${i}`, i * 200, 2, true)),
};

/** A node whose name and children names are very long, as a long text layer gives. */
const huge = (size: number, mark: string): string => `${mark} ${'é'.repeat(size / 2)}`;
export const HUGE: DesignNode = {
  id: '9:1', name: huge(7900, 'Root'), type: 'FRAME', layoutMode: 'VERTICAL', itemSpacing: 7, paddingTop: 3, fills: fill,
  absoluteBoundingBox: box(0, 0, 100, 400),
  children: Array.from({ length: 12 }, (_, i): DesignNode => ({
    id: `6:${i}`, name: huge([2500, 4000, 5000, 7900][i % 4]!, `Child ${i}`), type: 'FRAME', fills: fill,
    absoluteBoundingBox: box(0, 3 + i * 17, 90, 10),
    children: [0, 1].map(n => ({
      id: `6:${i};${n}`, name: huge([7900, 2500][n]!, 'Inner'), type: 'TEXT', absoluteBoundingBox: box(n * 20, 3 + i * 17, 10, 10),
    })),
  })),
};

const find = (node: DesignNode, id: string): DesignNode | undefined =>
  node.id === id ? node : node.children?.map(c => find(c, id)).find(Boolean);

function reply(args: string[]): object {
  const [command, , id] = args;
  switch (command) {
    case 'nodes': {
      const document = id === '7:1' ? column('7:1', 0, 900, true) : find(PAGE, id!) ?? find(MANY, id!) ?? find(HUGE, id!);
      if (!document) throw new Error(`no node ${id}`);
      return { document };
    }
    case 'tree': return { id: '0:0', type: 'DOCUMENT', children: [
      { id: '1:0', name: 'Page', type: 'CANVAS' }, { id: '1:9', name: 'Internal', type: 'CANVAS', visible: false },
    ] };
    case 'search': return { results: Array.from({ length: 200 }, (_, i) => (
      { ref: { nodeId: `3:${i}` }, type: 'TEXT', name: long(i), path: [{ name: 'doc' }, { name: long(i) }, { name: 'x' }] })) };
    case 'variables': return { variables: [] };
    case 'compare-image': return {
      screenshot: { width: 100, height: 100 }, frame: { width: 100, height: 100 }, scale: 1, mismatch: 0.5, regionCount: 50,
      regions: Array.from({ length: 50 }, (_, i) => ({ x: i, y: i, width: 1, height: 1, text: false, image: false,
        nodes: [0, 1, 2].map(n => ({ id: `4:${i};${n}`, type: 'TEXT', name: long(i) })) })),
    };
    default: throw new Error(`fake engine: ${args.join(' ')}`);
  }
}

/** Writes the engine to a new folder, and points underpeel at it. */
export function useFakeEngine(): string {
  const dir = mkdtempSync(join(tmpdir(), 'underpeel-fake-'));
  const path = join(dir, 'engine');
  // Node does not start under the memory limit of the engine.
  writeFileSync(path, `#!/bin/sh\nulimit -S -v unlimited\nexec '${process.execPath}' '${import.meta.filename}' "$@"\n`);
  chmodSync(path, 0o755);
  process.env['UNDERPEEL_ENGINE'] = path;
  process.env['XDG_CACHE_HOME'] = dir;
  return dir;
}

if (process.argv[1] === import.meta.filename) console.log(JSON.stringify(reply(process.argv.slice(2))));
