import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { DesignNode } from './node.ts';

const MAX_OUTPUT = 512 * 1024 * 1024;

function command(): [string, string[]] {
  const custom = process.env['UNDERPEEL_ENGINE'];
  if (custom) return [custom, []];
  const manifest = createRequire(import.meta.url).resolve('@runkids/figlens/package.json');
  return [process.execPath, [join(dirname(manifest), 'bin', 'figlens.js')]];
}

function run(args: string[]): Promise<string> {
  const [bin, prefix] = command();
  return new Promise((resolve, reject) => {
    execFile(bin, [...prefix, ...args], { maxBuffer: MAX_OUTPUT }, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr.trim() || error.message));
      else resolve(stdout);
    });
  });
}

/** Reads one node with its instances expanded and its final geometry. */
export async function readNode(file: string, node: string): Promise<DesignNode> {
  const reply: unknown = JSON.parse(await run(['nodes', file, node]));
  const document = (reply as { document?: DesignNode }).document;
  if (!document?.id) throw new Error('the engine returned no document for this node');
  return document;
}
