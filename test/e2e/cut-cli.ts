/** The answer of each command with the cut and with `UNDERPEEL_CUT=off` must be the same, byte by byte. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { cutDir } from './cut.ts';

const run = promisify(execFile);

/** Standard output, or else the exit code and the error, without the note that another test has the turn of the engine. */
export async function cli(args: string[], env: Record<string, string> = {}): Promise<string> {
  try {
    const done = await run(process.execPath, ['src/cli.ts', ...args], { env: { ...process.env, ...env }, maxBuffer: 64 * 1024 * 1024 });
    return done.stdout;
  } catch (error) {
    const { code, stderr } = error as { code: number; stderr: string };
    return `failed ${code}: ${stderr.replace(/^underpeel: waiting for another .*\n/, '')}`;
  }
}

interface Sample {
  file: string;
  /** A frame with components. */
  node: string;
  /** Two or more screens of one section, or of a list. */
  screens: string[];
}

/** The gap variables of `audit`, which are the only part that changes: a cut leaves out the deleted ones. */
const withoutGaps = (answer: string): string =>
  answer.replace(/^gap variables in this file: .*\n/m, '').replace(/"variables": ?\[[^\]]*\],?/, '');

export function compareCli({ file, node, screens }: Sample): void {
  const calls = [
    ['measure', file, node], ['measure', file, node, '--all', '--json'],
    ['props', file, node], ['props', file, node, '--expand', '--json'], ['props', file, screens[0]!],
    ['screens', file, ...screens], ['compare', file, ...screens], ['compare', file, ...screens, '--json'],
    ['audit', file, node], ['audit', file, screens[0]!, '--json'],
    ['find', file, 'a', '--node', node], ['find', file, 'a', '--node', node, '--type', 'component', '--json'],
    ['tree', file], ['tree', file, node, '--depth', '3'],
  ];
  for (const args of calls) {
    test(`${args.join(' ')}: the same with and without the cut`, async () => {
      const whole = await cli(args, { UNDERPEEL_CUT: 'off' });
      assert.ok(!whole.startsWith('failed'), whole);
      const same = args[0] === 'audit' ? withoutGaps : (answer: string): string => answer;
      assert.equal(same(await cli(args)), same(whole));
    });
  }

  test(`${file}: render and review are the same with and without the cut`, async () => {
    const dir = await cutDir();
    const out = join(dir, 'node.png');
    const images: Buffer[] = [], answers: string[] = [];
    for (const env of [{ UNDERPEEL_CUT: 'off' }, {}] as Record<string, string>[]) {
      answers.push(await cli(['render', file, node, out], env));
      images.push(await readFile(out));
      answers.push(await cli(['review', file, node, out, '--spacing'], env));
      // A capture that differs: another screen.
      await cli(['render', file, screens[0]!, join(dir, 'other.png')], env);
      answers.push(await cli(['review', file, screens[0]!, join(dir, 'other.png'), '--ignore', node, '--json'], env));
    }
    assert.ok(answers.slice(0, 2).every(answer => !answer.startsWith('failed')), answers.join('\n'));
    assert.deepEqual(answers.slice(3), answers.slice(0, 3));
    assert.ok(images[0]!.equals(images[1]!));
  });
}
