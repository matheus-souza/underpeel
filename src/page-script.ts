/**
 * The script that a person runs in the page of the built screen. It gives, as JSON, the box of each text, by its
 * lines, and of each element that paints something. It changes nothing in the page and sends nothing.
 */
import { MAX_TEXT } from './page.ts';

const SCRIPT = String.raw`(selector => {
  const items = [], round = v => Math.round(v * 100) / 100;
  const clear = c => /^rgba\(.*, 0\)$|^transparent$|\/ 0(\.0+)?%?\)$/.test(c);
  const canvas = document.createElement('canvas').getContext('2d');
  // The part of the page that the elements around do not hide.
  let clip = [-Infinity, -Infinity, Infinity, Infinity];
  const seen = (x, y, right, bottom, least) => Math.min(right, clip[2]) - Math.max(x, clip[0]) > least && Math.min(bottom, clip[3]) - Math.max(y, clip[1]) > least;
  // What the elements around cut is not on the screen.
  const cut = ([x, y, width, height]) => {
    const left = Math.max(x, clip[0]), top = Math.max(y, clip[1]);
    return [left, top, Math.max(0, Math.min(x + width, clip[2]) - left), Math.max(0, Math.min(y + height, clip[3]) - top)].map(round);
  };
  const add = (kind, x, y, width, height, { ink, ...more } = {}) => items.push({ kind, box: cut([x, y, width, height]), ...more, ...(ink && { ink: cut(ink) }) });
  const visit = node => {
    if (node.nodeType === 3) return text(node);
    if (node.nodeType !== 1) return;
    const s = getComputedStyle(node), r = node.getBoundingClientRect();
    if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0 || (node.checkVisibility && s.display !== 'contents' && !node.checkVisibility())) return;
    // Text for screen readers only.
    if ((s.position !== 'static' && /^rect\((0px, ){3}0px\)$/.test(s.clip)) || /^inset\((50|100)%/.test(s.clipPath)) return;
    if (/^(svg|img|canvas|video|picture)$/i.test(node.tagName)) {
      if (r.width && r.height && seen(r.left, r.top, r.right, r.bottom, 0)) add('image', r.x, r.y, r.width, r.height, drawn(node));
      return;
    }
    const line = ['Top', 'Right', 'Bottom', 'Left'].some(k => parseFloat(s['border' + k + 'Width']) > 0 && !clear(s['border' + k + 'Color']));
    if (r.width && r.height && seen(r.left, r.top, r.right, r.bottom, 0) && (line || !clear(s.backgroundColor) || s.backgroundImage !== 'none' || s.boxShadow !== 'none')) add(node.childNodes.length || node.shadowRoot || /^(input|textarea|select)$/i.test(node.tagName) ? 'box' : 'image', r.x, r.y, r.width, r.height);
    if (/^(input|textarea)$/i.test(node.tagName)) return field(node, s, r);
    const inside = node.shadowRoot || node, slotted = node.tagName === 'SLOT' ? node.assignedNodes() : [];
    const before = clip, hides = v => s.display !== 'inline' && s.display !== 'contents' && (v === 'hidden' || v === 'clip');
    if (hides(s.overflowX)) clip = [Math.max(clip[0], r.left), clip[1], Math.min(clip[2], r.right), clip[3]];
    if (hides(s.overflowY)) clip = [clip[0], Math.max(clip[1], r.top), clip[2], Math.min(clip[3], r.bottom)];
    const closed = node.tagName === 'DETAILS' && !node.open;
    (closed ? [...node.children].filter(c => c.tagName === 'SUMMARY').slice(0, 1) : slotted.length ? slotted : inside.childNodes).forEach(visit);
    clip = before;
  };
  const SHAPES = 'path,rect,circle,ellipse,line,polyline,polygon';
  const unpainted = s => +s.opacity === 0 || ((s.fill === 'none' || clear(s.fill)) && (s.stroke === 'none' || clear(s.stroke)));
  // The box of a use element counts all that its symbol has, also an empty square. So every shape there must paint.
  const sprite = (use, bare) => {
    const href = use.href.baseVal, target = href.startsWith('#') && use.getRootNode().getElementById(href.slice(1));
    if (!target) return false;
    const all = (target.matches(SHAPES) ? [target] : [...target.querySelectorAll(SHAPES + ',use')]).map(p => [p, getComputedStyle(p)]).filter(([, s]) => s.display !== 'none');
    // A bare use element gives no paint, so each shape needs its own.
    const paints = p => { const own = p.closest('[fill]:not([fill=none]),[stroke]:not([stroke=none])'); return !!own && target.contains(own); };
    return all.every(([p, s]) => p.tagName !== 'use' && s.visibility !== 'hidden' && !unpainted(s) && (!bare || paints(p)));
  };
  // What an icon draws is smaller than its element. A design gives the shape without its stroke.
  const drawn = node => {
    const ends = [...node.querySelectorAll(SHAPES + ',use')].filter(p => !p.closest('defs,clipPath,mask,symbol')).flatMap(p => {
      const b = p.getBBox(), m = p.getScreenCTM(), s = getComputedStyle(p);
      // A shape that is not drawn, also by a group around it, has no rectangle.
      if (!m || !(b.width || b.height) || !p.getClientRects().length || s.visibility === 'hidden') return [];
      // Many icons have an empty square around them.
      if (p.tagName === 'use' ? +s.opacity === 0 || !sprite(p, unpainted(s)) : unpainted(s)) return [];
      const corners = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].map(([x, y]) => [x * m.a + y * m.c + m.e, x * m.b + y * m.d + m.f]);
      const xs = corners.map(c => c[0]), ys = corners.map(c => c[1]);
      return [[Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]];
    });
    if (!ends.length) return {};
    const [x, y, right, bottom] = [Math.min, Math.min, Math.max, Math.max].map((f, i) => f(...ends.map(e => e[i])));
    return { ink: [x, y, right - x, bottom - y].map(round) };
  };
  const text = node => {
    if (!node.data.trim()) return;
    const range = document.createRange();
    range.selectNodeContents(node);
    const lines = [...range.getClientRects()].filter(l => l.width);
    if (!lines.length) return;
    // A design has the height of the line, which is not the one of the font.
    const height = lines[0].height, extra = (parseFloat(getComputedStyle(node.parentElement || node.getRootNode().host).lineHeight) || height) - height;
    // Chrome puts half of the rest above the font, rounded down to a pixel of the screen, and what is left below. Far
    // down a page the height is less exact, so an exact half can come a little short.
    const above = Math.floor(extra / 2 * devicePixelRatio + 0.02) / devicePixelRatio;
    const x = Math.min(...lines.map(l => l.left)), y = Math.min(...lines.map(l => l.top)) - above;
    const end = Math.max(...lines.map(l => l.right)), bottom = Math.max(...lines.map(l => l.bottom)) + extra - above;
    // Text for screen readers is in a box of 1 px.
    if (seen(x, y, end, bottom, 1)) add('text', x, y, end - x, bottom - y, { text: node.data.replace(/\s+/g, ' ').trim().slice(0, ${MAX_TEXT}) });
  };
  const field = (node, s, r) => {
    const secret = node.type === 'password', value = secret ? '' : node.value || node.placeholder;
    if (!value || /^(hidden|checkbox|radio|range|color|file|image)$/.test(node.type)) return;
    const size = k => parseFloat(s[k]) || 0, height = size('lineHeight') || size('fontSize') * 1.2;
    canvas.font = s.font;
    const top = r.y + size('borderTopWidth') + size('paddingTop'), room = r.height - size('borderTopWidth') - size('paddingTop') - size('borderBottomWidth') - size('paddingBottom');
    const width = canvas.measureText(value).width, left = r.x + size('borderLeftWidth') + size('paddingLeft');
    const free = r.right - size('borderRightWidth') - size('paddingRight') - left - width, end = s.direction === 'rtl' ? 'start' : 'end';
    const x = free > 0 ? left + (s.textAlign === 'center' ? free / 2 : s.textAlign === 'right' || s.textAlign === end ? free : 0) : left;
    if (seen(r.left, r.top, r.right, r.bottom, 1)) add('text', x, node.tagName === 'TEXTAREA' ? top : top + (room - height) / 2, width, height, { text: value.replace(/\s+/g, ' ').trim().slice(0, ${MAX_TEXT}) });
  };
  // A bar that stays in its place would be over the content.
  if (Math.round(scrollX) || Math.round(scrollY)) throw new Error('scroll the page to its start, and run the script again');
  const root = selector ? document.querySelector(selector) : document.body;
  if (!root) throw new Error('no element for ' + selector);
  const page = document.documentElement, r = (selector ? root : page).getBoundingClientRect();
  // The content of a page can be larger than its first element.
  const size = selector ? [r.width, r.height] : [Math.max(r.width, page.scrollWidth), Math.max(r.height, page.scrollHeight)];
  visit(root);
  return JSON.stringify({ underpeel: 'page', root: [r.x, r.y, ...size].map(round), items });
})`;

/** The script for the whole page, or for the first element of a CSS selector. */
export const pageScript = (selector?: string): string => `${SCRIPT}(${selector === undefined ? '' : JSON.stringify(selector)})`;
