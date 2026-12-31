import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, test } from 'node:test';
import { spawnSync } from 'node:child_process';
import {
  badAnswer, both, cutKind, describe, EngineError, explain, notMade, systemError, withoutCut, type Happened,
} from '../src/failure.ts';
import { findNodes, readNode, renderNode } from '../src/engine.ts';
import { reviewCommand } from '../src/commands/review.ts';
import { respond } from '../src/reply.ts';
import { treeCommand } from '../src/commands/tree.ts';
import { canvasBytes, encode, entry, node, writeFig } from './fig-fixture.ts';

const dir = mkdtempSync(join(tmpdir(), 'underpeel-failure-test-'));
process.env['XDG_CACHE_HOME'] = dir;
delete process.env['UNDERPEEL_CUT'];
delete process.env['UNDERPEEL_DEBUG'];
const inherited = { ...process.env };
after(() => rmSync(dir, { recursive: true, force: true }));
afterEach(() => {
  for (const key of Object.keys(process.env)) if (!(key in inherited)) delete process.env[key];
  Object.assign(process.env, inherited);
});

function engine(body: string): string {
  const path = join(dir, 'engine');
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  process.env['UNDERPEEL_ENGINE'] = path;
  return path;
}

const run = (more: Partial<Happened>): EngineError => describe({
  phase: 'whole', said: '', file: 'a.fig', command: 'nodes', narrow: true, ...more,
});
const lines = (message: string): number => message.split('\n').length;
/** Every message has a cause and an action, in three lines at most. */
function says(error: EngineError, kind: EngineError['kind'], ...parts: RegExp[]): void {
  assert.equal(error.kind, kind);
  assert.ok(lines(error.message) <= 3, error.message);
  for (const part of parts) assert.match(error.message, part);
}

test('a file that is empty, incomplete, or not a .fig says which of them', () => {
  const said = 'a.fig: invalid Zip archive: Could not find EOCD';
  says(run({ said, head: { size: 0, zip: false } }), 'file', /a\.fig is empty/);
  says(run({ said, head: { size: 9, zip: true } }), 'file', /incomplete/, /Copy it again/);
  says(run({ said, head: { size: 9, zip: false } }), 'file', /is not a \.fig file/);
  says(run({ said }), 'file', /is not a \.fig file/);
  says(run({ said: 'a.fig: no canvas.fig (specified file not found in archive)' }), 'file', /ZIP with no canvas\.fig/);
  for (const one of ['message does not match its schema', 'canvas.fig has 1 chunk(s), expected schema and message']) {
    says(run({ said: one }), 'file', /cannot read the layers of a\.fig/);
  }
  assert.doesNotMatch(run({ said }).message, /EOCD|Zip archive/);
  const zip = { size: 9, zip: true };
  for (const one of ['invalid Zip archive: No CDFH found', 'Invalid checksum', 'corrupt deflate stream', 'Failed to parse block header: X',
    'chunk at byte 9558 claims 120561575 bytes past the end', 'truncated chunk header at byte 12',
    'no canvas.fig (invalid Zip archive: Invalid local file header)']) {
    says(run({ said: `a.fig: ${one}`, head: zip }), 'file', /^a\.fig is damaged/, /Copy it again/);
  }
  says(run({ said: 'a.fig: not a fig-kiwi canvas', head: zip }), 'file', /not a design file: it is a FigJam board/);
});

test('the errors of the system in the words of the engine are said in ours', () => {
  says(run({ said: 'a.fig: No such file or directory (os error 2)' }), 'file', /cannot find a\.fig/, /Check the path/);
  says(run({ said: 'a.fig: Permission denied (os error 13)' }), 'file', /no permission: a\.fig/);
  says(run({ said: 'No space left on device (os error 28)' }), 'disk', /disk is full/, /Free space/);
  says(run({ said: 'Is a directory (os error 21)' }), 'file', /is a folder/);
  says(run({ said: 'Read-only file system (os error 30)' }), 'file', /read-only/);
  says(run({ said: 'Something (os error 5)' }), 'other', /^figlens: Something/);
  says(run({ said: 'a.fig: Operation not permitted (os error 1)' }), 'file', /no permission: a\.fig/);
  says(run({ said: `Disk quota exceeded (os error ${constants.errno.EDQUOT})` }), 'disk', /disk is full/);
  says(run({ said: 'screenshot must be a PNG' }), 'file', /capture is not a PNG/);
  says(run({ said: 'invalid PNG screenshot' }), 'file', /damaged PNG/, /Capture the screen again/);
  says(run({ said: 'output is read-only' }), 'file', /output file is read-only/, /another path/);
});

test('a wrong capture or --ignore is not a failure of the engine', () => {
  const size = 'screenshot is 2x1 px but node 1:2 (2x2) is 2x2 px at scale 1; capture the whole frame';
  const layer = '--ignore 9:9 is not a layer inside node 1:2';
  const narrow = 'screenshot is 6 px wide, narrower than node 1:2 (12x4 px); capture it at a viewport of the node\'s width';
  for (const [said, kind] of [[size, 'file'], [narrow, 'file'], [layer, 'node']] as const) {
    const error = run({ said, command: 'compare-image' });
    assert.deepEqual([error.kind, error.message], [kind, said]);
  }
});

test('a limit of the engine says that memory does not help, and the narrow form', () => {
  const said = 'parse budget exceeded: decoded items (limit 16777216); use a smaller local copy';
  says(run({ said, command: 'search', narrow: false }), 'items', /more than 16777216 items/, /More memory does not help/, /find --node/);
  says(run({ said }), 'items', /link or id of one screen/);
  says(run({ said: 'parse budget exceeded: message bytes (limit 268435456); x' }), 'items', /more than 256 MB/);
  says(run({ said: 'parse budget exceeded: estimated memory of the listed variables (limit 2147483648); x' }), 'items', /more than 2048 MB/);
  says(run({ said: 'image of 40000x9000 px; reduce the scale or the maximum size, or export a smaller node', command: 'export' }), 'items', /smaller --scale/);
});

test('an engine that crashes says the signal or the fault, and that the command is not the cause', () => {
  says(run({ signal: 'SIGSEGV' }), 'crash', /signal SIGSEGV/, /not the cause/, /UNDERPEEL_DEBUG=1/);
  says(run({ said: "thread 'main' panicked at src/a.rs:1:1:\nindex out of bounds\nnote: x", code: 101 }), 'crash', /index out of bounds/);
  says(run({ said: 'thread panicked at src/a.rs' }), 'crash', /panicked at/);
  says(run({ code: 3 }), 'crash', /exit code 3 and gave no reason/);
});

test('memory, time, size and start errors have their own action', () => {
  for (const asked of [true, false]) {
    const killed = run({ signal: 'SIGKILL', limit: 700, asked });
    says(killed, 'killed', /system stopped the engine.*700 MB/, /smaller node, or close other programs$/);
    assert.doesNotMatch(killed.message, /UNDERPEEL_MEMORY/);
  }
  says(run({ said: 'out of memory', command: 'export', limit: 700 }), 'memory', /smaller --scale/);
  says(run({ said: '#\n# Fatal process out of memory: Failed to reserve virtual memory for CodeRange\n#', limit: 700 }), 'memory', /ran out of memory \(it could use 700 MB\)/);
  says(run({ said: 'a.fig: out of memory', command: 'search', narrow: false, limit: 700 }), 'memory', /find --node/);
  says(run({ late: 2 }), 'time', /did not answer in 2 s on the whole file/, /UNDERPEEL_ENGINE_TIMEOUT/);
  says(run({ late: 2, phase: 'cut' }), 'time', /on a cut of the file/);
  says(run({ late: 2, phase: 'making' }), 'time', /cut of the file was not ready/);
  says(run({ late: 2, phase: 'download' }), 'time', /download of the engine/);
  says(run({ code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' }), 'other', /larger than 500 MB/);
  says(run({ said: 'the engine cannot start: /x: not found', given: true }), 'other', /UNDERPEEL_ENGINE/);
  says(run({ code: 'ENOENT' }), 'other', /cannot start: ENOENT/, /underpeel doctor/);
  says(run({ code: 'EACCES', program: '/x' }), 'other', /cannot start: \/x: EACCES/, /underpeel doctor/);
  says(run({ phase: 'download', said: 'offline' }), 'other', /download of the engine failed: offline/, /network/);
  says(run({ phase: 'download' }), 'other', /download of the engine failed\n/);
  says(run({ phase: 'download', said: "EACCES: permission denied, mkdir '/c/figlens'" }), 'file', /no permission: \/c\/figlens/);
  says(badAnswer('the engine returned no pages'), 'other', /no pages\.\nRun it again/);
});

test('the action for memory is one that changes something', () => {
  const said = 'out of memory';
  // The limit that a person set does not follow the free memory.
  const asked = run({ said, limit: 700, asked: true });
  says(asked, 'memory', /Ask for a smaller node, or set UNDERPEEL_MEMORY above 700 \(MB\)/);
  assert.doesNotMatch(asked.message, /other programs/);
  says(run({ said }), 'memory', /Ask for a smaller node, or close other programs$/);
  says(run({ said, command: 'tree', narrow: false, limit: 700 }), 'memory', /\nUse a copy of the \.fig with only this page/);
  const render = run({ said, command: 'export', limit: 700 });
  // Both reads ran out of memory: a copy with one page would not help.
  says(both(render, { phase: 'cut', error: render }, room), 'memory', /smaller --scale or a smaller node/);
  says(both(items, { phase: 'cut', error: render }, room), 'items', /smaller --scale or a smaller node/);
  const small = { phase: 'making' as const, error: notMade('memory', 400) };
  assert.doesNotMatch(both(items, small, { limit: 400, asked: true, total: 1000 }).message, /such as|other programs/);
});

test('the kinds of a failed cut', () => {
  assert.equal(cutKind("ENOENT: no such file or directory, mkdtemp '/x/y'", undefined), 'disk');
  assert.equal(cutKind('', 'SIGKILL'), 'killed');
  assert.equal(cutKind('FATAL ERROR: JavaScript heap out of memory', 'SIGABRT'), 'memory');
  assert.equal(cutKind('underpeel: ENOSPC: no space left on device', undefined), 'disk');
  assert.equal(cutKind('other', undefined), 'other');
});

const items = run({ said: 'parse budget exceeded: decoded items (limit 16777216); x' });
const room = { limit: 400, asked: false, total: 8000 };
const outOfMemory = run({ said: 'out of memory', limit: 400 });

test('when the cut and the whole file fail, both are said, with the action for the cut', () => {
  const made = (kind: Parameters<typeof notMade>[0], limit?: number) =>
    both(items, { phase: 'making', error: notMade(kind, limit, 5) }, { ...room, limit });
  says(made('memory', 400), 'items', /16777216 items/, /could not make it in 400 MB/, /UNDERPEEL_MEMORY above 400 \(MB\), such as 1200/);
  says(made('memory', 1000), 'items', /such as 2000/);
  says(made('killed', 400), 'items', /the system stopped it/, /\nClose other programs, and run/);
  says(made('time'), 'items', /not ready in 5 s/, /UNDERPEEL_ENGINE_TIMEOUT/);
  says(made('disk'), 'items', /temporary folder/, /TMPDIR/);
  says(made('format'), 'items', /cannot cut this file/, /copy of the \.fig with only this page/);
  assert.doesNotMatch(made('memory', 400).message.split('\n')[0]!, /memory/);
});

test('an error of the engine on the cut comes first only when the whole file had no room', () => {
  const wrong = run({ said: 'bad thing' });
  says(both(outOfMemory, { phase: 'cut', error: wrong }, room), 'other', /^figlens: bad thing\nThe whole file also failed: the engine ran out of memory/);
  says(both(wrong, { phase: 'cut', error: outOfMemory }, room), 'other', /^figlens: bad thing\.\nA cut .*ran out of memory/);
});

test('an answer about the node or the file stands alone, as one that both reads gave', () => {
  const cut = { phase: 'cut' as const, error: outOfMemory };
  for (const said of ['node 1:1 not found; x', 'a.fig: No such file or directory (os error 2)']) {
    const whole = run({ said });
    assert.equal(both(whole, cut, room), whole);
  }
  assert.equal(both(run({ said: 'same' }), { phase: 'cut', error: run({ said: 'same' }) }, room).message, 'figlens: same');
});

test('UNDERPEEL_CUT=off is said when the whole file had no room', () => {
  says(withoutCut(outOfMemory), 'memory', /Unset UNDERPEEL_CUT/);
  const other = run({ said: 'x' });
  assert.equal(withoutCut(other), other);
});

test('errors of the system never give the path of a temporary folder of underpeel', () => {
  const temp = join(tmpdir(), 'underpeel-review-abc', 'capture.png');
  assert.match(systemError('ENOSPC', temp)!.message, /cannot write the temporary folder/);
  assert.match(systemError('EPERM')!.message, /^no permission\./);
  assert.match(systemError('ENOENT')!.message, /cannot find a file/);
  assert.match(systemError('EISDIR')!.message, /the path is a folder/);
  assert.equal(systemError('EBADF'), undefined);
});

test('the temporary folder is ours by its real path too, as on macOS, where it is behind a link', () => {
  const link = join(dir, 'temp-link');
  symlinkSync(dir, link);
  process.env['TMPDIR'] = link;
  for (const root of [link, realpathSync(dir)]) {
    assert.match(systemError('ENOSPC', join(root, 'underpeel-cut-1-abcdef', 'a.fig'))!.message, /cannot write the temporary folder\./);
    assert.match(systemError('ENOSPC', join(root, 'a.fig'))!.message, /cannot write .*a\.fig\./);
  }
  process.env['TMPDIR'] = join(dir, 'no-such-folder');
  assert.match(systemError('ENOSPC', join(dir, 'a.fig'))!.message, /cannot write .*a\.fig\./);
});

test('on macOS, a denied operation also says where the system gives access to a folder', () => {
  const settings = /System Settings > Privacy & Security > Files and Folders/;
  const denied = systemError('EPERM', 'a.fig', 'darwin')!;
  says(denied, 'file', /^no permission: a\.fig\./, settings);
  assert.doesNotMatch(systemError('EPERM', 'a.fig', 'linux')!.message, settings);
  assert.doesNotMatch(systemError('EACCES', 'a.fig', 'darwin')!.message, settings);
});

test('an error that nobody expected suggests UNDERPEEL_DEBUG, and others stay', () => {
  const unexpected = explain(new TypeError('x is not a function')) as Error;
  assert.match(unexpected.message, /unexpected way: x is not a function\nRun it again with UNDERPEEL_DEBUG=1/);
  const system = explain(Object.assign(new Error('boom'), { code: 'ENOSPC', syscall: 'write' })) as EngineError;
  assert.equal(system.kind, 'disk');
  const plain = new Error('plain');
  const usage = Object.assign(new TypeError('bad option'), { code: 'ERR_PARSE_ARGS_UNKNOWN_OPTION' });
  const unknown = Object.assign(new Error('x'), { code: 'EBADF', syscall: 'read' });
  for (const one of [plain, usage, unknown, 'text']) assert.equal(explain(one), one);
});

const linux = { skip: process.platform !== 'linux' || process.getuid?.() === 0 };

test('a folder that cannot take the output is said before the engine reads the file', linux, async () => {
  const log = join(dir, 'ran.log');
  engine(`echo ran >> '${log}'`);
  const locked = join(dir, 'locked');
  mkdirSync(locked, { mode: 0o500 });
  await assert.rejects(renderNode('a.fig', '1:2', join(locked, 'a.png')), /no permission: .*locked\./);
  await assert.rejects(renderNode('a.fig', '1:2', join(dir, 'none', 'a.png')), /the folder .*none does not exist\.\nCreate the folder/);
  assert.equal(existsSync(log), false);
});

test('a capture that is a folder or cannot be read is said before the engine', linux, async () => {
  engine('exit 1');
  const closed = join(dir, 'closed.png');
  writeFileSync(closed, 'x', { mode: 0 });
  const review = (capture: string) => respond(reviewCommand, ['a.fig', '1:2', capture]);
  await assert.rejects(review(dir), /is a folder\.\nGive the PNG file/);
  await assert.rejects(review(closed), /no permission: .*closed\.png/);
});

test('an --out that fails leaves no file behind', linux, async () => {
  engine(`echo '{"id":"0:0","type":"DOCUMENT","children":[]}'`);
  const locked = join(dir, 'out-locked');
  mkdirSync(locked, { mode: 0o500 });
  await assert.rejects(respond(treeCommand, ['a.fig', '--out', join(locked, 'a.txt')]), /cannot write .*a\.txt: no permission\./);
  await assert.rejects(respond(treeCommand, ['a.fig', '--out', join(dir, 'none', 'a.txt')]), /the folder does not exist/);
});

test('a file that is not a .fig is said by what it holds', async () => {
  engine('echo "$2: invalid Zip archive: Could not find EOCD" >&2; exit 1');
  const file = join(dir, 'half.fig');
  writeFileSync(file, 'PK half');
  await assert.rejects(readNode(file, '1:1'), /half\.fig is incomplete/);
  writeFileSync(file, '');
  await assert.rejects(readNode(file, '1:1'), /half\.fig is empty/);
});

/** A .fig with a canvas.fig large enough to be worth a cut. */
const large = (name: string, message: Buffer): string =>
  writeFig(join(dir, name), [entry('canvas.fig', canvasBytes(message, { extra: [Buffer.alloc(800_000)] }))]);
const NODES = [node('0:0', 'DOCUMENT'), node('0:1', 'CANVAS', '0:0'), node('1:1', 'FRAME', '0:1')];
const TOO_MANY = 'echo "parse budget exceeded: decoded items (limit 16777216); x" >&2; exit 1';

test('a cut that does not fit in the memory given is said with the failure of the whole file', linux, async () => {
  const file = large('memory.fig', Buffer.alloc(40 * 1024 * 1024));
  engine(TOO_MANY);
  process.env['UNDERPEEL_MEMORY'] = '128';
  await assert.rejects(readNode(file, '1:1'), /16777216 items\.\nA cut .*could not make it in 128 MB.*\nSet UNDERPEEL_MEMORY above 128/);
});

test('a cut of a format that underpeel does not know, and UNDERPEEL_CUT=off, are said', async () => {
  const file = large('format.fig', Buffer.from([255, 255, 255, 3, 9]));
  engine(TOO_MANY);
  await assert.rejects(readNode(file, '1:1'), /cannot cut this file\.\nUse a copy/);
  process.env['UNDERPEEL_CUT'] = 'off';
  await assert.rejects(readNode(file, '1:1'), /Unset UNDERPEEL_CUT/);
});

test('UNDERPEEL_DEBUG gives each step on stderr, with no name and no path, and leaves stdout alone', async () => {
  const file = large('secret-name.fig', encode({ nodeChanges: NODES }));
  engine(`echo '{"document":{"id":"1:1","type":"FRAME","name":"secret layer"}}'`);
  const code = `const e = await import('./src/engine.ts'); await e.readNode(${JSON.stringify(file)}, '1:1')`;
  const { stdout, stderr } = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    encoding: 'utf8', env: { ...inherited, UNDERPEEL_ENGINE: process.env['UNDERPEEL_ENGINE'], UNDERPEEL_DEBUG: '1' },
  });
  assert.equal(stdout, '');
  assert.match(stderr, /underpeel debug: nodes: canvas\.fig \d+ bytes, memory limit .*, time limit 120 s/);
  assert.match(stderr, /making a cut of the file\n(.*\n)*underpeel debug: engine on a cut of the file\n.*ended with code 0 after \d+ ms/);
  assert.doesNotMatch(stderr, /secret|1:1/);
});

test('an answer of the engine that is not whole says so', async () => {
  engine(`printf '{"results":['`);
  await assert.rejects(findNodes('a.fig', 'x', 1), /cannot read: it is not complete JSON/);
});
