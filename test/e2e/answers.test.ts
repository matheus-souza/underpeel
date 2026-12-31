import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { promisify } from 'node:util';

const run = promisify(execFile);
const dir = mkdtempSync(join(tmpdir(), 'underpeel-answers-e2e-'));
after(() => rmSync(dir, { recursive: true, force: true }));

test('the second command gives the same without the engine, and a new file is read again', async () => {
  const cache = join(dir, 'cache'), file = join(dir, 'a.fig');
  mkdirSync(cache);
  // The engine that is there already, with no other download.
  const engines = join(process.env['XDG_CACHE_HOME'] || join(homedir(), '.cache'), 'figlens');
  if (existsSync(engines)) symlinkSync(engines, join(cache, 'figlens'));
  copyFileSync('samples/simple-design-system.fig', file);
  const env = { ...process.env, XDG_CACHE_HOME: cache, UNDERPEEL_CACHE: '', UNDERPEEL_DEBUG: '1' };
  const cli = (...args: string[]) => run(process.execPath, ['src/cli.ts', ...args], { env, maxBuffer: 1e8 });
  for (const args of [['measure', file, '321:9427'], ['props', file, '321:9427'], ['screens', file, '227:17739']]) {
    const first = await cli(...args), second = await cli(...args);
    assert.match(first.stderr, /engine on/);
    assert.doesNotMatch(second.stderr, /engine on/);
    assert.equal(second.stdout, first.stdout);
  }
  copyFileSync('samples/simple-design-system.fig', file);
  assert.match((await cli('measure', file, '321:9427')).stderr, /engine on/);
  assert.match((await cli('cache', '--clear')).stdout, /^removed \d+ saved answers/);
  assert.deepEqual(readdirSync(join(cache, 'underpeel', 'answers')), []);
});
