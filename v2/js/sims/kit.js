// What every small simulation shares: its frame, its controls, and a few drawing helpers in the site's materials.
import { h, clamp, mix, rove } from '../core/dom.js';
import { animate, onMotion, still, wake } from '../core/ticker.js';
import { diagram } from '../core/diagram.js';

export const C = { bg: '#0d0f12', grid: '#22252c', wire: '#4b505d', ceramic: '#dcdcda', lip: '#8d8d8a', ink: '#f5f5f5', soft: '#c2c6ce', mute: '#858b98', acc: '#ff4810', acc2: '#ff794d', on: '#0c0806' };

/** Builds one simulation: { title, text, make(ui) }. make returns a tick function, or nothing if a diagram does the work. */
export function cell(sim) {
  const view = h('div', { class: 'view' }), controls = h('div', { class: 'sim-controls' }), out = h('output', { class: 'readout', 'aria-live': 'off' });
  const el = h('article', { class: 'sim' }, view, h('h4', { text: sim.title }), h('p', { text: sim.text }), controls, out);
  let item = null, awake = 0, quiet = 0, words = '', dg = null, ran = 0;
  // With motion switched off nothing runs by itself, but pressing something still shows its effect.
  const touched = () => {
    quiet = 0; out.setAttribute('aria-live', 'polite'); setTimeout(() => out.setAttribute('aria-live', 'off'), 4000);
    if (still() && item) { awake = 6; item.forced = true; if (dg) dg.item.forced = true; wake(); }
  };
  const ui = {
    view,
    say(text) { words = text; },
    key(label, act, cls = '') { const b = h('button', { class: `key small ${cls}`, type: 'button', onclick: () => { touched(); act(b); } }, label); controls.append(b); return b; },
    pick(name, options, act, start = 0) {
      const keys = options.map(([id, label], i) => h('button', { class: 'key small', type: 'button', role: 'radio', 'aria-checked': String(i === start), tabindex: i === start ? 0 : -1, onclick: e => {
        for (const k of keys) { const on = k === e.currentTarget; k.setAttribute('aria-checked', on); k.tabIndex = on ? 0 : -1; }
        touched(); act(id);
      } }, label));
      const group = h('div', { class: 'pick', role: 'radiogroup', 'aria-label': name }, keys);
      rove(group, k => k.click());
      controls.append(group);
    },
    range(name, { min, max, value, step }, act) {
      const input = h('input', { type: 'range', min, max, value, step, 'aria-label': name, oninput: () => { touched(); act(+input.value); paint(); } });
      const paint = () => input.style.setProperty('--fill', (input.value - min) / (max - min));
      controls.append(h('label', { class: 'range' }, h('span', { text: name }), input));
      paint();
    },
    /** Following controls start on a new line. */
    row() { controls.append(h('span', { class: 'break' })); },
    /** A 2D canvas that fills the view. */
    canvas() {
      const node = h('canvas', { 'aria-hidden': 'true' }), g = { ctx: node.getContext('2d'), w: 0, h: 0 };
      const fit = () => {
        const k = Math.min(2, devicePixelRatio || 1);
        g.w = node.clientWidth; g.h = node.clientHeight; node.width = Math.round(g.w * k); node.height = Math.round(g.h * k);
        g.ctx.setTransform(k, 0, 0, k, 0, 0); g.ready = g.w > 0;
        warm(); step(0);
      };
      view.append(node);
      new ResizeObserver(fit).observe(node);
      g.clear = () => g.ctx.clearRect(0, 0, g.w, g.h);
      return g;
    },
    diagram(spec) { const host = h('div'); view.append(host); dg = diagram(host); dg.show({ wide: 0, ...spec }); return dg; },
  };
  const tick = sim.make(ui);
  function step(dt) { tick?.(dt); ran += dt; quiet -= dt; if (quiet <= 0 || !dt) { quiet = .22; if (out.textContent !== words) out.textContent = words; } }
  // A still needs something to look at: run the first seconds at once.
  function warm() { if (still()) while (ran < (sim.warm ?? 0)) step(1 / 30); }
  item = animate(view, dt => { step(dt); if (item.forced && (awake -= dt) <= 0) { item.forced = false; if (dg) dg.item.forced = false; } });
  onMotion(() => { warm(); step(0); });
  step(0);
  return el;
}

// ---- Drawing ----
export const font = (size, weight = 560) => `${weight} ${size}px Digits, "Hubot Sans", sans-serif`;
export function text(ctx, value, x, y, { size = 13, weight = 540, color = C.soft, align = 'center' } = {}) {
  ctx.font = font(size, weight); ctx.fontStretch = 'semi-condensed'; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillStyle = color;
  ctx.fillText(value, x, y);
}
/** A block in one of the site's materials: code, hot, store, off (hatched), dashed. */
export function block(ctx, x, y, w, height, label, kind = 'code', size = 13.5) {
  const [top, fill, lip, ink] = { code: ['#3c414c', '#23272f', '#08090b', C.ink], hot: ['#ff9068', C.acc, '#a82a03', C.on], store: ['#fff', C.ceramic, C.lip, '#101114'], off: ['#23262d', '#0a0b0d', '#08090b', C.mute], dashed: [null, null, null, C.mute] }[kind];
  ctx.beginPath(); ctx.roundRect(x, y, w, height, 4);
  if (kind === 'dashed') { ctx.strokeStyle = '#3a3f4a'; ctx.lineWidth = 1.2; ctx.setLineDash([4, 4]); ctx.stroke(); ctx.setLineDash([]); }
  else {
    ctx.save(); ctx.clip();
    ctx.fillStyle = fill; ctx.fillRect(x, y, w, height);
    if (kind === 'off') { ctx.strokeStyle = '#1f222a'; ctx.lineWidth = 5; ctx.beginPath(); for (let k = -height; k < w; k += 13) { ctx.moveTo(x + k, y + height); ctx.lineTo(x + k + height, y); } ctx.stroke(); }
    ctx.fillStyle = lip; ctx.fillRect(x, y + height - 3, w, 3); ctx.fillStyle = top; ctx.fillRect(x, y, w, 1);
    ctx.restore();
  }
  if (label) text(ctx, label, x + w / 2, y + height / 2 - 1, { size, weight: 580, color: ink });
}
export function wire(ctx, points, color = C.wire, width = 1.5) {
  ctx.beginPath(); ctx.moveTo(...points[0]);
  for (let i = 1; i < points.length - 1; i++) ctx.arcTo(...points[i], ...points[i + 1], 9);
  ctx.lineTo(...points[points.length - 1]); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
}
export const dot = (ctx, x, y, r = 5, color = '#fff') => { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = color; ctx.fill(); };
export function capsule(ctx, x, y, w = 17, height = 10, color = C.acc) { ctx.beginPath(); ctx.roundRect(x - w / 2, y - height / 2, w, height, height / 2); ctx.fillStyle = color; ctx.fill(); }
export function cross(ctx, x, y, r = 5) { ctx.beginPath(); ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r); ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r); ctx.strokeStyle = C.acc; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.stroke(); ctx.lineCap = 'butt'; }
/** Limits and targets are dashed and named. Grid lines never are. */
export function limit(ctx, y, x0, x1, label) {
  ctx.setLineDash([6, 4]); ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.strokeStyle = C.soft; ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]);
  text(ctx, label, x1, y - 10, { align: 'right', size: 12.5 });
}
/** Point at fraction u along a polyline. */
export function along(points, u) {
  const len = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
  let d = clamp(u) * len.reduce((a, b) => a + b, 0), i = 0;
  while (i < len.length - 1 && d > len[i]) d -= len[i++];
  return [mix(points[i][0], points[i + 1][0], d / (len[i] || 1)), mix(points[i][1], points[i + 1][1], d / (len[i] || 1))];
}
