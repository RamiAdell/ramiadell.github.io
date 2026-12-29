// Small DOM helpers shared by every section.
export const $ = (q, el = document) => el.querySelector(q);
export const $$ = (q, el = document) => [...el.querySelectorAll(q)];

const SVG = 'http://www.w3.org/2000/svg';
const apply = (node, props) => {
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  return node;
};
/** Create an HTML element: h('p', { class: 'x', text: 'Hi' }, child, 'text') */
export const h = (tag, props, ...children) => { const n = apply(document.createElement(tag), props); n.append(...children.flat().filter(c => c != null)); return n; };
/** Create an SVG element. */
export const s = (tag, props, ...children) => { const n = apply(document.createElementNS(SVG, tag), props); n.append(...children.flat().filter(c => c != null)); return n; };
export const icon = (id, cls) => s('svg', { viewBox: '0 0 20 20', 'aria-hidden': 'true', class: cls }, s('use', { href: '#i-' + id }));
export const set = (node, props) => apply(node, props);

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const mix = (a, b, t) => a + (b - a) * t;
export const ease = t => t * t * (3 - 2 * t);
/** Frame-rate independent approach: moves a toward b, faster for a larger rate. */
export const damp = (a, b, rate, dt) => mix(b, a, Math.exp(-rate * dt));

/** Arrow keys, Home and End inside a group of radio-like buttons. */
export function rove(group, pick) {
  group.addEventListener('keydown', e => {
    const all = $$('button', group), i = all.indexOf(document.activeElement);
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : step && i >= 0 ? (i + step + all.length) % all.length : -1;
    if (next < 0) return;
    e.preventDefault(); all[next].focus(); pick(all[next]);
  });
}
