// Compares our measures with values published in the code of real design systems.
// `npm run validate` checks each design system. `npm run validate -- <name>` checks one.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readNode } from '../src/engine.ts';
import { compare, instances, report, type Reference } from './compare.ts';

interface References {
  designSystems: { name: string; file: string; optional?: boolean; references: Reference[] }[];
  notValidated: { name: string; reason: string }[];
}

const root = join(import.meta.dirname, '..');
const { designSystems, notValidated } = JSON.parse(readFileSync(join(import.meta.dirname, 'references.json'), 'utf8')) as References;

async function validate({ name, file, optional, references }: References['designSystems'][number]): Promise<boolean> {
  if (!existsSync(join(root, file))) {
    console.log(`${name}: skipped, ${file} is missing (run \`npm run samples${optional ? ':large' : ''}\`)`);
    return optional === true;
  }
  const results = compare(instances(await readNode(join(root, file), '0:0')), references);
  console.log(report(name, results).join('\n'));
  return results.every(r => r.status === 'match' || r.status === 'known');
}

const only = process.argv[2];
if (only === undefined) {
  // One process each: a large file needs gigabytes of memory, and a process gives it back only when it ends.
  for (const { name } of designSystems) {
    const { status } = spawnSync(process.execPath, [import.meta.filename, name], { stdio: 'inherit' });
    if (status !== 0) process.exitCode = 1;
  }
  for (const { name, reason } of notValidated) console.log(`${name}: not validated, ${reason}`);
} else {
  const system = designSystems.find(s => s.name === only);
  if (!system) throw new Error(`no design system named ${only}`);
  try {
    if (!await validate(system)) process.exitCode = 1;
  } catch (error) {
    // A killed engine leaves a message with the command only: it usually means there was not enough memory.
    console.log(`${only}: not read, ${(error as Error).message.split('\n')[0]}`);
    process.exitCode = 1;
  }
}
