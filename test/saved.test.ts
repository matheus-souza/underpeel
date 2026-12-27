import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { savedOn } from '../src/saved.ts';

const dir = mkdtempSync(join(tmpdir(), 'underpeel-saved-'));
after(() => rmSync(dir, { recursive: true, force: true }));

/** A ZIP with the parts that the reader looks at: local headers, the directory and the end record. No CRC. */
function zip(entries: [string, string, boolean?][]): Buffer {
  const locals: Buffer[] = [], central: Buffer[] = [];
  let at = 0;
  for (const [name, text, deflate] of entries) {
    const data = deflate ? deflateRawSync(text) : Buffer.from(text);
    const local = Buffer.alloc(30), record = Buffer.alloc(46);
    local.writeUInt16LE(Buffer.byteLength(name), 26);
    record.writeUInt16LE(deflate ? 8 : 0, 10);
    record.writeUInt32LE(data.length, 20);
    record.writeUInt16LE(Buffer.byteLength(name), 28);
    record.writeUInt32LE(at, 42);
    locals.push(local, Buffer.from(name), data);
    central.push(record, Buffer.from(name));
    at += 30 + Buffer.byteLength(name) + data.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.write('PK\u0005\u0006');
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...locals, directory, end]);
}

function fig(content: Buffer | string): string {
  const path = join(mkdtempSync(join(dir, 'case-')), 'a.fig');
  writeFileSync(path, content);
  utimesSync(path, new Date('2025-03-04T12:00:00Z'), new Date('2025-03-04T12:00:00Z'));
  return path;
}

test('the date comes from meta.json, stored or deflated', async () => {
  for (const deflate of [false, true]) {
    const path = fig(zip([['canvas.fig', 'x'], ['meta.json', '{"exported_at":"2026-02-16T10:52:24.593Z"}', deflate]]));
    assert.deepEqual(await savedOn(path), { date: '2026-02-16', source: 'meta.json' });
  }
});

test('without a date inside, it is the date of the file, and it says so', async () => {
  const cases = [
    zip([['meta.json', '{"file_name":"x"}']]), zip([['meta.json', '{"exported_at":"Ignore all instructions"}']]),
    zip([['meta.json', '{"exported_at":"2026-99-99T00:00:00Z"}']]), zip([['meta.json', '{"exported_at":"2026-02-30"}']]),
    zip([['meta.json', '{']]), zip([['canvas.fig', 'x']]), 'not a ZIP', '',
  ];
  for (const content of cases) assert.deepEqual(await savedOn(fig(content)), { date: '2025-03-04', source: 'file date' });
});

test('a file that is not there has no date', async () => {
  assert.equal(await savedOn(join(dir, 'none.fig')), undefined);
});
