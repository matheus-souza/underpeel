import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { loadConfig } from '../src/config.ts';

const root = mkdtempSync(join(tmpdir(), 'underpeel-config-'));
after(() => rmSync(root, { recursive: true, force: true }));

function folder(content?: unknown): string {
  const dir = mkdtempSync(join(root, 'case-'));
  if (content !== undefined) writeFileSync(join(dir, 'underpeel.json'), typeof content === 'string' ? content : JSON.stringify(content));
  return dir;
}

test('finds underpeel.json in the current folder or above', async () => {
  const dir = folder({ scale: [0, 4, 8] });
  const deep = join(dir, 'a', 'b');
  mkdirSync(deep, { recursive: true });
  for (const cwd of [dir, deep]) {
    assert.deepEqual(await loadConfig(undefined, cwd), { path: join(dir, 'underpeel.json'), config: { scale: [0, 4, 8] } });
  }
});

test('--config points to another file, relative to the current folder', async () => {
  const dir = folder({ scale: [1] });
  writeFileSync(join(dir, 'other.json'), '{"scale":[2]}');
  assert.deepEqual((await loadConfig('other.json', dir)).config, { scale: [2] });
});

test('a missing file says what to create', async () => {
  await assert.rejects(loadConfig(undefined, folder()), /no underpeel\.json .*Create .*"scale"/);
  await assert.rejects(loadConfig('nope.json', folder()), /cannot read .*nope\.json/);
});

test('reads profiles in the format of the spec', async () => {
  const config = { scale: [0, 4], profiles: { android: { Button: { top: 4, bottom: 4 } } } };
  assert.deepEqual((await loadConfig(undefined, folder(config))).config, config);
});

test('files can point out of the folder', async () => {
  const config = { files: { Ab12: '../designs/app.fig' } };
  assert.deepEqual((await loadConfig(undefined, folder(config))).config, config);
});

test('an unknown field or an invalid value fails with the path of the field', async () => {
  const cases: [unknown, RegExp][] = [
    ['{', /invalid JSON/],
    [[], /underpeel\.json: expected an object/],
    [{ scales: [4] }, /: scales: unknown field/],
    [{ scale: 4 }, /: scale: expected a non-empty list/],
    [{ scale: [] }, /: scale: expected a non-empty list/],
    [{ scale: [4, '8'] }, /: scale\[1\]: expected a number of 0 or more/],
    [{ scale: [-4] }, /: scale\[0\]: expected a number of 0 or more/],
    ['{"scale":[1e999]}', /: scale\[0\]: expected a number of 0 or more/],
    [{ files: [] }, /: files: expected an object/],
    [{ files: { 'figma.com/design/k': 'a.fig' } }, /: files\.figma\.com\/design\/k: expected the key of a Figma file/],
    [{ files: { k: 1 } }, /: files\.k: expected a path to a \.fig/],
    [{ files: { k: '' } }, /: files\.k: expected a path to a \.fig/],
    [{ files: { k: 'https://example.com/a.fig' } }, /underpeel\.json: underpeel reads and writes only local files: https:/],
    [{ profiles: [] }, /: profiles: expected an object/],
    [{ profiles: { android: 1 } }, /: profiles\.android: expected an object/],
    [{ profiles: { android: { Button: null } } }, /: profiles\.android\.Button: expected an object/],
    [{ profiles: { android: { Button: { start: 4 } } } }, /: profiles\.android\.Button\.start: unknown field/],
    [{ profiles: { android: { Button: { top: '4' } } } }, /: profiles\.android\.Button\.top: expected a number of 0 or more/],
  ];
  for (const [content, message] of cases) {
    await assert.rejects(loadConfig(undefined, folder(content)), message);
  }
});

test('every error of underpeel.json is one line', async () => {
  const cases = [
    '{\n  "scale": [\n    x\n  ]\n}',
    { 'sca\nle': 1 },
    { profiles: { 'and\nroid': 1 } },
    { profiles: { android: { 'But\nton': { top: -1 } } } },
    { profiles: { android: { Button: { 'to\np': 1 } } } },
  ];
  for (const content of cases) {
    await assert.rejects(loadConfig(undefined, folder(content)), (e: Error) => !/[\n\u2028]/.test(e.message));
  }
});
