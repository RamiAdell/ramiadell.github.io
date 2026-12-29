// Interactive system diagrams: HTML nodes over SVG wires, with packets that travel along them.
//
// Spec: { nodes: { id: [label, type, [x, y], note, options] }, edges: [[a, b, options]], boxes: { id: [label, [members], options] } }
// Positions are percentages of the board. Narrow boards swap the axes, unless the spec says keep or a node has options.tall.
// Edge options: how (h, v, hv, vh: shape of the route), tall (the same on narrow boards, '' = automatic), arrow (a or b), gate, ghost.
//
// Travel strings describe movement: "client>api>db" goes along two wires. The sign says what is moving:
//   >  request     *  event or message     ~  response or data     !  failure     name?  waits there first
// Commas separate packets that leave together.
import { h, s, set, clamp, mix, ease } from './dom.js';
import { animate, still, wake } from './ticker.js';

const KIND = { '>': 'req', '*': 'evt', '~': 'res', '!': 'err' };
export const parse = go => (go ?? '').split(',').filter(run => run.trim()).map(run => {
  const t = run.trim().split(/([>*~!])/), hops = [];
  for (let i = 1; i < t.length; i += 2) hops.push({ a: t[i - 1].replace('?', '').trim(), b: t[i + 1].replace('?', '').trim(), kind: KIND[t[i]], wait: t[i + 1].includes('?') });
  return hops;
});

const SIZE = { node: [132, 54, 104, 48], port: [104, 40, 92, 38], store: [132, 58, 104, 52], fn: [136, 54, 108, 48], ext: [132, 54, 104, 48], client: [108, 54, 92, 44] };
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

export function diagram(host, { onnote, interactive = false } = {}) {
  const bounds = s('g'), wires = s('g'), labels = s('g', { class: 'labels' }), packets = s('g');
  const svg = s('svg', { 'aria-hidden': 'true' }, bounds, wires, labels, packets), layer = h('div', { class: 'nodes' });
  host.classList.add('dg');
  host.append(svg, layer);
  let spec = null, W = 0, H = 0, tall = false, morph = 1, runs = [], boxes = new Map(), edges = [];
  const nodes = new Map();

  const target = id => {
    const [, type = 'node', at, , o = {}] = spec.nodes[id], size = SIZE[type] ?? SIZE.node;
    const px = (v, whole) => typeof v === 'string' ? parseFloat(v) / 100 * whole : v;
    const given = tall ? o.tallSize ?? spec.tallSize : o.size ?? spec.size;
    const w = Math.min(px(given?.[0] ?? (tall ? size[2] : size[0]), W), W), height = px(given?.[1] ?? (tall ? size[3] : size[1]), H);
    const [x, y] = tall ? o.tall ?? (spec.keep ? at : [at[1], at[0]]) : at;
    return { x: w / 2 + (W - w) * x / 100, y: height / 2 + (H - height) * y / 100, w, h: height };
  };
  const absent = id => tall && !!(spec.nodes[id]?.[4] ?? spec.boxes?.[id]?.[2])?.wideOnly;
  const nearest = (map, r) => [...map.values()].map(n => n.now).filter(Boolean).sort((a, b) => Math.hypot(a.x - r.x, a.y - r.y) - Math.hypot(b.x - r.x, b.y - r.y))[0];

  function show(next) {
    const first = !spec;
    spec = next; runs = []; packets.replaceChildren();
    measure();
    const old = new Map([...nodes].filter(([, n]) => n.now));
    for (const [id, n] of nodes) if (!spec.nodes[id]) { nodes.delete(id); n.el.classList.add('out'); if (still()) n.el.remove(); else setTimeout(() => n.el.remove(), 260); }
    for (const [id, [label, type = 'node', , note]] of Object.entries(spec.nodes)) {
      let n = nodes.get(id);
      if (!n) {
        const el = h(interactive ? 'button' : 'div', { class: 'node fresh', type: interactive ? 'button' : null, 'data-id': id });
        n = { el, from: null };
        for (const [on, value] of [['pointerenter', id], ['focus', id], ['pointerleave', null], ['blur', null]]) el.addEventListener(on, () => onnote?.(value));
        el.addEventListener('click', () => onnote?.(id));
        el.addEventListener('animationend', e => { if (e.animationName === 'hit') el.classList.remove('hit'); });
        nodes.set(id, n);
        layer.append(el);
      }
      n.el.className = `node ${type}` + (n.now ? '' : ' fresh');
      n.el.replaceChildren(h('b', { text: label }), h('em', { class: 'mark' }));
      if (interactive) n.el.setAttribute('aria-label', note ? `${label}: ${note}` : label);
      n.to = target(id);
      n.from = n.now ?? (first ? null : nearest(old, n.to)) ?? n.to;
    }
    if (interactive) [...nodes.values()].forEach((n, i) => { n.el.tabIndex = i ? -1 : 0; layer.append(n.el); });
    const outer = new Map(boxes);
    boxes = new Map(Object.entries(spec.boxes ?? {}).map(([id, [label, members, o = {}]]) => {
      const b = { label, members, o, el: s('path'), text: s('text', { text: label }), now: outer.get(id)?.now };
      b.to = hull(b);
      b.from = b.now ?? nearest(outer, b.to) ?? b.to;
      return [id, b];
    }));
    bounds.replaceChildren(...[...boxes.values()].map(b => set(b.el, { class: `bound ${b.o.kind ?? ''}` })));
    labels.replaceChildren(...[...boxes.values()].map(b => b.text));
    edges = (spec.edges ?? []).map(([a, b, o = {}]) => ({ a, b, o, el: s('path'), tip: o.arrow ? s('path', { class: 'tip', d: 'M-8-4.5 0 0-8 4.5' }) : null, gate: o.gate ? s('rect', { class: 'breaker', x: -5, y: -5, width: 10, height: 10, rx: 2 }) : null }));
    for (const e of edges) idle(e);
    wires.replaceChildren(...edges.flatMap(e => [e.el, e.tip, e.gate].filter(Boolean)));
    morph = first || still() ? 1 : 0;
    paint();
    requestAnimationFrame(() => { for (const n of nodes.values()) n.el.classList.remove('fresh'); });
    wake();
  }

  /** Rectangle around a box's members, kept inside the board. */
  function hull({ members, o }) {
    const all = members.filter(id => !absent(id)).map(id => spec.nodes[id] ? target(id) : boxesTo(id));
    const [px, py] = (tall ? o.tallPad : null) ?? o.pad ?? [16, 16], head = o.side ? tall ? 16 : 0 : o.head ?? 20;
    const x0 = Math.max(1, Math.min(...all.map(r => r.x - r.w / 2)) - px), x1 = Math.min(W - 1, Math.max(...all.map(r => r.x + r.w / 2)) + px);
    const y0 = Math.max(1, Math.min(...all.map(r => r.y - r.h / 2)) - py - head), y1 = Math.min(H - 1, Math.max(...all.map(r => r.y + r.h / 2)) + py);
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
  }
  const boxesTo = id => { const [label, members, o = {}] = spec.boxes[id]; return hull({ label, members, o }); };

  function measure() {
    const r = host.getBoundingClientRect();
    tall = r.width < (spec?.wide ?? 660);
    host.classList.toggle('tall', tall);
    host.style.setProperty('--rows', spec?.rows ?? 5);
    // Zero while the host is not in the document yet. The resize observer brings the real size.
    const c = getComputedStyle(host), px = side => parseFloat(c['padding' + side]) || 0;
    W = Math.max(0, host.clientWidth - px('Left') - px('Right'));
    H = Math.max(0, host.clientHeight - px('Top') - px('Bottom'));
    set(svg, { viewBox: `0 0 ${W} ${H}`, width: W, height: H });
  }
  function layout() {
    if (!spec) return;
    measure();
    for (const [id, n] of nodes) n.to = n.from = target(id);
    for (const b of boxes.values()) b.to = b.from = hull(b);
    morph = 1;
    paint();
  }
  new ResizeObserver(layout).observe(host);

  function paint() {
    const t = ease(morph), at = (a, b) => ({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), w: mix(a.w, b.w, t), h: mix(a.h, b.h, t) });
    for (const [id, n] of nodes) {
      const r = n.now = at(n.from, n.to);
      n.el.hidden = absent(id);
      n.el.style.cssText = `width:${r.w}px;height:${r.h}px;transform:translate(${r.x - r.w / 2}px,${r.y - r.h / 2}px)`;
    }
    for (const [id, b] of boxes) {
      b.el.style.display = b.text.style.display = absent(id) ? 'none' : '';
      const r = b.now = at(b.from, b.to), x = r.x - r.w / 2, y = r.y - r.h / 2, k = 10;
      if (b.o.kind === 'hex') {
        const c = tall ? [[.5, 0], [1, .2], [1, .8], [.5, 1], [0, .8], [0, .2]] : [[0, .5], [.17, 0], [.83, 0], [1, .5], [.83, 1], [.17, 1]];
        b.el.setAttribute('d', 'M' + c.map(([u, v]) => `${x + u * r.w} ${y + v * r.h}`).join('L') + 'Z');
        set(b.text, { x: r.x, y: tall ? y + r.h * .93 : y + 19, 'text-anchor': 'middle' });
      } else {
        b.el.setAttribute('d', `M${x + k} ${y}h${r.w - 2 * k}q${k} 0 ${k} ${k}v${r.h - 2 * k}q0 ${k} ${-k} ${k}h${2 * k - r.w}q${-k} 0 ${-k} ${-k}v${2 * k - r.h}q0 ${-k} ${k} ${-k}z`);
        const beside = b.o.side && !tall;
        set(b.text, { x: beside ? x + r.w - 12 : x + 12, y: beside ? r.y + 5 : y + (tall ? 15 : 17), 'text-anchor': beside ? 'end' : 'start' });
      }
    }
    const rect = id => nodes.get(id)?.now ?? boxes.get(id)?.now;
    for (const e of edges) {
      const how = tall ? e.o.tall ?? (spec.keep ? e.o.how : swap[e.o.how]) : e.o.how, a = rect(e.a), b = rect(e.b);
      if (!a || !b) throw Error(`Edge ${e.a}-${e.b} has no end`);
      if (absent(e.a) || absent(e.b)) { e.el.setAttribute('d', 'M0 0'); e.length = 0; continue; }
      const points = route(a, b, how);
      e.el.setAttribute('d', curve(points));
      e.length = e.el.getTotalLength();
      if (e.tip) {
        const [p, q] = e.o.arrow === 'a' ? [points[0], points[1]] : [points[points.length - 1], points[points.length - 2]];
        e.tip.setAttribute('transform', `translate(${p[0]} ${p[1]}) rotate(${Math.atan2(p[1] - q[1], p[0] - q[0]) * 180 / Math.PI})`);
      }
      if (e.gate) { const m = e.el.getPointAtLength(e.length / 2); e.gate.setAttribute('transform', `translate(${m.x} ${m.y})`); }
    }
  }

  function idle(e) { e.el.setAttribute('class', e.o.ghost ? 'wire ghost' : 'wire'); e.tip?.classList.remove('on'); }
  const wireOf = (a, b) => {
    const e = edges.find(e => e.a === a && e.b === b), back = e ? null : edges.find(e => e.a === b && e.b === a);
    if (!e && !back) throw Error(`No wire between ${a} and ${b}`);
    return { edge: e ?? back, back: !e };
  };
  const pulse = id => {
    const el = nodes.get(id)?.el;
    if (!el) return;
    el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit');
  };

  /** Runs one travel string. onhop(id) fires at every arrival, ondone() when all of its packets are in.
   *  side: a background packet that neither clears nor highlights the current route. */
  function travel(go, { onhop, ondone, speed = 1, wait = 1.5, side = false } = {}) {
    if (!side) clear();
    const parsed = parse(go), group = { left: parsed.length, onhop, ondone, speed, wait, side };
    if (!side) for (const hops of parsed) for (const hop of hops) { const w = wireOf(hop.a, hop.b); w.edge.el.classList.add('on', hop.kind); w.edge.tip?.classList.add('on'); }
    if (still() && !item.forced) {
      for (const hops of parsed) { hops.forEach(hop => onhop?.(hop.b)); pulse(hops[hops.length - 1].b); }
      return ondone?.();
    }
    if (!parsed.length) return ondone?.();
    for (const hops of parsed) runs.push({ hops, group, i: 0, u: 0, hold: 0, el: null });
    wake();
  }
  function clear() {
    runs = runs.filter(run => run.group.side || run.el?.remove());
    for (const e of edges) idle(e);
    for (const n of nodes.values()) n.el.classList.remove('waiting');
  }

  function tick(dt) {
    if (morph < 1) { morph = Math.min(1, morph + dt / .7); paint(); if (morph < 1) return; }
    if (!runs.length) return;
    for (const run of runs) {
      const hop = run.hops[run.i];
      if (!hop) continue;
      if (run.hold > 0) { run.hold -= dt; if (run.hold <= 0) { nodes.get(run.at).el.classList.remove('waiting'); } continue; }
      const { edge, back } = wireOf(hop.a, hop.b);
      if (!run.el) { run.el = s('g', { class: `packet ${hop.kind}` }, shape[hop.kind]()); packets.append(run.el); }
      run.u = Math.min(1, run.u + dt * run.group.speed / clamp(edge.length / 330, .42, 1.15));
      const d = ease(run.u) * edge.length, p = edge.el.getPointAtLength(back ? edge.length - d : d), q = edge.el.getPointAtLength(clamp(back ? edge.length - d - 1 : d + 1, 0, edge.length));
      run.el.setAttribute('transform', `translate(${p.x} ${p.y})` + (hop.kind === 'evt' && Math.hypot(q.x - p.x, q.y - p.y) > .2 ? ` rotate(${Math.atan2(q.y - p.y, q.x - p.x) * 180 / Math.PI})` : ''));
      if (run.u < 1) continue;
      run.el.remove(); run.el = null; run.u = 0; run.i++;
      pulse(hop.b);
      run.group.onhop?.(hop.b);
      if (hop.wait) { run.hold = run.group.wait; run.at = hop.b; nodes.get(hop.b)?.el.classList.add('waiting'); }
    }
    const finished = runs.filter(run => !run.hops[run.i] && run.hold <= 0);
    runs = runs.filter(run => !finished.includes(run));
    for (const { group } of finished) if (--group.left === 0) group.ondone?.();
  }
  const item = animate(host, tick);

  return {
    show, travel, clear, item, pulse,
    /** Small state label on a node, such as "pending". */
    mark(id, text) { const el = nodes.get(id)?.el; if (el) { el.querySelector('.mark').textContent = text ?? ''; el.classList.toggle('marked', !!text); } },
    unmark() { for (const n of nodes.values()) { n.el.classList.remove('marked', 'down', 'lit'); n.el.querySelector('.mark').textContent = ''; } },
    lit(id) { for (const [key, n] of nodes) n.el.classList.toggle('lit', key === id); },
    down(id, on = true) { nodes.get(id)?.el.classList.toggle('down', on); },
    node: id => nodes.get(id)?.el,
    get tall() { return tall; },
    stop() { item.stop(); },
  };
}
