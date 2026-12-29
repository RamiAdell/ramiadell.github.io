// First screen, the "Follow a request" explorer, and the gateway close-up beside the contact form.
// One canvas serves all three. Without WebGL 2 the C++ still takes its place and everything else keeps working.
import { $, h, icon, clamp, mix, ease, damp, rove } from '../core/dom.js';
import { animate, still, reduced, onMotion, wake } from '../core/ticker.js';
import { openScene, order } from '../core/scene.js';
import { components, scenarios, ambient } from '../data/system.js';
import anchors from '../../saql/generated/anchors.js';

const section = $('#system'), stage = $('#stage'), canvas = $('#scene'), poster = $('#poster'), hero = $('.hero', section);
const explorer = $('#explore'), slot = $('#slot'), tagbox = $('#tags'), panel = $('#inspector'), status = $('#status'), bar = $('#bar');

// ---- Cameras. All use distance 21; lens is relative to the height of the 5:3 frame they are drawn in. ----
const DIST = 21, RATIO = 5 / 3;
const HERO = { yaw: .62, pitch: .56, lens: 5.2, target: [.6, .25, 0] };         // "hero" in saql/views.json
const TABLE = { yaw: .46, pitch: .8, lens: 5.2, target: [.6, .25, 0] };         // higher, so every trace can be followed
const GATE = { yaw: 1.12, pitch: .2, lens: 13, target: [-2.5, .62, .75] };      // "gateway" in saql/views.json
// Close-ups: yaw, pitch, lens, and how far below the label point to aim. Chosen so that nothing stands in front.
const CLOSE = {
  gateway: [.95, .36, 15, .6], app: [.62, .42, 14, .66], pods: [-.22, .84, 12.5, .1], db: [.34, .4, 12.5, .3], cache: [.5, .5, 19, .12],
  broker: [-.42, .66, 14, .24], workers: [.42, .6, 12.5, .32], monitor: [.36, .3, 13, .8], external: [.5, .42, 11.5, .66],
};
// Outer points of the model, used to fit it into whatever space the layout leaves.
const HULL = [[-4, 0, 2.45], [3.4, 0, 2.45], [-4, 0, -2.35], [3.4, 0, -2.35], [-4, -.28, 2.45], [3.4, -.28, 2.45], [5.68, 0, 1.33], [5.68, -.24, 1.33], [5.68, 0, -.73],
  [5.3, 1.12, .3], [2.3, 1.75, -1.55], [.3, 1.12, -1.6], [1.3, 1.12, -1.6], [-3.4, 1.36, .3]];

/** Where a scene point lands inside a camera's 5:3 frame, as fractions from its top left. */
function place(cam, p) {
  const a = Math.cos(cam.yaw), b = Math.sin(cam.yaw), c = Math.cos(cam.pitch), d = Math.sin(cam.pitch);
  const [x, y, z] = p.map((v, k) => v - cam.target[k]), w = DIST - (d * y + c * (a * z - b * x));
  return [.5 + cam.lens * (a * x + b * z) / w / 2 / RATIO, .5 - cam.lens * (c * y + d * (b * x - a * z)) / w / 2];
}
/** The frame in which the whole model just fits a box. */
function fit(box, cam) {
  const at = HULL.map(p => place(cam, p)), xs = at.map(p => p[0]), ys = at.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const height = Math.min(box.w / (x1 - x0) / RATIO, box.h / (y1 - y0)), w = height * RATIO;
  return { x: box.x + box.w / 2 - (x0 + x1) / 2 * w, y: box.y + box.h / 2 - (y0 + y1) / 2 * height, w, h: height };
}
const blend = (a, b, t) => ({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), w: mix(a.w, b.w, t), h: mix(a.h, b.h, t) });
const turn = (a, b, t) => ({ yaw: mix(a.yaw, b.yaw, t), pitch: mix(a.pitch, b.pitch, t), lens: Math.exp(mix(Math.log(a.lens), Math.log(b.lens), t)), target: a.target.map((v, k) => mix(v, b.target[k], t)) });
const closeup = id => { const [yaw, pitch, lens, drop] = CLOSE[id], [x, y, z] = anchors[id]; return { yaw, pitch, lens, target: [x, y - drop, z] }; };

// ---- State ----
let scene = null, item = null, mode = 'system', awake = 0;
const pose = { p: 0, close: 0, near: closeup('app'), slot: null, spin: [0, 0], drift: [0, 0], home: false, lean: [0, 0], leanGoal: [0, 0], cam: HERO, frame: null };
let selected = null, traffic = 0;
const narrow = matchMedia('(max-width: 899px)');
const nudge = (seconds = 1.2) => { awake = Math.max(awake, seconds); if (item) { item.forced = true; wake(); } };

function compose(dt) {
  const base = stage.getBoundingClientRect();
  if (mode === 'contact') {
    const { width: w, height } = canvas.getBoundingClientRect(), tall = w / height < 4 / 3;
    // Same crop as the CSS "object-fit: cover" still behind it.
    const fh = tall ? height : w * 3 / 4, fw = fh * 4 / 3, at = tall ? .46 : .5;
    pose.cam = { ...GATE, yaw: GATE.yaw + pose.lean[0] * .7, pitch: GATE.pitch + pose.lean[1] * .5 };
    pose.frame = { x: (w - fw) * at, y: (height - fh) * .5, w: fw, h: fh };
    return [w, height];
  }
  const goal = clamp(-section.getBoundingClientRect().top / hero.offsetHeight);
  pose.p = reduced() ? Math.round(goal) : damp(pose.p, goal, 9, dt);
  if (Math.abs(pose.p - goal) < .0005) pose.p = goal;

  // The slot is damped inside the explorer, never against scrolling, so the model stays glued to the layout.
  const out = explorer.getBoundingClientRect(), s = slot.getBoundingClientRect();
  // On small screens the details cover the lower half, so an opened part is shown in the space above them.
  const top = bar.offsetHeight, box = selected && narrow.matches ? { x: base.left - out.left, y: top - out.top, w: base.width, h: innerHeight - panel.offsetHeight - top }
    : { x: s.left - out.left, y: s.top - out.top, w: s.width, h: s.height };
  pose.slot = pose.slot && !still() ? blend(pose.slot, box, 1 - Math.exp(-7 * dt)) : box;
  const local = { ...pose.slot, x: pose.slot.x + out.left - base.left, y: pose.slot.y + out.top - base.top };

  const k = ease(pose.p), heroFrame = { x: poster.offsetLeft, y: poster.offsetTop, w: poster.offsetWidth, h: poster.offsetHeight };
  const flat = !scene, table = flat ? HERO : TABLE;
  pose.close = still() ? +!!selected : damp(pose.close, selected ? 1 : 0, 5, dt);
  const c = ease(clamp(pose.close)) * k;
  let frame = blend(heroFrame, fit(local, table), k), cam = flat ? HERO : turn(HERO, TABLE, k);
  if (flat && selected) {
    const [fx, fy] = place(HERO, anchors[selected]), w = frame.w * 1.9, height = w / RATIO;
    frame = blend(frame, { x: local.x + local.w / 2 - fx * w, y: local.y + local.h / 2 - fy * height - 20, w, h: height }, c);
  } else if (!flat) {
    if (selected) pose.near = still() || pose.close < .02 ? closeup(selected) : turn(pose.near, closeup(selected), 1 - Math.exp(-5 * dt));
    const height = Math.min(local.h, local.w * 1.05), w = height * RATIO;
    frame = blend(frame, { x: local.x + (local.w - w) / 2, y: local.y + (local.h - height) / 2, w, h: height }, c);
    cam = turn(cam, pose.near, c);
    if (pose.home) { pose.spin = pose.spin.map(v => still() ? 0 : damp(v, 0, 5, dt)); if (Math.hypot(...pose.spin) < .002) pose.home = false; }
    if (!drag) pose.spin = pose.spin.map((v, i) => { pose.drift[i] *= Math.exp(-4 * dt); return v + pose.drift[i] * dt; });
    cam.yaw += pose.spin[0] + pose.lean[0] * (1 - c * .6);
    cam.pitch = clamp(cam.pitch + pose.spin[1] + pose.lean[1], .1, 1.42);
  }
  pose.cam = cam; pose.frame = frame;
  return [base.width, base.height];
}

function tick(dt, now) {
  pose.lean = pose.lean.map((v, i) => still() ? 0 : damp(v, pose.leanGoal[i], 4, dt));
  player.tick(dt);
  if (scene) {
    if (mode === 'system' && !still() && pose.p < .45 && scene.ready) {
      traffic -= dt;
      if (traffic < 0) { traffic = .5 + Math.random() * .8; scene.send(ambient[Math.floor(Math.random() * ambient.length)], { light: .9 }); }
    }
    if (still() && !item?.forced) scene.settle(); else scene.tick(dt);
  }
  render(dt);
  if (item?.forced) { awake -= dt; if (awake <= 0 && !player.on) { item.forced = false; if (still()) { scene?.settle(); render(0, true); } } }
}

function render(dt, rest = false) {
  const [w, height] = compose(dt), { cam, frame } = pose;
  if (scene) scene.draw({ ...cam, distance: DIST, lens: cam.lens * frame.h / height, shift: [(frame.x + frame.w / 2) / w * 2 - 1, 1 - (frame.y + frame.h / 2) / height * 2] }, { rest });
  else if (mode === 'system') poster.style.transform = `translate(${frame.x - poster.offsetLeft}px, ${frame.y - poster.offsetTop}px) scale(${frame.w / poster.offsetWidth})`;
  if (mode !== 'system') return;
  hero.style.opacity = clamp(1.15 - pose.p * 1.9);
  const show = pose.p > .72 && !selected && !narrow.matches;
  tagbox.classList.toggle('on', show || narrow.matches);
  if (show || (booted.id && !narrow.matches)) for (const [id, tag] of tags) {
    const [x, y] = place(cam, anchors[id]);
    tag.style.transform = `translate(${(frame.x + x * frame.w).toFixed(1)}px, ${(frame.y + y * frame.h).toFixed(1)}px)`;
  }
}

// ---- Component labels: buttons on the model, or a row under it on small screens ----
const tags = new Map(Object.entries(components).map(([id, c]) => [id, h('button', {
  type: 'button', class: 'tag', tabindex: id === 'gateway' ? 0 : -1, onclick: e => inspect(id, e.detail === 0),
  onpointerenter: () => point(id), onpointerleave: () => point(null), onfocus: () => point(id), onblur: () => point(null),
}, h('span', { text: c.name }))]));
tagbox.append(...tags.values());
rove(tagbox, () => {});
const dock = () => { if (narrow.matches) slot.after(tagbox); else stage.append(tagbox); for (const tag of tags.values()) if (narrow.matches) tag.style.transform = ''; };
narrow.addEventListener('change', () => { dock(); nudge(); });

function point(id) {
  if (scene) scene.hovered = id;
  for (const [key, tag] of tags) tag.classList.toggle('over', key === id);
  canvas.style.cursor = id ? 'pointer' : '';
  nudge(.5);
}

// ---- Inspector ----
function inspect(id, focus = false) {
  const before = selected;
  selected = id;
  if (scene) scene.opened = id;
  section.classList.toggle('inspecting', !!id);
  panel.hidden = !id;
  pose.home = true; pose.drift = [0, 0]; pose.spin[0] %= Math.PI * 2;
  if (id) {
    player.pause();
    const c = components[id], step = by => inspect(order[(order.indexOf(id) + by + order.length) % order.length], true);
    panel.replaceChildren(
      h('div', { class: 'inspector-head' }, h('h3', { text: c.name, tabindex: -1 }),
        h('div', { class: 'controls' },
          h('button', { class: 'key small icon', type: 'button', 'aria-label': 'Previous component', onclick: () => step(-1) }, icon('prev')),
          h('button', { class: 'key small icon', type: 'button', 'aria-label': 'Next component', onclick: () => step(1) }, icon('next')),
          h('button', { class: 'key small icon', type: 'button', 'aria-label': 'Close details', onclick: () => inspect(null, true) }, icon('close')))),
      h('p', { class: 'job', text: c.job }),
      h('ul', { class: 'inside', 'aria-label': 'Inside' }, c.inside.map(text => h('li', { text }))),
      h('p', { class: 'note', text: c.note }),
      h('dl', {}, h('dt', { text: 'When it fails' }), h('dd', { text: c.fails }), h('dt', { text: 'Where I have used it' }), h('dd', { text: c.used })));
    if (focus) $('h3', panel).focus({ preventScroll: true });
  } else if (focus && before) { tagbox.classList.add('on'); tags.get(before).focus({ preventScroll: true }); }   // hidden labels cannot take focus
  nudge(1.6);
}

// ---- Following one request ----
const list = $('#spans'), say = $('#say'), count = $('#count'), call = $('#call'), result = $('#result'), playKey = $('#play');
const player = {
  sc: scenarios[0], i: 0, t: 0, move: 1, rest: 1, on: false, bars: [], clock: 0,
  scale(ms) {
    const axis = this.sc.axis ?? [[0, 0], [this.sc.total, 100]];
    const k = axis.findIndex(([at]) => at >= ms), [a, b] = [axis[Math.max(0, k - 1)], axis[Math.max(k, 1)]];
    return a[1] + (b[1] - a[1]) * clamp((ms - a[0]) / (b[0] - a[0]));
  },
  choose(sc, play) {
    this.sc = sc;
    for (const key of keys) { const on = key.dataset.id === sc.id; key.setAttribute('aria-checked', on); key.tabIndex = on ? 0 : -1; }
    call.textContent = sc.call;
    this.bars = sc.spans.map(([label, from, to, late]) => {
      const a = this.scale(from), b = this.scale(to), bar = h('i', { style: `left:${a}%;width:${b - a}%` });
      return { a, b, bar, row: h('li', { class: late ? 'late' : null }, h('span', { text: label }), h('span', { class: 'lane' }, bar)) };
    });
    list.replaceChildren(...this.bars.map(b => b.row));
    list.style.setProperty('--cut', this.scale(sc.total) / 100);
    list.classList.toggle('split', !!sc.axis);
    this.enter(0, play);
  },
  enter(i, play = false) {
    const { steps } = this.sc, step = steps[i];
    Object.assign(this, { i, t: 0, on: play, from: i ? steps[i - 1].t : 0 });
    if (selected) inspect(null);
    say.textContent = step.say;
    say.setAttribute('aria-live', play ? 'off' : 'polite');
    count.textContent = `Step ${i + 1} of ${steps.length}`;
    if (i === 0) result.textContent = '';
    const moving = play || !still();
    const length = scene?.span(step.go) ?? 2.4 * step.go.length;
    this.move = step.go.length ? clamp(length / 2.5, .7, 2.6) : 1.1;
    this.rest = clamp(step.say.split(' ').length * .27, 2, 4.6);
    if (scene) {
      scene.clear();
      scene.routes = new Set(step.go.map(id => id.replace('-', '')));
      scene.quiet = true;
      scene.ajar = step.open ?? null;
      if (moving && step.go.length) scene.send(step.go, { time: this.move, smooth: true });
      if (step.work) scene.work(step.work, this.move + 1.4);
    }
    if (!moving) this.t = this.move;
    this.mark(step);
    this.button();
    nudge(this.move + 1.6);
  },
  mark(step) { for (const [id, tag] of tags) tag.classList.toggle('on', id === step.at); },
  paint() {
    const now = this.scale(this.clock);
    for (const { a, b, bar } of this.bars) bar.style.transform = `scaleX(${clamp((now - a) / (b - a || 1))})`;
    list.style.setProperty('--now', now / 100);
  },
  tick(dt) {
    if (!this.started) return;
    const step = this.sc.steps[this.i], last = this.i === this.sc.steps.length - 1, was = this.t;
    if (this.t < this.move || this.on) this.t += dt;
    this.clock = mix(this.from ?? 0, step.t, ease(clamp(this.t / this.move)));
    if (this.t >= this.move && (was < this.move || was === this.move)) {
      const answered = this.sc.steps.slice(0, this.i + 1).some(s => s.done) || (last && !this.sc.steps.some(s => s.done));
      if (answered && !result.textContent) result.textContent = `${this.sc.status} in ${this.sc.total} ms`;
      if (scene && step.miss) scene.flash('cache', 0);
    }
    this.paint();
    if (!this.on || this.t < this.move + this.rest) return;
    if (last) { this.on = false; this.button(); } else this.enter(this.i + 1, true);
  },
  pause() { this.on = false; this.button(); },
  toggle() {
    if (this.on) return this.pause();
    const last = this.i === this.sc.steps.length - 1;
    if (last && this.t >= this.move) this.enter(0, true); else if (this.t >= this.move) this.enter(this.i + 1, true); else { this.on = true; this.button(); nudge(); }
  },
  button() {
    const ended = !this.on && this.i === this.sc.steps.length - 1 && this.t >= this.move;
    playKey.replaceChildren(icon(this.on ? 'pause' : ended ? 'again' : 'play'));
    playKey.setAttribute('aria-label', this.on ? 'Pause' : ended ? 'Play again' : 'Play');
    $('#step-back').disabled = this.i === 0;
    $('#step-next').disabled = this.i === this.sc.steps.length - 1;
  },
};
const keys = scenarios.map(sc => h('button', { class: 'key small', type: 'button', role: 'radio', 'data-id': sc.id, onclick: () => { player.started = true; player.choose(sc, true); } }, sc.label));
$('#requests').append(...keys);
rove($('#requests'), key => key.click());
playKey.addEventListener('click', () => player.toggle());
$('#step-back').addEventListener('click', () => player.enter(Math.max(0, player.i - 1)));
$('#step-next').addEventListener('click', () => player.enter(Math.min(player.sc.steps.length - 1, player.i + 1)));

// The first request leaves by itself once the explorer is really on screen.
new IntersectionObserver((entries, watch) => {
  if (!entries[0].isIntersecting) return;
  watch.disconnect();
  if (player.started) return;
  player.started = true;
  if (!selected) player.choose(player.sc, !still());      // never close details someone is reading
}, { threshold: .5 }).observe($('#trace'));

// ---- Turning the model: drag, touch, keys. A short press is a click, anything longer is a drag. ----
let drag = null;
canvas.addEventListener('pointerdown', e => {
  if (mode !== 'system' || e.button) return;
  drag = { x: e.clientX, y: e.clientY, from: [...pose.spin], at: e.timeStamp, moved: false, last: [e.clientX, e.clientY, e.timeStamp] };
  pose.home = false; pose.drift = [0, 0];
  if (e.pointerType === 'mouse') canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', e => {
  const r = canvas.getBoundingClientRect();
  if (e.pointerType === 'mouse') pose.leanGoal = [((e.clientX - r.left) / r.width - .5) * -.16, ((e.clientY - r.top) / r.height - .5) * .09];
  if (mode !== 'system') return;
  if (!drag) { if (e.pointerType === 'mouse' && scene) { const id = scene.pick(e.clientX - r.left, e.clientY - r.top); if (id !== scene.hovered) point(id); } return; }
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 6) return;
  if (!drag.moved) { drag.moved = true; point(null); canvas.classList.add('held'); }
  pose.spin = [drag.from[0] + dx * .006, clamp(drag.from[1] + (e.pointerType === 'mouse' ? dy * .004 : 0), -.7, .7)];
  const dt = Math.max(8, e.timeStamp - drag.last[2]) / 1000;
  pose.drift = [clamp((e.clientX - drag.last[0]) * .006 / dt, -4, 4) * .6, 0];
  drag.last = [e.clientX, e.clientY, e.timeStamp];
  nudge();
});
const release = e => {
  if (!drag) return;
  const { moved, at, last } = drag;
  drag = null;
  canvas.classList.remove('held');
  if (e.timeStamp - last[2] > 80 || still()) pose.drift = [0, 0];
  if (moved || e.type === 'pointercancel' || e.timeStamp - at > 600 || !scene) return;
  const r = canvas.getBoundingClientRect(), id = scene.pick(e.clientX - r.left, e.clientY - r.top);
  if (id && pose.p < .5) explorer.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth' });
  if (id !== selected) inspect(id);
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('pointerleave', () => { pose.leanGoal = [0, 0]; if (!drag) point(null); });
canvas.addEventListener('keydown', e => {
  const act = {
    ArrowLeft: () => { pose.spin[0] += .16; }, ArrowRight: () => { pose.spin[0] -= .16; }, ArrowUp: () => { pose.spin[1] -= .1; }, ArrowDown: () => { pose.spin[1] += .1; },
    ' ': () => player.toggle(), r: () => { pose.home = true; }, Home: () => { pose.home = true; },
  }[e.key];
  if (!act) return;
  e.preventDefault();
  if (e.key.startsWith('Arrow')) { pose.home = false; pose.spin[1] = clamp(pose.spin[1], -.7, .7); }
  act();
  nudge();
});
new IntersectionObserver(([e]) => { if (!e.isIntersecting && selected && narrow.matches) inspect(null); }, { rootMargin: '-80px 0px -60% 0px' }).observe(explorer);
section.addEventListener('keydown', e => { if (e.key === 'Escape' && selected) inspect(null, true); });

// ---- Contact: the same canvas moves behind the form ----
export const contact = {
  enter(box) { if (!scene || mode === 'contact') return; mode = 'contact'; if (selected) inspect(null); player.pause(); scene.clear(); scene.routes = new Set(); scene.quiet = false; box.append(canvas); canvas.tabIndex = -1; nudge(); },
  leave() { if (!scene || mode === 'system') return; mode = 'system'; poster.after(canvas); canvas.tabIndex = 0; nudge(); },
  /** A key press in the form: the gateway notices. */
  tap() { scene?.flash('gateway', .35); nudge(.8); },
  send() { scene?.send(['in', 'gateway-app'], { time: 2.4, smooth: true, light: 1.4 }); nudge(4); },
};

// ---- Start ----
const booted = { id: null };
export async function start() {
  dock();
  player.choose(scenarios[0], false);
  player.bars.forEach(b => { b.bar.style.transform = 'scaleX(0)'; });
  if (!still()) { status.textContent = 'Starting'; status.classList.add('wait'); }
  const ready = () => { status.textContent = 'Operational'; status.classList.remove('wait'); booted.id = null; for (const tag of tags.values()) tag.classList.remove('boot'); if (scene) { scene.ready = true; scene.quiet = false; scene.routes = new Set(); } };
  scene = await openScene(canvas);
  item = animate(scene ? canvas : stage, tick);
  addEventListener('scroll', () => { if (mode === 'system' && section.getBoundingClientRect().bottom > 0) nudge(.8); }, { passive: true });
  addEventListener('resize', () => nudge(.6));
  onMotion(off => { if (off) player.pause(); nudge(.4); });
  if (!scene) {
    section.classList.add('flat');
    canvas.remove();
    poster.classList.add('lit');
    ready();
    nudge();
    return;
  }
  scene.quiet = false; scene.routes = new Set();
  scene.onlost = lost => { poster.classList.toggle('gone', !lost); poster.classList.toggle('lit', lost); nudge(); };
  render(0);
  canvas.classList.add('live');
  poster.classList.add('gone');
  scene.boot(still(), id => {
    status.textContent = `Starting ${components[id].name}`;
    if (booted.id) tags.get(booted.id).classList.remove('boot');
    booted.id = id;
    if (!narrow.matches) tags.get(id).classList.add('boot');
  }, ready);
  nudge(3);
}
