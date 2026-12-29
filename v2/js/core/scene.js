// Drives the built SAQL scene: power, highlights, opened parts, and packets on the traces.
// It knows nothing about the page. sections/system.js decides what happens and where the camera is.
import { clamp, damp, ease, h, mix } from './dom.js';

const asset = path => new URL('../../saql/' + path, import.meta.url).href;
const script = src => new Promise((ok, fail) => document.head.append(h('script', { src, onload: ok, onerror: fail })));

// Power-up follows the request: entrance first, observers last.
export const order = ['gateway', 'app', 'cache', 'db', 'pods', 'broker', 'workers', 'external', 'monitor'];
const STANDBY = .133;                            // brightness(.4) of the CSS poster, in linear light

/** Resolves to a scene, or to null when this browser should show the still instead. */
export async function openScene(canvas) {
  try {
    const probe = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
    if (!probe || navigator.connection?.saveData) return null;
    probe.getExtension('WEBGL_lose_context')?.loseContext();
    await Promise.all([script(asset('generated/scene.js')), script(asset('engine/viewer.js'))]);
    return createScene(canvas);
  } catch (error) {
    console.warn('The live 3D model is unavailable, so its still is shown.', error);
    return null;
  }
}

function createScene(canvas) {
  let view = window.saql(canvas);
  const each = value => Object.fromEntries(order.map(id => [id, value]));
  const power = each(0), hit = each(0), over = each(0), open = each(0), traces = Object.keys(view.paths);
  const glow = Object.fromEntries(traces.map(id => [id, 1]));
  const lanes = [0, .4, .7], rotors = [{ angle: 0, speed: 0, busy: 0 }, { angle: .1, speed: 0, busy: 0 }, { angle: .2, speed: 0, busy: 0 }];
  const scene = { hovered: null, opened: null, ajar: null, routes: new Set(), quiet: false, view: () => view };
  let runs = [], time = 0, focus = 0, focused = null, booting = null, scale = 1;

  // ---- Packets ----
  const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const ends = name => name === 'in' ? [null, 'gateway'] : name.split('-').map(k => k.startsWith('worker') ? 'workers' : k);
  // Joins routes into one line. Between two routes the packet crosses the component they share.
  function track(go) {
    const points = [], at = [], legs = [];
    let total = 0;
    for (const id of go) {
      const back = id[0] === '-', name = back ? id.slice(1) : id, line = back ? [...view.paths[name]].reverse() : view.paths[name];
      const leg = { name, dir: back ? -1 : 1, reaches: ends(name)[back ? 0 : 1] };
      line.forEach((p, i) => {
        if (points.length) total += gap(points[points.length - 1], p);
        if (!i) leg.from = total;
        points.push(p); at.push(total);
      });
      leg.to = total;
      legs.push(leg);
    }
    return { points, at, legs, total };
  }
  /** Sends a packet along route ids ("-id" runs backwards). Returns its travel time in seconds. */
  scene.send = (go, { time: seconds, smooth = false, light = 1 } = {}) => {
    if (!go.length) return 0;
    const t = track(go), run = { t, u: 0, seconds: seconds ?? t.total / 2.1, smooth, light, leg: 0, tail: 0 };
    runs.push(run);
    return run.seconds;
  };
  scene.span = go => go.length ? track(go).total : 0;
  scene.clear = () => { runs = []; };
  scene.flash = (id, amount = 1) => { if (id in hit) hit[id] = Math.max(hit[id], amount); };
  scene.work = (n, seconds) => { rotors[n - 1].busy = seconds; };

  function arrive(leg) {
    if (!leg.reaches) return;
    scene.flash(leg.reaches);
    const worker = /^broker-worker(\d)$/.exec(leg.name);
    if (worker && leg.dir > 0) scene.work(+worker[1], 1.6);
  }

  /** Powers components on one after another. calls onstep(id) for each, then ondone(). */
  scene.boot = (instant, onstep, ondone) => {
    if (instant) { for (const id of order) power[id] = 1; ondone?.(); return; }
    booting = { t: 0, next: 0, onstep, ondone };
  };

  scene.tick = dt => {
    time += dt;
    if (booting) {
      booting.t += dt;
      while (booting.next < order.length && booting.t > booting.next * .19) {
        const id = order[booting.next++];
        hit[id] = .8;
        booting.onstep?.(id);
      }
      for (let i = 0; i < booting.next; i++) power[order[i]] = Math.min(1, power[order[i]] + dt / .45);
      if (booting.t > order.length * .19 + .5) { const { ondone } = booting; booting = null; ondone?.(); }
    }
    for (const run of runs) {
      if (run.u < 1) run.u = Math.min(1, run.u + dt / run.seconds); else run.tail += dt * 2.4;
      run.d = run.t.total * (run.smooth ? ease(run.u) : run.u) + run.tail;
      while (run.leg < run.t.legs.length && run.d >= run.t.legs[run.leg].to - 1e-6) arrive(run.t.legs[run.leg++]);
    }
    runs = runs.filter(run => run.tail < 1.6);
    for (const id of order) {
      hit[id] *= Math.exp(-2.4 * dt);
      over[id] = damp(over[id], scene.hovered === id ? 1 : 0, 10, dt);
      const goal = scene.opened === id || scene.ajar === id ? 1 : 0;
      open[id] = clamp(open[id] + Math.sign(goal - open[id]) * Math.min(Math.abs(goal - open[id]), dt / .85));
    }
    for (const id of traces) glow[id] = damp(glow[id], scene.routes.has(id) ? 2.3 : scene.quiet ? .5 : 1, 6, dt);
    if (scene.opened) focused = scene.opened;
    focus = damp(focus, scene.opened ? 1 : 0, 6, dt);
    lanes.forEach((_, i) => { lanes[i] = (lanes[i] + dt * (.16 + i * .05 + hit.broker * 1.1)) % 1; });
    for (const r of rotors) {
      r.busy = Math.max(0, r.busy - dt);
      r.speed = damp(r.speed, r.busy ? 1.15 : 0, r.busy ? 5 : 1.6, dt);
      r.angle = (r.angle + r.speed * dt) % 1;
    }
  };

  /** Skips every transition to its end. Used when motion is off. */
  scene.settle = () => {
    for (const id of order) { hit[id] = 0; over[id] = scene.hovered === id ? 1 : 0; open[id] = scene.opened === id || scene.ajar === id ? 1 : 0; }
    for (const id of traces) glow[id] = scene.routes.has(id) ? 2.3 : scene.quiet ? .5 : 1;
    if (scene.opened) focused = scene.opened;
    focus = scene.opened ? 1 : 0;
    runs = [];
  };

  function packets() {
    const list = [], pulses = {};
    for (const run of runs) {
      const { points, at, legs, total } = run.t, d = run.d ?? 0;
      for (const leg of legs) {
        const size = leg.to - leg.from, v = (d - leg.from) / size;
        if (v < 0 || (v - 1) * size > 1.6) continue;
        (pulses['trace_' + leg.name] ??= []).push([leg.dir > 0 ? v : 1 - v, leg.dir, 2.1 * run.light]);
      }
      if (run.u >= 1) continue;
      let i = 1;
      while (i < at.length - 1 && at[i] < d) i++;
      const a = points[i - 1], b = points[i], f = clamp((d - at[i - 1]) / (at[i] - at[i - 1] || 1));
      list.push({ at: a.map((x, k) => mix(x, b[k], f) + (k === 1 ? .062 : 0)), dir: b.map((x, k) => x - a[k]), light: run.light, size: clamp(Math.min(d, total - d) * 7, .01, 1) });
    }
    return { list, pulses };
  }

  // ---- Drawing. Resolution drops when frames are slow and comes back when nothing moves. ----
  let last = 0, sum = 0, count = 0;
  scene.draw = (camera, { rest = false } = {}) => {
    if (!view) return;
    const now = performance.now(), ms = now - last;
    last = now;
    if (ms < 200 && !rest) { sum += ms; if (++count === 30) { const mean = sum / 30; if (mean > 23) scale = Math.max(.55, scale * (mean > 40 ? .7 : .85)); sum = count = 0; } }
    const dim = {}, gain = {}, lift = {}, parts = {}, mean = order.reduce((s, id) => s + power[id], 0) / order.length;
    for (const id of order) {
      const aside = id === focused ? 1 : mix(1, .26, focus);
      dim[id] = mix(STANDBY, 1, power[id]) * aside;
      gain[id] = 1 + 1.7 * hit[id] + .5 * over[id];
      lift[id] = .3 * hit[id] + .22 * over[id];
      parts[id] = ease(open[id]);
    }
    dim.plate = mix(STANDBY, 1, mean) * mix(1, .4, focus);
    for (const id of traces) {
      const [a, b] = ends(id);
      dim['trace_' + id] = mix(STANDBY, 1, Math.min(a ? power[a] : 1, power[b])) * mix(1, .3, focus);
      gain['trace_' + id] = glow[id];
    }
    lanes.forEach((t, i) => { parts['broker_lane' + (i + 1)] = t; });
    rotors.forEach((r, i) => { parts['workers_rotor' + (i + 1)] = r.angle; });
    [.05, .08, .11].forEach((speed, i) => { parts['monitor_ring' + (i + 1)] = (time * speed) % 1; });
    const { list, pulses } = packets();
    view.draw({ ...camera, parts, dim, gain, lift, pulses, packets: list, ratio: clamp(devicePixelRatio, 1.5, 2) * (rest ? 1 : scale) });
  };
  scene.pick = (x, y) => view?.pick(x, y) ?? null;

  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); view = null; scene.onlost?.(true); });
  canvas.addEventListener('webglcontextrestored', () => { view = window.saql(canvas); scene.onlost?.(false); });
  return scene;
}
