import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cutMessage as cutOnly, LISTED, PAGES, VARIABLES, type Cut } from '../src/fig/cut-message.ts';
import { FigFormatError } from '../src/fig/error.ts';
import { parseSchema, Reader } from '../src/fig/kiwi.ts';
import { canvasBytes, encode, entry, guid, node, schemaBytes, SPEC, writeFig, type Spec } from './fig-fixture.ts';
import { cutKind } from '../src/failure.ts';
import { cutInBoth, NATIVE, runNative } from './native.ts';

const dir = mkdtempSync(join(tmpdir(), 'underpeel-'));
after(() => rmSync(dir, { recursive: true, force: true }));
let made = 0;
/** The cut of a message, after a check that the Rust program gives the same. */
function cutMessage(message: Buffer, ids: string[], spec = SPEC): Cut {
  if (NATIVE !== undefined) {
    const file = writeFig(join(dir, 'a.fig'), [entry('canvas.fig', canvasBytes(message, { spec }))]);
    const out = join(dir, `${made++}.fig`);
    cutInBoth(file, ids, out);
    rmSync(out, { force: true });
  }
  return cutOnly(message, parseSchema(schemaBytes(spec)), ids);
}
const ref = (id: string) => ({ guid: guid(id) });
const blob = (byte: number) => ({ bytes: [byte, byte] });

const DOCUMENT = node('0:0', 'DOCUMENT');
const PAGE = node('0:1', 'CANVAS', '0:0');
/** Two pages, a screen with one text, and another screen. */
const BASE = [DOCUMENT, PAGE, node('0:2', 'CANVAS', '0:0'),
  node('1:1', 'FRAME', '0:1'), node('1:2', 'TEXT', '1:1'), node('2:1', 'FRAME', '0:1'), node('2:2', 'TEXT', '2:1')];
const CANVASES = ['0:0', '0:1', '0:2'];

/** The cut of the nodes is the cut that the encoder writes with those nodes and blobs. */
function check(nodes: object[], ids: string[], kept: string[], blobs?: { all: number; used: number[] }, more: object = {}): void {
  const list = blobs && Array.from({ length: blobs.all }, (_, i) => blob(i + 1));
  const message = { sessionID: 7, nodeChanges: nodes, ...(list && { blobs: list }), ...more, pasteKey: 'x' };
  const result = cutMessage(encode(message), ids);
  assert.ok(result.cut, result.cut ? '' : result.reason);
  const stay = nodes.filter(n => {
    const { sessionID, localID } = (n as { guid: { sessionID: number; localID: number } }).guid;
    return kept.includes(`${sessionID}:${localID}`);
  });
  const expected = {
    ...message, nodeChanges: stay,
    ...(list && { blobs: list.map((one, i) => blobs.used.includes(i) ? one : { bytes: [] }) }),
  };
  assert.deepEqual(result.message, encode(expected));
  assert.deepEqual(result.nodes, { kept: stay.length, total: nodes.length });
  assert.deepEqual(result.blobs, { kept: blobs?.used.length ?? 0, total: blobs?.all ?? 0 });
}

test('a node stays with its descendants and its ancestors, and the pages stay without their children', () => {
  check(BASE, ['1:1'], [...CANVASES, '1:1', '1:2']);
  check(BASE, ['2:2'], [...CANVASES, '2:1', '2:2']);
  check(BASE, ['1-2', '2:2'], [...CANVASES, '1:1', '1:2', '2:1', '2:2']);
  check(BASE, ['1:1', '1:1'], [...CANVASES, '1:1', '1:2']);
});

test('a page or the document that is asked keeps all of its descendants', () => {
  check(BASE, ['0:1'], ['0:0', '0:1', '0:2', '1:1', '1:2', '2:1', '2:2']);
  check(BASE, ['0:0'], ['0:0', '0:1', '0:2', '1:1', '1:2', '2:1', '2:2']);
  check([...BASE, node('3:1', 'FRAME', '0:2')], ['0:2'], [...CANVASES, '3:1']);
});

test('a referred node stays with its subtree, also from a component to another', () => {
  const nodes = [
    ...BASE,
    node('3:1', 'INSTANCE', '0:1', { symbol: ref('4:1') }),
    node('4:1', 'SYMBOL', '0:2'), node('4:2', 'INSTANCE', '4:1', { symbol: ref('5:1') }),
    node('5:1', 'SYMBOL', '0:2'), node('5:2', 'TEXT', '5:1'),
  ];
  check(nodes, ['3:1'], [...CANVASES, '3:1', '4:1', '4:2', '5:1', '5:2']);
});

test('a key brings the node that has it, and an own key is not a reference', () => {
  const nodes = [
    ...BASE,
    node('3:1', 'FRAME', '0:1', { key: 'own', refs: [{ key: 'style' }, { key: 'of a library' }] }),
    node('4:1', 'TEXT', '0:2', { key: 'style' }),
    node('5:1', 'TEXT', '0:2', { key: 'own' }),
  ];
  check(nodes, ['3:1'], [...CANVASES, '3:1', '4:1']);
});

test('the pages are read too, and a referred page keeps no child', () => {
  const nodes = [DOCUMENT, node('0:1', 'CANVAS', '0:0', { refs: [ref('9:1')] }), node('0:2', 'CANVAS', '0:0'),
    node('1:1', 'FRAME', '0:1', { refs: [ref('0:2')] }), node('2:1', 'FRAME', '0:2'), node('9:1', 'TEXT', '0:2')];
  check(nodes, ['1:1'], ['0:0', '0:1', '0:2', '1:1', '9:1']);
});

test('the fields that no response shows are not followed', () => {
  const nodes = [
    ...BASE,
    node('3:1', 'FRAME', '0:1', {
      detachedSymbolId: guid('1:1'), handoffStatusMap: [ref('2:1')], editInfo: ref('2:2'),
      prototypeInteractions: [{ hyperlink: ref('1:2') }],
    }),
  ];
  check(nodes, ['3:1'], [...CANVASES, '3:1']);
});

test('the destination of an interaction stays with its ancestors and blobs, without children and references', () => {
  const nodes = [
    ...BASE,
    node('3:1', 'FRAME', '0:1', { prototypeInteractions: [{ destination: { guid: guid('4:2'), key: 'k', styleBlob: 2 } }] }),
    node('4:1', 'FRAME', '0:2', { commandsBlob: 3 }),
    node('4:2', 'FRAME', '4:1', { symbol: ref('1:1'), commandsBlob: 0, prototypeInteractions: [{ destination: ref('2:1') }] }),
    node('4:3', 'TEXT', '4:2'),
    node('5:1', 'TEXT', '0:2', { key: 'k' }),
  ];
  check(nodes, ['3:1'], [...CANVASES, '3:1', '4:1', '4:2'], { all: 5, used: [0, 2, 3] });
});

test('the used blobs stay in their position, and the others are empty', () => {
  const nodes = [
    ...BASE,
    node('3:1', 'FRAME', '0:1', { commandsBlob: 3, glyphBlobs: [1, 5], refs: [{ styleBlob: 4 }] }),
    node('4:1', 'TEXT', '0:2', { commandsBlob: 0 }),
  ];
  check(nodes, ['3:1'], [...CANVASES, '3:1'], { all: 7, used: [1, 3, 4, 5] });
  // A position out of the list is as it was in the file.
  check(nodes, ['3:1'], [...CANVASES, '3:1'], { all: 2, used: [1] }, { blobBaseIndex: 0 });
});

test('a Blob that is a struct is empty as one byte', () => {
  const spec: Spec = SPEC.map(d => d[0] === 'Blob' ? ['Blob', 1, d[2]] : d);
  const result = cutMessage(encode({ nodeChanges: [DOCUMENT], blobs: [blob(1)] }, spec), ['9:9'], spec);
  assert.ok(result.cut);
  assert.deepEqual(result.message, encode({ nodeChanges: [DOCUMENT], blobs: [{ bytes: [] }] }, spec));
});

test('a node, a layer of an instance and a reference that are not in the file are not errors', () => {
  check(BASE, ['9:9'], CANVASES);
  const nodes = [...BASE, node('3:1', 'INSTANCE', '0:1', { symbol: ref('9:9'), refs: [{ key: 'none' }] })];
  check(nodes, ['I3:1;9:9'], [...CANVASES, '3:1']);
  check(nodes, ['I3:1;1:1', 'I9:9;9:8'], [...CANVASES, '3:1', '1:1', '1:2']);
});

test('cycles of parents and of components end', () => {
  const nodes = [
    DOCUMENT, PAGE,
    node('1:1', 'FRAME', '1:2'), node('1:2', 'FRAME', '1:1'),
    node('2:1', 'SYMBOL', '0:1', { symbol: ref('3:1') }), node('3:1', 'SYMBOL', '0:1', { symbol: ref('2:1') }),
    node('4:1', 'FRAME', '4:1'),
  ];
  check(nodes, ['1:1'], ['0:0', '0:1', '1:1', '1:2']);
  check(nodes, ['2:1'], ['0:0', '0:1', '2:1', '3:1']);
  check(nodes, ['4:1'], ['0:0', '0:1', '4:1']);
});

test('two records of one id both stay', () => {
  check([...BASE, node('1:1', 'FRAME', '0:2', { name: 'again' })], ['1:1'], [...CANVASES, '1:1', '1:2']);
});

test('every type of value is read', () => {
  const all = { visible: true, phase: 1, x: 0, y: -1.5, delta: -300, big: 1, huge: 1, mask: [0, 1, 2], deeper: { delta: 2 } };
  check([...BASE, node('3:1', 'FRAME', '0:1', all), node('3:2', 'FRAME', '0:1', all)], ['3:2'], [...CANVASES, '3:2']);
});

test('a schema or a message that the cut does not know gives the reason, and no cut', () => {
  // Another name for a definition, also where a field has it as its type, or for one field.
  const without = (definition: string, field?: string): Spec => SPEC.map(([name, kind, fields]) => field === undefined
    ? [name === definition ? `Other${name}` : name, kind, fields.map(f => f.replace(new RegExp(`:${definition}\\b`), `:Other${definition}`))]
    : [name, kind, name === definition ? fields.map(f => f.startsWith(`${field}:`) ? `other${f}` : f) : fields]);
  const changed = (definition: string, from: string, to: string): Spec => SPEC.map(([name, kind, fields]) =>
    [name, kind, name === definition ? fields.map(f => f === from ? to : f) : fields]);
  const specs: [Spec, RegExp][] = [
    [without('NodeChange'), /no Message or NodeChange/],
    [without('GUID'), /another GUID/],
    [changed('GUID', 'localID:uint', 'localID:string'), /another GUID/],
    [without('NodeChange', 'guid'), /no guid/],
    [without('NodeChange', 'parentIndex'), /no parentIndex/],
    [without('NodeChange', 'type'), /no type/],
    [changed('NodeChange', 'key:string', 'key:uint'), /another key/],
    [without('Message', 'nodeChanges'), /Message has no nodeChanges/],
    [changed('Blob', 'bytes:byte[]', 'bytes:string'), /another Blob/],
  ];
  const reason = (result: Cut): string => result.cut ? '' : result.reason;
  for (const [spec, expected] of specs) {
    assert.match(reason(cutMessage(Buffer.from([0]), ['1:1'], spec)), expected);
  }
  const run = (data: object) => reason(cutMessage(encode(data), ['1:1']));
  assert.match(run({ sessionID: 1 }), /no nodeChanges/);
  assert.match(run({ nodeChanges: [DOCUMENT], blobs: [], blobBaseIndex: 3 }), /base position/);
  const twice = (field: number) => Buffer.from([field, 0, field, 0, 0]);
  assert.match(reason(cutMessage(twice(2), ['1:1'])), /two lists of nodes/);
  assert.match(reason(cutMessage(twice(3), ['1:1'])), /two lists of blobs/);
  assert.match(reason(cutMessage(encode({ nodeChanges: [] }), ['--all'])), /not a node id/);
});

test('a message cut at any byte, or with any byte changed, ends in a format error or in an answer', () => {
  const message = encode({
    sessionID: 1, pasteKey: 'k', blobs: [blob(1)],
    nodeChanges: [...BASE, node('3:1', 'FRAME', '0:1', { commandsBlob: 0, symbol: ref('1:1'), x: 2, big: 1, deeper: {} })],
  });
  const read = (data: Buffer): void => {
    try {
      cutMessage(data, ['3:1']);
    } catch (error) {
      assert.ok(error instanceof FigFormatError, String(error));
    }
  };
  for (let length = 0; length < message.length; length++) {
    assert.throws(() => cutMessage(message.subarray(0, length), ['3:1']), FigFormatError);
  }
  for (let at = 0; at < message.length; at++) {
    for (const byte of [0, 1, 0x7f, 0xff]) {
      const changed = Buffer.from(message);
      changed[at] = byte;
      read(changed);
    }
  }
});

test('malformed values are format errors', () => {
  const fails = (bytes: number[], what: RegExp) => assert.throws(() => cutMessage(Buffer.from(bytes), ['1:1']), what);
  fails([99, 0], /no field 99/);
  // A list with more items than the bytes that are left.
  fails([2, 0xff, 0xff, 0xff, 0xff, 0x0f, 0], /longer than what is left/);
  fails([2, 1, 0, 0], /has no guid/);
  fails([5, 97], /no end/);
  // A value inside itself. As deep as the engine reads, the walk goes to the end.
  const deeper = SPEC[6]![2].indexOf('deeper:NodeChange') + 1;
  const nested = (levels: number) => [2, 1, ...Array.from({ length: levels }, () => deeper), ...Array.from({ length: levels + 2 }, () => 0)];
  fails(nested(380), /has no guid/);
  fails(nested(400), /too deep/);
  assert.throws(() => new Reader(Buffer.from([1])).skip(2), FigFormatError);
});

test('a malformed schema is a format error', () => {
  const fails = (bytes: Buffer, what: RegExp) => assert.throws(() => parseSchema(bytes), what);
  fails(schemaBytes([['A', 7, []]]), /unknown kind/);
  fails(schemaBytes([['A', 1, []]]), /empty struct/);
  fails(schemaBytes([['A', 2, ['b:Missing']]]), /unknown type/);
  const full = schemaBytes();
  for (let length = 0; length < full.length; length++) {
    assert.throws(() => parseSchema(full.subarray(0, length)), FigFormatError);
  }
});

test('the pages alone, and the variables with the styles, are selectors in place of ids', () => {
  const spec: Spec = SPEC.map(d => d[0] === 'NodeType' ? [d[0], d[1], [...d[2], 'VARIABLE', 'VARIABLE_SET']]
    : d[0] === 'NodeChange' ? [d[0], d[1], [...d[2], 'styleType:uint']] : d);
  const nodes = [...BASE, node('3:1', 'VARIABLE_SET', '0:2'), node('3:2', 'VARIABLE', '0:2', { refs: [ref('3:1')] }),
    node('4:1', 'TEXT', '0:2', { styleType: 1 })];
  const kept = (selector: string) => {
    const result = cutMessage(encode({ nodeChanges: nodes }, spec), [selector], spec);
    assert.ok(result.cut);
    return result.nodes.kept;
  };
  assert.equal(kept(PAGES), 3);
  assert.equal(kept(VARIABLES), 6);
});

/** The made-up schema with what the variables have. */
const WITH_VARIABLES: Spec = SPEC.map((d): Spec[number] => d[0] === 'NodeType' ? [d[0], d[1], [...d[2], 'VARIABLE', 'VARIABLE_SET']]
  : d[0] === 'NodeChange' ? [d[0], d[1], [...d[2], 'styleType:uint', 'isSoftDeleted:bool', 'variableSetID:Ref']] : d);

test('the list of the variables leaves out a deleted one and one of a deleted collection, and the names have all', () => {
  const variable = (id: string, set: string, more = {}) => node(id, 'VARIABLE', '0:2', { variableSetID: ref(set), ...more });
  const nodes = [...BASE, node('3:1', 'VARIABLE_SET', '0:2', { isSoftDeleted: false }), variable('3:2', '3:1'), variable('3:3', '3:1', { isSoftDeleted: true }),
    node('4:1', 'VARIABLE_SET', '0:2', { isSoftDeleted: true }), variable('4:2', '4:1'),
    // Styles: a deleted one is no reason to keep a deleted variable.
    node('5:1', 'TEXT', '0:2', { styleType: 1, isSoftDeleted: true, refs: [ref('3:3')] }), node('5:2', 'TEXT', '0:2', { styleType: 1 }),
    // A variable of a library has the key of its collection.
    node('6:1', 'VARIABLE', '0:2', { variableSetID: { key: 'far' } }), node('7:1', 'FRAME', '0:1', { refs: [ref('4:2'), ref('3:3')] })];
  const kept = (...ids: string[]) => {
    const result = cutMessage(encode({ nodeChanges: nodes }, WITH_VARIABLES), ids, WITH_VARIABLES);
    assert.ok(result.cut);
    return result.nodes.kept - CANVASES.length;
  };
  // The collection, its variable and the one of the library.
  assert.equal(kept(LISTED), 3);
  assert.equal(kept(VARIABLES), 8);
  // The layer, its two variables and their collections.
  assert.equal(kept('7:1'), 5);
  // A variable that points at a deleted one brings it.
  nodes.push(variable('3:4', '3:1', { refs: [ref('3:3')] }));
  assert.equal(kept(LISTED), 5);
});

test('a schema that gives its fields any number costs little memory', { skip: NATIVE === undefined }, () => {
  // Each definition has one field with a high number. `ulimit` stops a program that takes memory by that number.
  const many: Spec = Array.from({ length: 12_000 }, (_, i) => [`D${i}`, 2, ['x:uint']]);
  const spec: Spec = [...SPEC, ...many], schema = schemaBytes(spec, (name, position) => /^D\d/.test(name) ? 65_535 : position);
  const file = writeFig(join(dir, 'b.fig'), [entry('canvas.fig', canvasBytes(encode({ nodeChanges: BASE }), { schema }))]);
  const done = spawnSync('sh', ['-c', 'ulimit -v 400000 2>/dev/null; exec "$@"', 'sh', NATIVE!, file, join(dir, 'b-out.fig')], { input: '1:1', encoding: 'utf8' });
  assert.match(done.stdout, /^\{"cut":true/, done.stderr);
});

test('the Rust program stops at its limit of memory, whatever the file makes of it', { skip: NATIVE === undefined }, () => {
  const count = 2_000_000, size = [count & 127 | 128, count >> 7 & 127 | 128, count >> 14];
  // Definitions without a name or a field: 3 bytes each in the schema, which decompresses to 6 MB, and much more in the memory.
  const schema = Buffer.concat([Buffer.from(size), Buffer.alloc(count * 3, Buffer.from([0, 2, 0]))]);
  const file = writeFig(join(dir, 'c.fig'), [entry('canvas.fig', canvasBytes(encode({ nodeChanges: BASE }), { schema }))]);
  const out = join(dir, 'c-out.fig'), done = runNative([file, out, '16'], '1:1');
  assert.notEqual(done.status, 0);
  assert.equal(cutKind(done.stderr, done.signal ?? undefined), 'memory', done.stderr);
});

test('a long name in the reason costs linear time', () => {
  const spec: Spec = [...SPEC, ['x'.repeat(1_000_000), 2, []]];
  // The message is of that definition: it has a field that is not there.
  const named: Spec = spec.map(d => d[0] === 'NodeChange' ? [d[0], d[1], [...d[2], `long:${'x'.repeat(1_000_000)}`]] : d);
  const bytes = encode({ nodeChanges: [...BASE, node('3:1', 'FRAME', '0:1', { long: {} })] }, named);
  // The end of that value, before the one of the node and of the message, becomes a field.
  bytes[bytes.length - 3] = 99;
  const started = performance.now();
  assert.throws(() => cutMessage(bytes, ['1:1'], named), /x has no field 99/);
  assert.ok(performance.now() - started < 5000);
});

test('many records of one id cost linear time', () => {
  const same = Array.from({ length: 20_000 }, () => node('1:1', 'FRAME', '1:1', { symbol: ref('1:1') }));
  const started = performance.now();
  const result = cutMessage(encode({ nodeChanges: [DOCUMENT, PAGE, ...same] }), ['1:1']);
  assert.ok(result.cut);
  assert.deepEqual(result.nodes, { kept: 20_002, total: 20_002 });
  assert.ok(performance.now() - started < 5000);
});

test('many collections of one id cost linear time', () => {
  const nodes = [DOCUMENT, PAGE, ...Array.from({ length: 20_000 }, () => node('3:1', 'VARIABLE_SET', '0:1')),
    ...Array.from({ length: 20_000 }, (_, i) => node(`4:${i}`, 'VARIABLE', '0:1', { variableSetID: ref('3:1') }))];
  const message = encode({ nodeChanges: nodes }, WITH_VARIABLES), started = performance.now();
  const result = cutMessage(message, [LISTED], WITH_VARIABLES);
  assert.ok(result.cut);
  assert.deepEqual(result.nodes, { kept: 40_002, total: 40_002 });
  assert.ok(performance.now() - started < 2000);
});

test('many interactions to one id with many records cost linear time', () => {
  const same = Array.from({ length: 20_000 }, () => node('4:2', 'FRAME', '0:1'));
  const from = node('3:1', 'FRAME', '0:1', { prototypeInteractions: Array.from({ length: 20_000 }, () => ({ destination: ref('4:2') })) });
  const started = performance.now();
  const result = cutMessage(encode({ nodeChanges: [DOCUMENT, PAGE, from, ...same] }), ['3:1']);
  assert.ok(result.cut);
  assert.deepEqual(result.nodes, { kept: 20_003, total: 20_003 });
  assert.ok(performance.now() - started < 5000);
});
