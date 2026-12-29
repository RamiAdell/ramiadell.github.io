// Seven principles, one set of 28 blocks that rearranges itself for each of them.
import { $, $$, clamp, damp } from '../core/dom.js';
import { animate, onMotion, reduced, still, wake } from '../core/ticker.js';

const N = 28, INK = '#0c0806', at = i => ({ c: i % 7, r: Math.floor(i / 7) });
let seed = 11;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const scatter = Array.from({ length: N }, () => ({ x: .06 + random() * .88, y: .06 + random() * .88 }));

// place(i, t) → { x, y, w, h, white, hollow, round } in a unit square. links: pairs of blocks, drawn while the principle is active.
const mesh = { dead: 9, path: [], next: 0 };
const near = i => { const { c, r } = at(i), o = r % 2, out = []; for (const [cc, rr] of [[c - 1, r], [c + 1, r], [c - 1 + o, r - 1], [c + o, r - 1], [c - 1 + o, r + 1], [c + o, r + 1]]) if (cc >= 0 && cc < 7 && rr >= 0 && rr < 4) out.push(rr * 7 + cc); return out; };
function findPath() {
  const from = 7, to = 20, prev = new Map([[from, null]]), queue = [from];
  while (queue.length) { const i = queue.shift(); if (i === to) break; for (const n of near(i)) if (n !== mesh.dead && !prev.has(n)) { prev.set(n, i); queue.push(n); } }
  mesh.path = []; for (let i = to; i != null; i = prev.get(i)) mesh.path.unshift(i);
}
const BARS = [2, 3, 1, 13, 3, 2, 4], barOf = BARS.flatMap((n, c) => Array.from({ length: n }, (_, k) => ({ c, k })));
const clusters = [[.25, .25], [.75, .25], [.25, .75], [.75, .75]], blocks = [[.2, .3], [.5, .3], [.8, .3], [.1, .72], [.37, .72], [.63, .72], [.9, .72]];

const shapes = [
  { // sort what is actually being asked
    place(i, t) { const kind = i % 4, k = Math.floor(i / 4), look = { w: .072, h: .072, round: kind === 1 ? 1 : 0, white: kind === 2 ? 1 : 0, hollow: kind === 3 ? 1 : 0 }; return t % 8 < 1 ? { ...look, ...scatter[i] } : { ...look, x: .11 + k * .13, y: .17 + kind * .22 }; }, links: [],
  },
  { // one piece out and back
    place(i, t) { const b = Math.floor(i / 4), k = i % 4, turn = Math.floor(t / 2.6) % 7, out = b === turn ? Math.sin(clamp((t % 2.6) / 2.2) * Math.PI) : 0, up = b < 3 ? -1 : 1; return { x: blocks[b][0] + (k % 2 - .5) * .092, y: blocks[b][1] + (k > 1 ? .046 : -.046) + up * out * .13, w: .082, h: .082, white: b === turn ? 1 : 0 }; }, links: [],
    extra(line, p) { line(.04, .51, .96, .51, 5); for (let b = 0; b < 7; b++) { const y = (p[b * 4].y + p[b * 4 + 2].y) / 2, edge = b < 3 ? y + .09 : y - .09, plug = b < 3 ? .42 : .6; line(blocks[b][0], .51, blocks[b][0], plug, 5); if (Math.abs(edge - plug) < .035) line(blocks[b][0], plug, blocks[b][0], edge, 5); } },
  },
  { // dense inside, thin between
    place(i) { const [cx, cy] = clusters[Math.floor(i / 7)], k = i % 7, a = k * Math.PI / 3; return k === 6 ? { x: cx, y: cy, w: .075, h: .075 } : { x: cx + Math.cos(a) * .155, y: cy + Math.sin(a) * .155, w: .058, h: .058 }; },
    links: [...Array.from({ length: 4 }, (_, c) => { const l = []; for (let a = 0; a < 7; a++) for (let b = a + 1; b < 7; b++) l.push([c * 7 + a, c * 7 + b, 1.4]); return l; }).flat(), [0, 10, 6], [14, 24, 6], [1, 19, 6], [8, 26, 6]],
  },
  { // one direction
    place(i, t) { const { c, r } = at(i), wave = (t * .55 + r * .19) % 1.25; return { x: .08 + c * .14, y: .17 + r * .22, w: .066, h: .066, white: clamp(1 - Math.abs(c / 6 - wave) * 7) }; },
    links: Array.from({ length: N }, (_, i) => i).filter(i => i % 7 < 6).map(i => [i, i + 1, 3, true]),
  },
  { // something is always down
    place(i) { const { c, r } = at(i); return { x: .045 + c * .14 + (r % 2 ? .07 : 0), y: .17 + r * .22, w: .062, h: .062, white: mesh.path.includes(i) ? 1 : 0, hollow: i === mesh.dead ? 1 : 0 }; },
    links: Array.from({ length: N }, (_, i) => near(i).filter(n => n > i).map(n => [i, n, 1.6])).flat(),
    tick(t) { if (t < mesh.next) return; mesh.next = t + 2.4; const mid = mesh.path.slice(1, -1); mesh.dead = mid.length ? mid[Math.floor(random() * mid.length)] : 9; findPath(); },
    extra(line, p) { for (let k = 1; k < mesh.path.length; k++) { const a = p[mesh.path[k - 1]], b = p[mesh.path[k]]; line(a.x, a.y, b.x, b.y, 6, '#fff'); } const d = p[mesh.dead], s = .018; line(d.x - s, d.y - s, d.x + s, d.y + s, 3); line(d.x + s, d.y - s, d.x - s, d.y + s, 3); },
  },
  { // one bar is most of the cost
    place(i, t) { const { c, k } = barOf[i], fixed = c === 3 && t % 8 > 3.2, low = fixed ? Math.min(k, 2) : k; return { x: .08 + c * .14, y: .91 - low * .066, w: .108, h: .054, white: c === 3 ? 1 : 0 }; }, links: [],
    extra(line) { line(.01, .955, .99, .955, 4); },
  },
  { // one box
    place(i) { const { c, r } = at(i); return { x: .2 + c * .1, y: .35 + r * .1, w: .103, h: .103 }; }, links: [],
    extra(line, p, t, dot) { line(0, .5, .16, .5, 4); line(.84, .5, 1, .5, 4); const u = (t * .32) % 1; if (u < .16) dot(u, .5); if (u > .84) dot(u, .5); },
  },
];

export function start() {
  const section = $('#principles'), canvas = $('#shape'), ctx = canvas.getContext('2d'), rules = $$('#rules li'), weight = shapes.map(() => 0);
  let active = -1, since = 0, size = 0, blocksNow = scatter.map(p => ({ ...p, w: .07, h: .07, white: 0, hollow: 0, round: 0 }));
  findPath();

  function select(i) {
    if (i === active) return;
    active = i; since = 0; mesh.next = 1.6;
    rules.forEach((li, k) => { li.classList.toggle('on', k === i); const b = li.firstElementChild; if (k === i) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
    if (still()) snap(); else wake();
  }
  /** No motion: show the finished arrangement at once. */
  function snap() { blocksNow = blocksNow.map((_, i) => ({ round: 0, white: 0, hollow: 0, ...shapes[active].place(i, 1.4) })); weight.forEach((_, k) => { weight[k] = k === active ? 1 : 0; }); draw(); }

  function draw() {
    const S = size, line = (x0, y0, x1, y1, w = 2, color = INK) => { ctx.beginPath(); ctx.moveTo(x0 * S, y0 * S); ctx.lineTo(x1 * S, y1 * S); ctx.strokeStyle = color; ctx.lineWidth = w * S / 560; ctx.stroke(); };
    const dot = (x, y) => { ctx.beginPath(); ctx.arc(x * S, y * S, S * .016, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); };
    ctx.clearRect(0, 0, S, S); ctx.lineCap = 'round';
    shapes.forEach((shape, k) => {
      if (weight[k] < .02) return;
      ctx.globalAlpha = weight[k];
      for (const [a, b, w, arrow] of shape.links) {
        const p = blocksNow[a], q = blocksNow[b];
        line(p.x, p.y, q.x, q.y, w);
        if (arrow) { const x = (p.x + q.x) / 2 + .008, y = (p.y + q.y) / 2; line(x - .012, y - .012, x, y, w); line(x - .012, y + .012, x, y, w); }
      }
      shape.extra?.(line, blocksNow, since, dot);
      ctx.globalAlpha = 1;
    });
    for (const b of blocksNow) {
      const w = b.w * S, h = b.h * S, x = b.x * S - w / 2, y = b.y * S - h / 2, line = S * .008;
      ctx.beginPath(); ctx.roundRect(x, y, w, h, Math.max(S * .006, b.round * w / 2));
      if (b.hollow > .5) { ctx.fillStyle = '#ff4810'; ctx.fill(); ctx.beginPath(); ctx.roundRect(x + line / 2, y + line / 2, w - line, h - line, S * .006); ctx.strokeStyle = INK; ctx.lineWidth = line; ctx.stroke(); continue; }
      ctx.fillStyle = INK; ctx.fill();
      if (b.white > .02) { ctx.globalAlpha = b.white; ctx.fillStyle = '#fff'; ctx.fill(); ctx.globalAlpha = 1; }
    }
    // The broken block's cross belongs on top of it.
    if (weight[4] > .5) { const d = blocksNow[mesh.dead], s = .017; line(d.x - s, d.y - s, d.x + s, d.y + s, 5); line(d.x + s, d.y - s, d.x - s, d.y + s, 5); }
  }
  animate(canvas, dt => {
    since += dt;
    shapes[active].tick?.(since);
    blocksNow.forEach((b, i) => { const goal = { round: 0, white: 0, hollow: 0, ...shapes[active].place(i, since) }, rate = 5 + (i * 7 % 11) * .55; for (const key in goal) b[key] = key === 'hollow' ? goal[key] : damp(b[key], goal[key], rate, dt); });
    weight.forEach((w, k) => { weight[k] = damp(w, k === active ? 1 : 0, k === active ? 3.4 : 12, dt); });
    draw();
  });
  new ResizeObserver(() => { const k = Math.min(2, devicePixelRatio || 1); size = canvas.clientWidth; canvas.width = canvas.height = Math.round(size * k); ctx.setTransform(k, 0, 0, k, 0, 0); if (still()) snap(); else draw(); }).observe(canvas);

  // ---- Scrolling turns the pages. Without motion the list is static and the buttons do it. ----
  let pinned = false;
  const room = () => section.offsetHeight - innerHeight;
  function follow() { if (!pinned) return; const p = clamp(-section.getBoundingClientRect().top / room()); select(Math.min(6, Math.floor(p * 7))); }
  function layout() { pinned = !reduced() && innerHeight >= 560; section.classList.toggle('pinned', pinned); if (pinned) follow(); else if (active < 0) select(0); }
  rules.forEach((li, i) => li.firstElementChild.addEventListener('click', () => {
    if (pinned) scrollTo({ top: section.getBoundingClientRect().top + scrollY + room() * (i + .5) / 7, behavior: still() ? 'instant' : 'smooth' }); else select(i);
  }));
  addEventListener('scroll', follow, { passive: true });
  addEventListener('resize', layout);
  onMotion(() => { layout(); if (still()) snap(); });
  select(0); layout();
}
