import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { screensCommand } from '../../src/commands/screens.ts';
import { readNodes } from '../../src/engine.ts';
import { bytes, MAX_BYTES } from '../../src/limit.ts';
import type { DesignNode } from '../../src/node.ts';
import { respond } from '../../src/reply.ts';
import { screens } from '../../src/screens.ts';

const SDS = 'samples/simple-design-system.fig';
/** A section with two mobile and two desktop screens, each pair in a section, and one with eleven component sets. */
const FLOW = '227:17739';
const EXAMPLES = '192:30011';

assert.ok(existsSync(SDS), 'run `npm run samples` first');

// One read of the file for both sections.
const [flow, examples] = await readNodes(SDS, [FLOW, EXAMPLES]) as [DesignNode, DesignNode];

/** The screens of a section, as a person finds them: what is not a section or a component set. */
const leaves = (node: DesignNode): DesignNode[] =>
  node.type === 'SECTION' || node.type === 'COMPONENT_SET' ? (node.children ?? []).flatMap(leaves) : [node];

/** Without names, sections, sets, Auto Layout and links to components, and with each screen as a group. */
function mess(root: DesignNode): DesignNode {
  const strip = (node: DesignNode): DesignNode => {
    const { layoutMode: _, component: __, componentKey: ___, componentProperties: ____, children, ...rest } = node;
    return { ...rest, name: '', type: node.type === 'INSTANCE' ? 'FRAME' : node.type, ...(children ? { children: children.map(strip) } : {}) };
  };
  return { ...root, name: '', children: leaves(root).map(screen => ({ ...strip(screen), type: 'GROUP' })) };
}

for (const [id, document, expected] of [[FLOW, flow, 4], [EXAMPLES, examples, 22]] as const) {
  test(`${id}: screens, other and hidden layers are all the children`, () => {
    const answer = screens([{ document }]);
    assert.deepEqual(answer.screens.map(s => s.id).sort(), leaves(document).map(n => n.id).sort());
    assert.equal(answer.screens.length, expected);
    assert.deepEqual([answer.parts, answer.other, answer.hidden], [[], [], 0]);
  });

  test(`${id}: a messy copy has the same number of screens`, () => {
    const answer = screens([{ document: mess(document) }]);
    assert.equal(answer.screens.length, expected);
    assert.ok(answer.screens.every(s => s.name === undefined && s.warnings.includes('is a group')));
  });
}

/** The node without its first layer with an image: the screen without the photo. */
function withoutPhoto(root: DesignNode): DesignNode {
  let done = false;
  const walk = (node: DesignNode): DesignNode => ({
    ...node,
    ...(node.children ? { children: node.children.flatMap(child => {
      if (!done && !child.children?.length && child.fills?.some(p => p.type === 'IMAGE' && p.visible !== false)) { done = true; return []; }
      return [walk(child)];
    }) } : {}),
  });
  return walk(root);
}

test('a screen and its copy without the photo are one group, also in a messy file', () => {
  // The desktop landing page.
  const landing = { ...leaves(examples).find(n => n.id === '175:6523')!, name: '' };
  const copy = { ...withoutPhoto(landing), id: 'copy' };
  for (const pair of [[landing, copy], mess({ ...examples, type: 'SECTION', children: [landing, copy] }).children!]) {
    const { groups, screens: found } = screens(pair.map(document => ({ document })));
    assert.deepEqual(groups.map(g => [g.reason, g.screens.length]), [['same structure', 2]]);
    const [equal, total] = found[1]!.equal!;
    assert.equal(total - equal, 1);
  }
});

test('the groups of the flow are guesses, and another dialog or another page stays out', () => {
  const { groups, screens: found } = screens([{ document: flow }]);
  assert.deepEqual(groups.map(g => [g.reason, g.guess, [...g.screens].sort()]), [['same structure', true, ['321:9427', '321:9718']]]);
  assert.equal(found.find(s => s.id === '227:18235')!.text, 'Would you like to upgrade?');
});

test('each set of examples is one group of variants, and the mobile one is another width', () => {
  const answer = screens([{ document: examples }]);
  assert.equal(answer.groups.length, 11);
  assert.ok(answer.groups.every(g => g.reason === 'variants of one set' && !g.guess && g.screens.length === 2));
  assert.equal(answer.screens.filter(s => s.otherWidth).length, 11);
});

test('instances of one component set are not called variants', async () => {
  // Notes of one set, each with other content, on a page of the file.
  const [page] = await readNodes(SDS, ['83:32628']) as [DesignNode];
  const { groups } = screens([{ document: page }]);
  assert.ok(groups.every(g => g.reason !== 'variants of one set'), JSON.stringify(groups));
});

test('a link and a label reach the command, and the answers fit the limit', async t => {
  const link = 'https://www.figma.com/design/abc/x?node-id=227-17739&t=a-1';
  for (const node of [`Flow=${link}`, EXAMPLES]) {
    const output = await respond(screensCommand, [SDS, node]);
    t.diagnostic(`${node}: ${bytes(output)} bytes`);
    assert.ok(bytes(output) < MAX_BYTES);
    assert.doesNotMatch(output, /^incomplete/m);
  }
});
