import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanSvg } from '../src/svg.ts';

/** As the engine writes it: the place of the page in the numbers, and a clip of the box. */
const engine = (body: string, { defs = '', size = [16, 16], at = [100, 200] } = {}): string => `<svg width="${size[0]}" height="${size[1]}" viewBox="0 0 ${size[0]} ${size[1]}" fill="none" xmlns="http://www.w3.org/2000/svg">
<defs>${defs}<clipPath id="area"><rect x="${at[0]}" y="${at[1]}" width="${size[0]}" height="${size[1]}"/></clipPath></defs>
<g transform="translate(-${at[0]} -${at[1]})"><g clip-path="url(#area)"><g>${body}</g>
</g></g></svg>
`;
const body = (text: string): string[] => cleanSvg(text).svg.trimEnd().split('\n').slice(1, -1);
const box = (x: number, y: number, w: number, h: number) => `M${x} ${y}L${x + w} ${y}L${x + w} ${y + h}L${x} ${y + h}Z`;
const CIRCLE = 'M108 200C112.4183 200 116 203.5817 116 208C116 212.4183 112.4183 216 108 216C103.5817 216 100 212.4183 100 208C100 203.5817 103.5817 200 108 200Z';

test('a drawing starts at 0, and a clip that cuts nothing goes', () => {
  assert.equal(cleanSvg(engine(`<g><path d="${box(102, 203, 12, 4)}" fill="#1e1e1e"/></g>`)).svg,
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="none">\n<path d="M2 3L14 3L14 7L2 7Z" fill="#1e1e1e"/>\n</svg>\n');
  // Corners without a radius, as the engine writes them. A curve and its handles out of the clip, and the curve inside.
  const corners = 'M100 200L116 200C116 200 116 200 116 200L116 216L100 216L100 200Z';
  const curve = 'M102 210C102 198 114 198 114 210Z';
  assert.deepEqual(body(engine(`<g clip-path="url(#c)"><path d="${curve}" fill="#000000" fill-rule="evenodd" fill-opacity="0.5"/></g>`, { defs: `<clipPath id="c"><path d="${corners}"/></clipPath>` })),
    ['<path d="M2 10C2 -2 14 -2 14 10Z" fill="#000000" fill-opacity="0.5" fill-rule="evenodd"/>']);
  // The circle of a button, which holds the whole drawing.
  assert.deepEqual(body(engine(`<g clip-path="url(#c)"><path d="${box(104, 204, 8, 8)}" fill="#000000"/></g>`, { defs: `<clipPath id="c"><path d="${CIRCLE}"/></clipPath>` })),
    ['<path d="M4 4L12 4L12 12L4 12Z" fill="#000000"/>']);
});

test('the image has the size of the node, which can be a part of a px', () => {
  const text = engine(`<path d="${box(102, 202, 4, 4)}" fill="#000000"/>`, { size: [8, 8] }).replace('width="8" height="8"/></clipPath>', 'width="7.1" height="7.25"/></clipPath>');
  assert.match(cleanSvg(text, { width: 7.1, height: 7.25 }).svg, /^<svg [^>]*width="7.1" height="7.25" viewBox="0 0 7.1 7.25" fill="none">\n<path /);
});

test('a clip that cuts something stays, once for each form', () => {
  assert.match(cleanSvg(engine(`<g clip-path="url(#c)"><path d="${box(100, 200, 1, 1)}" fill="#000000"/></g>`, { defs: `<clipPath id="c"><path d="${box(100, 200, 0, 0)}"/></clipPath>` })).svg, /<g clip-path/);
  const clip = (d: string, more = '') => `<clipPath id="c"><path d="${d}"${more}/></clipPath><clipPath id="d"><path d="${d}"${more}/></clipPath>`;
  const half = (id: string) => `<g clip-path="url(#${id})"><path d="${box(100, 200, 16, 16)}" fill="#000000"/></g>`;
  assert.deepEqual(body(engine(half('c') + half('d'), { defs: clip(box(100, 200, 8, 16)) })), [
    '<defs>', '<clipPath id="c1"><path d="M0 0L8 0L8 16L0 16Z"/></clipPath>', '</defs>',
    ...[1, 2].flatMap(() => ['<g clip-path="url(#c1)">', '<path d="M0 0L16 0L16 16L0 16Z" fill="#000000"/>', '</g>']),
  ]);
  assert.match(cleanSvg(engine(half('c'), { defs: clip(CIRCLE) })).svg, /clip-path/);
  // A hollow can be anywhere in it, and so can two parts.
  const small = `<g clip-path="url(#c)"><path d="${box(107, 207, 2, 2)}" fill="#000000"/></g>`;
  for (const d of [`${box(100, 200, 16, 16)}${box(106, 206, 4, 4)}`, 'M100 200L116 200L108 206L116 216L100 216Z', 'M100 200Q108 208 116 200L116 216L100 216Z']) {
    const held = d.includes('Q') ? small.replaceAll('207', '202') : small;
    assert.match(cleanSvg(engine(held, { defs: clip(d, ' clip-rule="evenodd"') })).svg, /<g clip-path="url\(#c1\)">/, d);
  }
});

test('a drawing that passes its box is cut, and it says so', () => {
  assert.equal(cleanSvg(engine(`<path d="${box(98, 204, 8, 8)}" fill="#000000"/>`)).cut, true);
  assert.equal(cleanSvg(engine(`<path d="${box(99.95, 204, 8, 8)}" fill="#000000"/>`)).cut, false);
  const line = (x: number) => engine(`<path d="M${x} 202L${x} 214" stroke="#000000" stroke-width="2" stroke-linecap="round"/>`);
  assert.equal(cleanSvg(line(100.5)).cut, true);
  assert.equal(cleanSvg(line(101)).cut, false);
  assert.deepEqual(body(line(101)), ['<path d="M1 2L1 14" stroke="#000000" stroke-width="2" stroke-linecap="round"/>']);
});

test('a turn, an opacity and a stroke keep the drawing', () => {
  assert.deepEqual(body(engine(`<g transform="matrix(0 1 -1 0 116 200)"><path d="${box(2, 4, 6, 2)}" fill="#000000" opacity="0.5" fill-opacity="0.5"/></g>`)),
    ['<path d="M12 2L12 8L10 8L10 2Z" fill="#000000" fill-opacity="0.25"/>']);
  assert.deepEqual(body(engine(`<g opacity="0.4"><path d="${box(102, 202, 2, 2)}" fill="#000000"/><path d="M102 202L110 202" stroke="#ff0000" stroke-opacity="0.5"/></g>`)),
    ['<g opacity="0.4">', '<path d="M2 2L4 2L4 4L2 4Z" fill="#000000"/>', '<path d="M2 2L10 2" stroke="#ff0000" stroke-opacity="0.5"/>', '</g>']);
  assert.deepEqual(cleanSvg(engine(`<g opacity="0.4"><path d="${box(102, 202, 2, 2)}" fill="#000000"/><path d="M102 202L110 202" stroke="#ff0000"/></g>`)).uses, ['group opacity']);
  // A group of one part has no opacity of its own, unless the part has two paints.
  const one = cleanSvg(engine(`<g opacity="0.4"><g><path d="" fill="#000000"/></g><g opacity="0.5"><path d="${box(102, 202, 2, 2)}" fill="#000000"/></g></g>`));
  assert.match(one.svg, /^<path d="M2 2L4 2L4 4L2 4Z" fill="#000000" fill-opacity="0.2"\/>$/m);
  assert.deepEqual(one.uses, []);
  assert.deepEqual(body(engine(`<path d="${box(102, 202, 2, 2)}" fill="#000000" stroke="#ff0000" opacity="0.5"/>`)),
    ['<g opacity="0.5">', '<path d="M2 2L4 2L4 4L2 4Z" fill="#000000" stroke="#ff0000"/>', '</g>']);
  // Nothing to draw gives no line. The tip of a sharp corner can pass a clip that the line does not.
  assert.deepEqual(body(engine('<g><path d="" fill="#000000"/></g>')), []);
  const near = (join: string) => engine(`<g clip-path="url(#c)"><path d="M103 212L108 203L113 212" stroke="#000000" stroke-width="2"${join}/></g>`, { defs: `<clipPath id="c"><path d="${box(101, 201, 14, 14)}"/></clipPath>` });
  assert.match(cleanSvg(near('')).svg, /clip-path/);
  assert.doesNotMatch(cleanSvg(near(' stroke-linejoin="round"')).svg, /clip-path/);
});

test('a gradient moves with the drawing', () => {
  const defs = '<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="1" y2="0" gradientTransform="matrix(16 0 0 16 100 200)"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff" stop-opacity="0.5"/></linearGradient>'
    + '<radialGradient id="r" gradientUnits="userSpaceOnUse" cx="108" cy="208" r="8"><stop offset="0" stop-color="#ff0000"/></radialGradient>';
  const { svg, uses } = cleanSvg(engine(`<path d="${box(100, 200, 16, 16)}" fill="url(#g)"/><path d="M102 202L110 202" stroke="url(#r)"/>`, { defs }));
  assert.deepEqual(uses, ['gradient']);
  assert.match(svg, /<linearGradient id="g1" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="1" y2="0" gradientTransform="matrix\(16 0 0 16 0 0\)"><stop offset="0" stop-color="#ff0000"\/><stop offset="1" stop-color="#0000ff" stop-opacity="0.5"\/>/);
  assert.match(svg, /<radialGradient id="g2" [^>]*cx="108" cy="208" r="8" gradientTransform="matrix\(1 0 0 1 -100 -200\)">/);
  assert.match(svg, /fill="url\(#g1\)"[^]*stroke="url\(#g2\)"/);
});

test('what it does not know stays as the engine wrote it, and the output names it', () => {
  const path = `<path d="${box(102, 202, 4, 4)}" fill="#000000"/>`;
  const cases: [string, string[]][] = [
    [engine(`<g filter="url(#f)">${path}</g>`, { defs: '<filter id="f"><feGaussianBlur stdDeviation="2"/></filter>' }), ['shadow or blur']],
    [engine(`<g mask="url(#m)">${path}</g>`, { defs: `<mask id="m">${path}</mask>` }), ['mask']],
    [engine(`<g style="mix-blend-mode:multiply">${path}</g>`), ['blend']],
    [engine('<image href="data:image/png;base64,AA"/>'), ['image']],
    ...[
      engine('<text>Hi</text>'), engine('<path d="M102 202A1 1 0 0 1 104 204" fill="#000000"/>'), engine('<path d="M102" fill="#000000"/>'), engine('<path d="M1 x" fill="#000000"/>'),
      engine(`<path d="${box(102, 202, 4, 4)}"/>`), engine(`<g transform="rotate(45)">${path}</g>`), engine(`<g transform="translate(a b)">${path}</g>`),
      engine(`<g clip-path="url(#none)">${path}</g>`), engine(`<g clip-path="url(#e)">${path}</g>`, { defs: '<clipPath id="e"></clipPath>' }),
      engine(`<g clip-path="url(#e)">${path}</g>`, { defs: '<clipPath id="e"><path d=""/></clipPath>' }),
      engine('<g transform="matrix(2 0 0 2 0 0)"><path d="M51 101L55 101" stroke="#000000"/></g>'),
      engine(path).replace('viewBox="0 0', 'viewBox="1 0'), `${engine(path)}<svg/>`, '<svg', '<g></svg>', 'text',
    ].map((text): [string, string[]] => [text, []]),
    [engine(`<path d="${box(102, 202, 4, 4)}" fill="url(#g)"/>`, { defs: '<linearGradient id="g"><stop offset="0"/></linearGradient>' }), ['gradient']],
  ];
  for (const [text, uses] of cases) assert.deepEqual(cleanSvg(text), { svg: text, uses, cut: false }, text);
});
