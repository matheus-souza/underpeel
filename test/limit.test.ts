import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fit, MAX_BYTES } from '../src/limit.ts';

const bytes = (text: string): number => Buffer.byteLength(text);
/** The CLI adds a line break to the text. */
const fits = (text: string): boolean => bytes(`${text}\n`) <= MAX_BYTES;
const next = (text: string): number | undefined => {
  const found = /add --from (\d+)/.exec(text);
  return found ? Number(found[1]) : undefined;
};

/** Every page of a text, in order. */
function pages(text: string): string[] {
  const out: string[] = [];
  for (let from: number | undefined = 1; from !== undefined; from = next(out.at(-1)!)) out.push(fit(text, from));
  return out;
}

test('the cap is 16,000 bytes', () => assert.equal(MAX_BYTES, 16_000));

test('a text inside the cap does not change', () => {
  const text = `head\n${'x'.repeat(MAX_BYTES - 6)}`;
  assert.equal(fit(text), text);
});

test('a long text comes in pages of whole lines, with all lines once', () => {
  const body = Array.from({ length: 3000 }, (_, i) => `line ${i} é→`);
  const found = pages(['summary', ...body].join('\n'));
  assert.ok(found.length > 2);
  assert.ok(found.every(fits));
  assert.match(found[0]!, /^summary\nline 0 é→\n/);
  assert.match(found[0]!, /\nincomplete: lines 1 to \d+ of 3000: add --from \d+$/);
  assert.match(found.at(-1)!, /\nincomplete: lines \d+ to 3000 of 3000$/);
  assert.deepEqual(found.flatMap(page => page.split('\n').slice(1, -1)), body);
});

test('a page that starts inside a group repeats the line of the group', () => {
  const text = ['summary', 'Group [1:2]', ...Array.from({ length: 2000 }, (_, i) => `  spacing ${i}`)].join('\n');
  const [, second] = pages(text);
  assert.match(second!, /^summary\nGroup \[1:2\] \(continued\)\n {2}spacing \d+\n/);
});

test('a line longer than the cap is cut and said, and the lines around it stay', () => {
  const text = fit(`summary\nshort\n${'y'.repeat(MAX_BYTES * 2)}\nlast`);
  assert.ok(fits(text));
  assert.match(text, new RegExp(`^summary\\nshort\\ny+ … \\(cut: ${MAX_BYTES * 2} bytes in all\\)\\nlast$`));
  assert.ok(fits(fit('z'.repeat(MAX_BYTES * 2))));
});

test('no page passes the cap, whatever the sizes of the summary, the group and the lines', () => {
  const sizes = [10, 2500, 3900, 4000, 4100, 5000, 7900, 8000, 8100, 17_000];
  const line = (size: number): string => 'é'.repeat(size / 2);
  for (const head of sizes) {
    for (const group of sizes) {
      for (const inner of sizes) {
        const text = [line(head), `G ${line(group)}`, ...Array.from({ length: 6 }, () => `  ${line(inner)}`), line(inner)].join('\n');
        for (let from = 1; from !== undefined;) {
          const page = fit(text, from);
          assert.ok(fits(page), `head ${head}, group ${group}, line ${inner}, from ${from}: ${bytes(page)} bytes`);
          const after = next(page);
          assert.ok(after === undefined || after > from, 'a page moves on');
          from = after!;
        }
      }
    }
  }
});

test('a long line shows its start, whole characters only, and its size', () => {
  for (const start of ['', 'a', 'ab', 'abc']) {
    const cause = `${start}${'😀'.repeat(MAX_BYTES)}`;
    const text = fit(`engine failed: ${cause}`);
    assert.ok(fits(text));
    assert.ok(text.startsWith(`engine failed: ${start}😀😀`));
    assert.ok(!text.includes('\uFFFD'));
    assert.match(text, new RegExp(` … \\(cut: ${bytes(`engine failed: ${cause}`)} bytes in all\\)$`));
  }
});

test('--from past the end is an error, also on a short text', () => {
  assert.throws(() => fit('summary\none', 3), /--from is past the end: there are 1 lines/);
  assert.equal(fit('summary\none\ntwo', 2), 'summary\ntwo\nincomplete: lines 2 to 2 of 2');
});

const items = Array.from({ length: 900 }, (_, i) => ({ id: `1:${i}`, name: `é${'n'.repeat(40)}` }));
interface Cut { incomplete: { from: number; to: number; of: number; next?: number }; items?: unknown[]; regions?: unknown[]; total?: number }

/** Every item of a JSON list, page by page. */
function all(json: string, list: 'items' | 'regions'): unknown[] {
  const out: unknown[] = [];
  for (let from: number | undefined = 1; from !== undefined;) {
    const text = fit(json, from);
    assert.ok(fits(text), `${bytes(text)} bytes`);
    const page = JSON.parse(text) as Cut;
    out.push(...page[list]!);
    from = page.incomplete.next;
  }
  return out;
}

test('a long JSON list stays valid JSON, says that it is incomplete and gives all items', () => {
  const json = JSON.stringify(items);
  const first = JSON.parse(fit(json)) as Cut;
  assert.equal(first.incomplete.of, 900);
  assert.equal(first.incomplete.from, 1);
  assert.deepEqual(all(json, 'items'), items);
});

test('in a JSON object the largest list is cut, and the other fields stay', () => {
  const json = JSON.stringify({ total: 7, warnings: ['a'], regions: items });
  const first = JSON.parse(fit(json)) as Cut & { warnings: string[] };
  assert.deepEqual([first.total, first.warnings], [7, ['a']]);
  assert.deepEqual(all(json, 'regions'), items);
});

test('a JSON item or a JSON field larger than the cap is left out and said', () => {
  const big = 'b'.repeat(MAX_BYTES * 2);
  const item = fit(JSON.stringify([{ a: 1 }, { big }]));
  assert.ok(fits(item));
  assert.deepEqual((JSON.parse(item) as { items: unknown[] }).items, [{ a: 1 }, { leftOut: JSON.stringify({ big }).length }]);
  const field = fit(JSON.stringify({ big }));
  assert.ok(fits(field));
  assert.ok((JSON.parse(field) as { incomplete: unknown }).incomplete);
});

test('a text that only looks like JSON is paged as text', () => {
  const text = fit(['[1:2] head', ...Array.from({ length: 3000 }, () => 'line line')].join('\n'));
  assert.match(text, /^\[1:2\] head\n/);
  assert.match(text, /add --from \d+$/);
});
