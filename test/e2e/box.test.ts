import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { promisify } from 'node:util';
import type { Side, Spacing } from '../../src/measure.ts';

const SAMPLE = 'samples/simple-design-system.fig';
const run = promisify(execFile);
const cli = async (...args: string[]) => (await run(process.execPath, ['src/cli.ts', 'measure', SAMPLE, ...args])).stdout;

assert.ok(existsSync(SAMPLE), 'run `npm run samples` first');

/** Spaces that a person measured in Figma: the container, the line and the value. A line is a pair or a side. */
type Measured = [container: string, line: [axis: 'x' | 'y', from: string, to: string] | [side: Side, to: string], value: number];
const PERSON: Measured[] = [
  ['83:31572', ['y', 'I83:31572;638:13763', 'I83:31572;2142:12007'], 16],
  ['175:7426', ['x', 'I175:7426;189:29064', 'I175:7426;83:31568'], 64],
  ['4333:9314', ['x', '4333:9318', '4333:9320'], 23],
  ['56:9876', ['right', '315:32296'], 12],
  ['189:28085', ['right', 'I189:28085;315:32311'], 12],
  ['197:19740', ['y', '2144:4295', '2144:4304'], 24],
  ['56:8833', ['right', '3052:82'], 12],
  ['4300:6911', ['y', '4300:6912', '4300:6914'], 8],
  ['524:504', ['x', '524:542', '524:546'], 16],
  ['4333:9267', ['y', '4333:9268', '4333:9283'], 9],
  ['2236:16130', ['y', 'I2236:16130;638:14360', 'I2236:16130;2236:16105'], 26.48],
  ['9762:884', ['x', '9762:885', '9762:886'], 11.33],
  ['280:19104', ['y', '280:19105', '280:19106'], 28],
  ['1442:7704', ['x', 'I1442:7704;7768:19995', 'I1442:7704;7768:20019'], 24],
  ['9762:901', ['x', 'I9762:901;9762:906', 'I9762:901;9762:907'], 36],
  ['348:14437', ['y', 'I348:14437;638:11631', 'I348:14437;2142:11561'], 24],
  ['593:14878', ['left', 'I593:14878;280:15938'], 24],
  ['593:14878', ['right', 'I593:14878;280:15938'], 24],
  ['9762:903', ['x', '9762:908', '9762:909'], 32],
  ['348:13224', ['y', '348:13226', '348:13227'], 24],
  ['293:24367', ['y', 'I293:24367;280:21158', 'I293:24367;280:21058'], 16],
  ['2194:14985', ['y', '2194:14988', '2194:14989'], 24],
  ['593:14878', ['y', 'I593:14878;9762:724', 'I593:14878;83:33611'], 20],
  ['83:33577', ['y', '83:33579', '83:33580'], 24],
  ['2072:9433', ['x', '2072:9434', '2072:9435'], 28],
  ['2299:23773', ['x', '189:26927', '2299:23776'], 270.33],
  ['4309:639', ['x', '4309:3604', '4309:3598'], 220.17],
  ['4317:11295', ['y', '4317:11431', '4317:11270'], 442],
  ['2299:23639', ['x', '2299:23640', '2322:7007'], 269.83],
];

const measured = new Map<string, Promise<(Spacing & { apply?: number })[]>>();
/** Only the spacings of the node itself: all of a large node would be a map (ADR 0007). */
const spacingsOf = (node: string) =>
  measured.get(node) ?? measured.set(node, cli(node, '--all', '--own', '--json').then(out => JSON.parse(out) as Spacing[])).get(node)!;

async function find(container: string, line: Measured[1]) {
  const found = (await spacingsOf(container)).filter(s => s.container.id === container && (line.length === 2
    ? s.kind === 'edge' && s.side === line[0] && s.to.id === line[1]
    : s.kind === 'pair' && s.axis === line[0] && s.from.id === line[1] && s.to.id === line[2]));
  assert.equal(found.length, 1, `${container} ${line.join(' ')}`);
  return found[0]!;
}

test('the visual spacing is what a person measured', async () => {
  for (const [container, line, value] of PERSON) {
    assert.equal((await find(container, line)).visual, value, `${container} ${line.join(' ')}`);
  }
});

test('a space measured from box to box is the apply value of a line with free space inside a component', async () => {
  const spacing = await find('524:583', ['x', 'I524:583;515:5545', 'I524:583;515:5546']);
  assert.ok(spacing.kind === 'pair');
  // The person wrote 6, from box to box. A person sees 8: 2 of free space in the icon and 6 of gap.
  assert.deepEqual([spacing.visual, spacing.fromInset, spacing.gap, spacing.apply], [8, { total: 2, padding: 0, sized: true }, 6, 6]);
});

test('a padding that does not fit in the box of a button does not inflate the value', async () => {
  assert.match(await cli('4333:9314'),
    /x Calendar Button → Calendar Button: 23 = 11 padding in component Calendar Button \+ 1 gap \+ 11 padding in component Calendar Button → apply 1 between boxes ×3$/m);
});

test('padding inside a component is marked, with the space between the boxes', async () => {
  assert.match(await cli('280:19104'), /y Button → Button: 28 = 12 padding in component Button \+ 16 gap → apply 16 between boxes, 28 without them$/m);
  assert.match(await cli('9762:901'),
    /x Pagination Page → Pagination Gap: 36 = 12 padding in component Pagination Page \+ 8 gap \+ 16 padding in component Pagination Gap → apply 8 between boxes, 36 without them$/m);
});

test('--json without a platform gives the recommended value and the value without the boxes', async () => {
  const data = JSON.parse(await cli('280:19104', '--json')) as { visual: number; apply?: number; applyWithoutBoxes?: number }[];
  const spacing = data.find(s => s.visual === 28);
  assert.deepEqual([spacing?.apply, spacing?.applyWithoutBoxes], [16, 28]);
});
