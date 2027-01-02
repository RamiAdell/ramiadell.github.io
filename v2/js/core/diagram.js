// System diagrams for the projects: HTML nodes over SVG wires, with packets that travel along them.
//
// Spec: { nodes: { id: [label, type, [x, y], note, options] }, edges: [[a, b, options]], boxes: { id: [label, [members], options] } }
// Positions are percentages of the board. Narrow boards swap the axes, unless a node has options.tall.
// Edge options: how (h, v, hv, vh: shape of the route), tall (the same on narrow boards, '' = automatic), arrow (a or b), gate.
//
// Travel strings describe movement: "client>api>db" goes along two wires. The sign says what is moving:
//   >  request     *  event or message     ~  response or data     !  failure     name?  waits there first
// Commas separate packets that leave together.
import { h, s, set, clamp, ease } from './dom.js';
import { animate, still, wake } from './ticker.js';

const KIND = { '>': 'req', '*': 'evt', '~': 'res', '!': 'err' };
export const parse = go => (go ?? '').split(',').filter(run => run.trim()).map(run => {
  const t = run.trim().split(/([>*~!])/), hops = [];
  for (let i = 1; i < t.length; i += 2) hops.push({ a: t[i - 1].replace('?', '').trim(), b: t[i + 1].replace('?', '').trim(), kind: KIND[t[i]], wait: t[i + 1].includes('?') });
  return hops;
});

const SIZE = { node: [132, 54, 104, 48], store: [132, 58, 104, 52], client: [108, 54, 92, 44] };
const swap = { h: 'v', v: 'h', hv: 'vh', vh: 'hv' };

/** Orthogonal route between two rectangles, as points. how: h, v (Z shapes), hv, vh (L shapes). */
function route(a, b, how) {
  const dx = b.x - a.x, dy = b.y - a.y, sx = Math.sign(dx) || 1, sy = Math.sign(dy) || 1;
  const gx = Math.abs(dx) - (a.w + b.w) / 2, gy = Math.abs(dy) - (a.h + b.h) / 2;
  const ax = a.x + sx * a.w / 2, bx = b.x - sx * b.w / 2, ay = a.y + sy * a.h / 2, by = b.y - sy * b.h / 2;
  // A straight wire aims at the middle of the smaller node, or at the middle of the stretch both share.
  const level = (p, q, P, Q) => {
    const from = Math.max(p - P / 2, q - Q / 2) + 7, to = Math.min(p + P / 2, q + Q / 2) - 7;
    return clamp(P <= Q ? p : q, from, to);
  };
  if (!how) {
    if (gx > 0 && gy < -14) { const y = level(a.y, b.y, a.h, b.h); return [[ax, y], [bx, y]]; }
    if (gy > 0 && gx < -14) { const x = level(a.x, b.x, a.w, b.w); return [[x, ay], [x, by]]; }
    how = gx > gy ? 'h' : 'v';
  }
  if (how === 'h') { const m = (ax + bx) / 2; return [[ax, a.y], [m, a.y], [m, b.y], [bx, b.y]]; }
  if (how === 'v') { const m = (ay + by) / 2; return [[a.x, ay], [a.x, m], [b.x, m], [b.x, by]]; }
  return how === 'hv' ? [[ax, a.y], [b.x, a.y], [b.x, by]] : [[a.x, ay], [a.x, b.y], [bx, b.y]];
}
function curve(points, r = 11) {
  let d = `M${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length; i++) {
    const p = points[i], q = points[i - 1], n = points[i + 1];
    if (!n) { d += `L${p[0]} ${p[1]}`; break; }
    const l1 = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1, l2 = Math.hypot(n[0] - p[0], n[1] - p[1]) || 1, k = Math.min(r, l1 / 2, l2 / 2);
    d += `L${p[0] - (p[0] - q[0]) / l1 * k} ${p[1] - (p[1] - q[1]) / l1 * k}Q${p[0]} ${p[1]} ${p[0] + (n[0] - p[0]) / l2 * k} ${p[1] + (n[1] - p[1]) / l2 * k}`;
  }
  return d;
}

const shape = {
  req: () => s('circle', { r: 5.5 }),
  evt: () => s('rect', { x: -9, y: -5.5, width: 18, height: 11, rx: 3 }),
  res: () => s('circle', { r: 4.5 }),
  err: () => s('path', { d: 'M-5-5 5 5M5-5-5 5' }),
};

/** Draws spec inside host, which must be visible. onnote(id or null) fires when a part is pointed at or focused. */
export function diagram(host, spec, onnote) {
  const layer = h('div', { class: 'nodes' }), packets = s('g');
  let W = 0, H = 0, tall = false, runs = [];
  const absent = id => tall && !!(spec.nodes[id]?.[4] ?? spec.boxes?.[id]?.[2])?.wideOnly;

  const nodes = new Map(Object.entries(spec.nodes).map(([id, [label, type, , note]], i) => {
    const el = h('button', { class: `node ${type}`, type: 'button', tabindex: i ? -1 : 0, 'aria-label': note ? `${label}: ${note}` : label }, h('b', { text: label }), h('em', { class: 'mark' }));
    for (const [on, value] of [['pointerenter', id], ['focus', id], ['click', id], ['pointerleave', null], ['blur', null]]) el.addEventListener(on, () => onnote(value));
    el.addEventListener('animationend', e => { if (e.animationName === 'hit') el.classList.remove('hit'); });
    return [id, { el }];
  }));
  const boxes = new Map(Object.entries(spec.boxes ?? {}).map(([id, [label, members, o = {}]]) => [id, { members, o, el: s('path', { class: `bound ${o.kind ?? ''}` }), text: s('text', { text: label }) }]));
  const edges = spec.edges.map(([a, b, o = {}]) => ({
    a, b, o, el: s('path', { class: 'wire' }),
    tip: o.arrow ? s('path', { class: 'tip', d: 'M-8-4.5 0 0-8 4.5' }) : null,
    gate: o.gate ? s('rect', { class: 'breaker', x: -5, y: -5, width: 10, height: 10, rx: 2 }) : null,
  }));
  const svg = s('svg', { 'aria-hidden': 'true' }, s('g', {}, [...boxes.values()].map(b => b.el)), s('g', {}, edges.flatMap(e => [e.el, e.tip, e.gate])), s('g', { class: 'labels' }, [...boxes.values()].map(b => b.text)), packets);
  layer.append(...[...nodes.values()].map(n => n.el));
  host.classList.add('dg');
  host.style.setProperty('--rows', spec.rows);
  host.append(svg, layer);

  // ---- Layout ----
  function rect(id) {
    const [, type, at, , o = {}] = spec.nodes[id], size = SIZE[type] ?? SIZE.node;
    const px = (v, whole) => typeof v === 'string' ? parseFloat(v) / 100 * whole : v;
    const given = tall ? o.tallSize ?? spec.tallSize : o.size;
    const w = Math.min(px(given?.[0] ?? (tall ? size[2] : size[0]), W), W), height = px(given?.[1] ?? (tall ? size[3] : size[1]), H);
    const [x, y] = tall ? o.tall ?? [at[1], at[0]] : at;
    return { x: w / 2 + (W - w) * x / 100, y: height / 2 + (H - height) * y / 100, w, h: height };
  }
  /** Rectangle around a box's members, kept inside the board. */
  function hull({ members, o }) {
    const all = members.filter(id => !absent(id)).map(rect), [px, py] = (tall ? o.tallPad : null) ?? o.pad, top = o.head ?? 20;
    const x0 = Math.max(1, Math.min(...all.map(r => r.x - r.w / 2)) - px), x1 = Math.min(W - 1, Math.max(...all.map(r => r.x + r.w / 2)) + px);
    const y0 = Math.max(1, Math.min(...all.map(r => r.y - r.h / 2)) - py - top), y1 = Math.min(H - 1, Math.max(...all.map(r => r.y + r.h / 2)) + py);
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
  }
  function layout() {
    if (!host.clientWidth) return;      // behind another tab
    tall = host.clientWidth < 660;
    host.classList.toggle('tall', tall);
    W = host.clientWidth; H = host.clientHeight;
    set(svg, { viewBox: `0 0 ${W} ${H}`, width: W, height: H });
    for (const [id, n] of nodes) {
      const r = n.at = rect(id);
      n.el.hidden = absent(id);
      n.el.style.cssText = `width:${r.w}px;height:${r.h}px;transform:translate(${r.x - r.w / 2}px,${r.y - r.h / 2}px)`;
    }
    for (const [id, b] of boxes) {
      const r = b.at = hull(b), x = r.x - r.w / 2, y = r.y - r.h / 2, k = 10;
      b.el.style.display = b.text.style.display = absent(id) ? 'none' : '';
      b.el.setAttribute('d', `M${x + k} ${y}h${r.w - 2 * k}q${k} 0 ${k} ${k}v${r.h - 2 * k}q0 ${k} ${-k} ${k}h${2 * k - r.w}q${-k} 0 ${-k} ${-k}v${2 * k - r.h}q0 ${-k} ${k} ${-k}z`);
      set(b.text, { x: x + 12, y: y + (tall ? 15 : 17) });
    }
    const end = id => (nodes.get(id) ?? boxes.get(id)).at;
    for (const e of edges) {
      const points = route(end(e.a), end(e.b), tall ? e.o.tall ?? swap[e.o.how] : e.o.how);
      e.el.setAttribute('d', curve(points));
      e.length = e.el.getTotalLength();
      if (e.tip) {
        const [p, q] = e.o.arrow === 'a' ? [points[0], points[1]] : [points[points.length - 1], points[points.length - 2]];
        e.tip.setAttribute('transform', `translate(${p[0]} ${p[1]}) rotate(${Math.atan2(p[1] - q[1], p[0] - q[0]) * 180 / Math.PI})`);
      }
      if (e.gate) { const m = e.el.getPointAtLength(e.length / 2); e.gate.setAttribute('transform', `translate(${m.x} ${m.y})`); }
    }
  }

  // ---- Movement ----
  const wireOf = (a, b) => {
    const edge = edges.find(e => e.a === a && e.b === b);
    return edge ? { edge, back: false } : { edge: edges.find(e => e.a === b && e.b === a), back: true };
  };
  const pulse = id => {
    const el = nodes.get(id)?.el;
    if (!el) return;
    el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit');
  };
  /** Runs one travel string. ondone() fires when all of its packets are in. */
  function travel(go, ondone) {
    clear();
    const parsed = parse(go), group = { left: parsed.length, ondone };
    for (const hop of parsed.flat()) { const { edge } = wireOf(hop.a, hop.b); edge.el.classList.add(hop.kind); edge.tip?.classList.add('on'); }
    if (still()) { for (const hops of parsed) pulse(hops[hops.length - 1].b); return ondone?.(); }
    for (const hops of parsed) runs.push({ hops, group, i: 0, u: 0, hold: 0, el: null });
    wake();
  }
  function clear() {
    runs = []; packets.replaceChildren();
    for (const e of edges) { e.el.setAttribute('class', 'wire'); e.tip?.classList.remove('on'); }
    for (const n of nodes.values()) n.el.classList.remove('waiting');
  }
  animate(host, dt => {
    for (const run of runs) {
      const hop = run.hops[run.i];
      if (!hop) continue;
      if (run.hold > 0) { run.hold -= dt; if (run.hold <= 0) nodes.get(run.at).el.classList.remove('waiting'); continue; }
      const { edge, back } = wireOf(hop.a, hop.b);
      if (!run.el) { run.el = s('g', { class: `packet ${hop.kind}` }, shape[hop.kind]()); packets.append(run.el); }
      run.u = Math.min(1, run.u + dt / clamp(edge.length / 330, .42, 1.15));
      const d = ease(run.u) * edge.length, p = edge.el.getPointAtLength(back ? edge.length - d : d), q = edge.el.getPointAtLength(clamp(back ? edge.length - d - 1 : d + 1, 0, edge.length));
      run.el.setAttribute('transform', `translate(${p.x} ${p.y})` + (hop.kind === 'evt' && Math.hypot(q.x - p.x, q.y - p.y) > .2 ? ` rotate(${Math.atan2(q.y - p.y, q.x - p.x) * 180 / Math.PI})` : ''));
      if (run.u < 1) continue;
      run.el.remove(); run.el = null; run.u = 0; run.i++;
      pulse(hop.b);
      if (hop.wait) { run.hold = 1.5; run.at = hop.b; nodes.get(hop.b).el.classList.add('waiting'); }
    }
    const finished = runs.filter(run => !run.hops[run.i] && run.hold <= 0);
    runs = runs.filter(run => !finished.includes(run));
    for (const { group } of finished) if (--group.left === 0) group.ondone?.();
  });

  layout();
  new ResizeObserver(layout).observe(host);
  return {
    travel, clear,
    /** Small state label on a node, such as "breaker open". */
    mark(id, text) { const { el } = nodes.get(id); el.querySelector('.mark').textContent = text; el.classList.add('marked'); },
    unmark() { for (const { el } of nodes.values()) { el.classList.remove('marked', 'down', 'lit'); el.querySelector('.mark').textContent = ''; } },
    lit(id) { for (const [key, { el }] of nodes) el.classList.toggle('lit', key === id); },
    down(id) { nodes.get(id).el.classList.add('down'); },
  };
}
