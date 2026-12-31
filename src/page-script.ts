/**
 * The script that a person runs in the page of the built screen. It gives, as JSON, the box of each text, by its
 * lines, and of each element that paints something. It changes nothing in the page and sends nothing.
 */
const SCRIPT = String.raw`(selector => {
  const items = [], round = v => Math.round(v * 100) / 100;
  const clear = c => /^rgba\(.*, 0\)$|^transparent$/.test(c);
  const add = (kind, x, y, width, height, more) => items.push({ kind, box: [x, y, width, height].map(round), ...more });
  const canvas = document.createElement('canvas').getContext('2d');
  const visit = node => {
    if (node.nodeType === 3) return text(node);
    if (node.nodeType !== 1) return;
    const s = getComputedStyle(node), r = node.getBoundingClientRect();
    if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return;
    // Text for screen readers only.
    if (s.position !== 'static' && /^rect\((0px, ){3}0px\)$/.test(s.clip)) return;
    if (/^(svg|img|canvas|video|picture)$/i.test(node.tagName)) {
      if (r.width && r.height) add('image', r.x, r.y, r.width, r.height, drawn(node));
      return;
    }
    const line = ['Top', 'Right', 'Bottom', 'Left'].some(k => parseFloat(s['border' + k + 'Width']) > 0 && !clear(s['border' + k + 'Color']));
    if (r.width && r.height && (line || !clear(s.backgroundColor) || s.backgroundImage !== 'none' || s.boxShadow !== 'none')) add(node.childNodes.length || node.shadowRoot || /^(input|textarea|select)$/i.test(node.tagName) ? 'box' : 'image', r.x, r.y, r.width, r.height);
    if (/^(input|textarea)$/i.test(node.tagName)) return field(node, s, r);
    const inside = node.shadowRoot || node, slotted = node.tagName === 'SLOT' ? node.assignedNodes() : [];
    (slotted.length ? slotted : inside.childNodes).forEach(visit);
  };
  // What an icon draws is smaller than its element. A design gives the shape without its stroke.
  const drawn = node => {
    const ends = [...node.querySelectorAll('path,rect,circle,ellipse,line,polyline,polygon')].filter(p => !p.closest('defs,clipPath,mask,symbol')).flatMap(p => {
      const b = p.getBBox(), m = p.getScreenCTM();
      return m && (b.width || b.height) ? [[b.x * m.a + m.e, b.y * m.d + m.f, (b.x + b.width) * m.a + m.e, (b.y + b.height) * m.d + m.f]] : [];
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
    const height = lines[0].height, extra = ((parseFloat(getComputedStyle(node.parentElement || node.getRootNode().host).lineHeight) || height) - height) / 2;
    const x = Math.min(...lines.map(l => l.left)), y = Math.min(...lines.map(l => l.top)) - extra;
    add('text', x, y, Math.max(...lines.map(l => l.right)) - x, Math.max(...lines.map(l => l.bottom)) + extra - y, { text: node.data.replace(/\s+/g, ' ').trim().slice(0, 200) });
  };
  const field = (node, s, r) => {
    const secret = node.type === 'password', value = secret ? '' : node.value || node.placeholder;
    if (!value || /^(hidden|checkbox|radio|range|color|file|image)$/.test(node.type)) return;
    const size = k => parseFloat(s[k]) || 0, height = size('lineHeight') || size('fontSize') * 1.2;
    canvas.font = s.font;
    const top = r.y + size('borderTopWidth') + size('paddingTop'), room = r.height - size('borderTopWidth') - size('paddingTop') - size('borderBottomWidth') - size('paddingBottom');
    add('text', r.x + size('borderLeftWidth') + size('paddingLeft'), node.tagName === 'TEXTAREA' ? top : top + (room - height) / 2, canvas.measureText(value).width, height, { text: value.replace(/\s+/g, ' ').trim().slice(0, 200) });
  };
  const root = selector ? document.querySelector(selector) : document.body;
  if (!root) throw new Error('no element for ' + selector);
  const r = selector ? root.getBoundingClientRect() : document.documentElement.getBoundingClientRect();
  visit(root);
  return JSON.stringify({ underpeel: 'page', root: [r.x, r.y, r.width, r.height].map(round), items });
})`;

/** The script for the whole page, or for the first element of a CSS selector. */
export const pageScript = (selector?: string): string => `${SCRIPT}(${selector === undefined ? '' : JSON.stringify(selector)})`;
