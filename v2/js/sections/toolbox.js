// Toolbox as a patch bay: categories, tools and the places they were used, joined by hanging cables.
import { $, $$, h, clamp, damp } from '../core/dom.js';
import { animate, still, wake } from '../core/ticker.js';
import { categories, places } from '../data/toolbox.js';

const list = names => names.length < 2 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

export function start() {
  const root = $('#patch'), canvas = h('canvas', { 'aria-hidden': 'true' }), ctx = canvas.getContext('2d'), out = h('p', { class: 'wired' });
  const cats = [], tools = [], proofs = Object.entries(places).map(([id, [name, kind, href]]) => ({ type: 'proof', id, name, kind, href }));
  for (const [name, own] of categories) {
    const cat = { type: 'cat', name, tools: [] };
    cats.push(cat);
    for (const [tool, where] of own) { const t = { type: 'tool', name: tool, cat, where: where.split(' ').map(id => proofs.find(p => p.id === id)) }; cat.tools.push(t); tools.push(t); }
  }
  const all = [...cats, ...tools, ...proofs];
  for (const item of all) {
    item.el = h('button', { class: item.type, type: 'button', 'aria-pressed': 'false' }, h('span', { text: item.name }), item.kind ? h('small', { text: item.kind }) : null);
    item.el.addEventListener('click', () => { auto = Infinity; out.setAttribute('aria-live', 'polite'); pinned = item; show(item); });
    item.el.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') { auto = Infinity; out.setAttribute('aria-live', 'off'); show(item); } });
    item.el.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') show(pinned); });
  }
  root.append(canvas, ...cats.flatMap((cat, i) => [
    h('div', { class: 'cat-slot', style: `grid-row:${i + 1}` }, cat.el),
    h('ul', { class: 'tools', style: `grid-row:${i + 1}`, 'aria-label': cat.name }, cat.tools.map(t => h('li', {}, t.el))),
  ]), h('div', { class: 'proofs' }, h('ul', { 'aria-label': 'Where I used it' }, proofs.map(p => h('li', {}, p.el)))), out);

  // ---- Selection ----
  let pinned = cats[0], shown = null, auto = 5, narrow = false;
  const touched = item => item.type === 'cat' ? item.tools : item.type === 'tool' ? [item] : tools.filter(t => t.where.includes(item));
  function show(item) {
    shown = item;
    const hot = new Set([item, ...touched(item)]);
    for (const t of touched(item)) { hot.add(t.cat); if (item.type !== 'proof') t.where.forEach(p => hot.add(p)); }
    for (const one of all) { one.el.classList.toggle('hot', hot.has(one)); one.el.setAttribute('aria-pressed', one === pinned); }
    for (const c of cables) { const on = c.tool && (item.type === 'cat' ? c.tool.cat === item : item.type === 'tool' ? c.tool === item : c.a === item || c.b === item); if (on && !c.on) c.speed += 60 + Math.random() * 50; c.on = on; }
    for (const c of cables) if (c.a.type === 'cat') c.on = hot.has(c.a) && hot.has(c.b) && touched(item).includes(c.b);
    // On narrow screens only the chosen category is laid out.
    const open = item.type === 'cat' ? item : item.type === 'tool' ? item.cat : null;
    if (open) { for (const cat of cats) cat.el.parentNode.nextSibling.classList.toggle('closed', cat !== open); for (const p of proofs) p.el.parentNode.classList.toggle('closed', !open.tools.some(t => t.where.includes(p))); }
    const names = item.type === 'proof' ? touched(item).map(t => t.name) : item.type === 'tool' ? item.where.map(p => p.name) : null;
    out.replaceChildren(h('strong', { text: item.name }), item.type === 'cat' ? `: ${list(item.tools.map(t => t.name))}.` : item.type === 'tool' ? `, used in ${list(names)}.` : `: ${list(names)}. `, item.href ? h('a', { class: 'link', href: item.href, text: 'Read more' }) : '');
    if (narrow) measure();
    settle();
  }

  // ---- Cables ----
  const cables = [...cats.flatMap(cat => cat.tools.map(tool => ({ a: cat, b: tool }))), ...tools.flatMap(tool => tool.where.map(place => ({ a: tool, b: place, tool })))]
    .map((c, i) => ({ ...c, on: false, glow: 0, sway: 0, speed: 0, phase: (i * .37) % 1 }));
  let W = 0, H = 0;
  function measure() {
    const box = root.getBoundingClientRect(), k = Math.min(2, devicePixelRatio || 1);
    narrow = box.width < 860;
    root.classList.toggle('narrow', narrow);
    W = root.clientWidth; H = root.clientHeight;
    if (canvas.width !== Math.round(W * k) || canvas.height !== Math.round(H * k)) { canvas.width = Math.round(W * k); canvas.height = Math.round(H * k); }
    ctx.setTransform(k, 0, 0, k, 0, 0);
    for (const item of all) { const r = item.el.getBoundingClientRect(); item.hidden = !r.width; item.y = r.top - box.top + r.height / 2; item.left = r.left - box.left; item.right = r.right - box.left; }
  }
  const curve = c => {
    const x0 = c.a.right + (c.a.type === 'cat' ? 12 : 12), x1 = c.b.left - (c.b.type === 'proof' ? 1 : 12), dx = x1 - x0, sag = c.tool ? clamp(dx * .14, 14, 54) : 6;
    return [x0, c.a.y, x0 + dx * .42 + c.sway * .5, c.a.y + sag, x1 - dx * .42 + c.sway, c.b.y + sag, x1, c.b.y];
  };
  const stroke = ([x0, y0, x1, y1, x2, y2, x3, y3], color, width, lift = 0) => { ctx.beginPath(); ctx.moveTo(x0, y0 + lift); ctx.bezierCurveTo(x1, y1 + lift, x2, y2 + lift, x3, y3 + lift); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); };
  const jack = (x, y, on) => { ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.fillStyle = on ? '#dcdcda' : '#30343d'; ctx.fill(); ctx.beginPath(); ctx.arc(x, y, 3.2, 0, 7); ctx.fillStyle = on ? '#ff4810' : '#050607'; ctx.fill(); };
  function paint(time) {
    ctx.clearRect(0, 0, W, H);
    const seen = cables.filter(c => !c.a.hidden && !c.b.hidden && (!narrow || c.tool));
    for (const c of seen) { const p = curve(c); stroke(p, '#050608', 4.5, 1.5); stroke(p, '#22252c', 3); stroke(p, '#353a45', 1, -1); }
    for (const c of seen) if (c.glow > .01) {
      const p = curve(c);
      ctx.globalAlpha = c.glow; stroke(p, '#6b1c02', 5.5, 1); stroke(p, '#ff4810', 3.6); stroke(p, '#ffa37f', 1, -1);
      if (time !== null) { const u = (time * .32 + c.phase) % 1, v = 1 - u, [x0, y0, x1, y1, x2, y2, x3, y3] = p, B = [v * v * v, 3 * v * v * u, 3 * v * u * u, u * u * u]; ctx.beginPath(); ctx.arc(B[0] * x0 + B[1] * x1 + B[2] * x2 + B[3] * x3, B[0] * y0 + B[1] * y1 + B[2] * y2 + B[3] * y3, 3, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); }
      ctx.globalAlpha = 1;
    }
    for (const item of all) if (!item.hidden) {
      const on = item.el.classList.contains('hot');
      if (item.type === 'cat' && !narrow) jack(item.right + 12, item.y, on);
      if (item.type === 'tool') { if (!narrow) jack(item.left - 12, item.y, on); jack(item.right + 12, item.y, on); }
      if (item.type === 'proof') { ctx.beginPath(); ctx.roundRect(item.left - 7, item.y - 7, 9, 14, 2); ctx.fillStyle = on ? '#dcdcda' : '#30343d'; ctx.fill(); }
    }
  }
  /** Without motion there is no loop, so jump straight to the end state. */
  function settle() { if (still()) { for (const c of cables) { c.glow = c.on ? 1 : 0; c.sway = 0; } paint(null); } else wake(); }
  let clock = 0;
  animate(root, dt => {
    clock += dt;
    if ((auto -= dt) <= 0) { auto = 4.2; pinned = cats[(cats.indexOf(shown) + 1) % cats.length]; show(pinned); }
    for (const c of cables) { c.speed += (-90 * c.sway - 5 * c.speed) * dt; c.sway += c.speed * dt; c.glow = damp(c.glow, c.on ? 1 : 0, 9, dt); }
    paint(clock);
  });
  // Cables swing when the pointer brushes past them.
  let px = null;
  root.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || narrow) return;
    const r = root.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, move = px === null ? 0 : clamp(x - px, -30, 30);
    px = x;
    if (move) for (const c of cables) if (c.tool) { const mx = (c.a.right + c.b.left) / 2, my = (c.a.y + c.b.y) / 2 + 24; if (Math.abs(x - mx) < 110 && Math.abs(y - my) < 26) c.speed = clamp(c.speed + move * 5, -240, 240); }
  });
  new ResizeObserver(() => { measure(); settle(); }).observe(root);
  document.fonts?.ready.then(() => { measure(); settle(); });
  measure(); show(pinned);
}
