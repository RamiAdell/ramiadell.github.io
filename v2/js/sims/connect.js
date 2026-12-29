// Connect and move work: API gateway, service discovery, message queues, async processing.
import { clamp } from '../core/dom.js';
import { C, along, block, capsule, cross, dot, text, wire } from './kit.js';

const gateway = {
  title: 'API gateways', warm: 6,
  text: 'One front door for every service. It ends the encrypted connection, checks who is calling, applies limits and finds the right service, so that no service has to do it alone.',
  make(ui) {
    const g = ui.canvas(), stages = ['TLS', 'Auth', 'Limit', 'Route'], services = ['Orders', 'Users', 'Search'];
    const kinds = {
      ok: { stop: 4, say: to => `200 from ${to}. The service only ever sees requests that passed all four checks.` },
      anon: { stop: 1, code: '401', say: () => '401 Unauthorized. No valid token, so the request ends here and no service is bothered.' },
      lost: { stop: 3, code: '404', say: () => '404 Not Found. The caller is fine, but no route matches that path.' },
    };
    let flow = [], glow = [0, 0, 0, 0], busy = [0, 0, 0], next = .3, turn = 0, to = 0, words = 'Requests line up at one door.';
    const send = kind => { flow.push({ kind, x: 0, to: kind === 'ok' ? to++ % 3 : 0, passed: 0 }); next = 1.5; };
    ui.key('With a token', () => send('ok')); ui.key('Without a token', () => send('anon')); ui.key('Unknown path', () => send('lost'));
    return dt => {
      const { ctx, w, h } = g;
      if (!g.ready) return;
      if ((next -= dt) <= 0) send(['ok', 'anon', 'ok', 'lost', 'ok'][turn++ % 5]);
      const bw = clamp(w * .18, 62, 88), x0 = w * .13, x1 = w - bw - w * .13, y = h * .46, at = i => x0 + (x1 - x0) * (i + .5) / 4, ys = [28, y, h - 58], out = i => [[x1, y], [(x1 + w - bw) / 2, y], [(x1 + w - bw) / 2, ys[i]], [w - bw, ys[i]]];
      glow = glow.map(v => Math.max(0, v - dt * 1.6)); busy = busy.map(v => Math.max(0, v - dt * 1.4));
      for (const f of flow) {
        const { stop, say } = kinds[f.kind];
        if (f.fall !== undefined) { f.fall += dt / 1.3; continue; }
        if (f.out !== undefined) { f.out += dt / .55; if (f.out >= 1) { busy[f.to] = 1; words = say(services[f.to]); } continue; }
        f.x += dt * w * .3;
        while (f.passed < 4 && f.x >= at(f.passed)) { if (f.passed === stop) { f.x = at(stop); f.fall = 0; words = say(); break; } glow[f.passed++] = 1; }
        if (f.x >= x1) f.out = 0;
      }
      flow = flow.filter(f => !(f.fall >= 1 || f.out >= 1));

      g.clear();
      wire(ctx, [[0, y], [x0, y]]);
      services.forEach((_, i) => wire(ctx, i === 1 ? [[x1, y], [w - bw, y]] : out(i)));
      ctx.beginPath(); ctx.roundRect(x0, y - 52, x1 - x0, 92, 5); ctx.fillStyle = C.ceramic; ctx.fill();
      ctx.fillStyle = C.lip; ctx.beginPath(); ctx.roundRect(x0, y + 34, x1 - x0, 6, [0, 0, 5, 5]); ctx.fill();
      ctx.fillStyle = '#17191e'; ctx.beginPath(); ctx.roundRect(x0 + 6, y - 24, x1 - x0 - 12, 50, 3); ctx.fill();
      ctx.fillStyle = '#2c3039'; ctx.fillRect(x0 + 6, y - .5, x1 - x0 - 12, 1.5);
      stages.forEach((name, i) => {
        text(ctx, name, at(i), y - 38, { color: '#101114', weight: 640, size: w < 400 ? 12 : 13.5 });
        ctx.fillStyle = '#3c414c'; ctx.fillRect(at(i) - 3, y - 20, 6, 42);
        ctx.globalAlpha = glow[i]; ctx.fillStyle = C.acc; ctx.fillRect(at(i) - 3, y - 20, 6, 42); ctx.globalAlpha = 1;
      });
      services.forEach((name, i) => {
        block(ctx, w - bw, ys[i] - 21, bw, 42, name);
        if (busy[i]) { ctx.globalAlpha = busy[i]; ctx.strokeStyle = C.acc; ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(w - bw - 3, ys[i] - 24, bw + 6, 48, 6); ctx.stroke(); ctx.globalAlpha = 1; }
      });
      for (const f of flow) {
        if (f.fall !== undefined) {
          const yy = y + clamp(f.fall * 2) * 62;
          ctx.globalAlpha = clamp((1 - f.fall) * 4); cross(ctx, f.x, yy); text(ctx, kinds[f.kind].code, f.x + 14, yy, { align: 'left', color: C.ink, weight: 640 }); ctx.globalAlpha = 1;
        } else {
          const [px, py] = f.out !== undefined ? along(f.to === 1 ? [[x1, y], [w - bw, y]] : out(f.to), f.out) : [f.x, y];
          dot(ctx, px, py, 5.5);
          if (f.kind !== 'anon' && f.out === undefined) capsule(ctx, px, py + 11, 11, 4.5);
        }
      }
      ui.say(words);
    };
  },
};

const discovery = {
  title: 'Service discovery', warm: 7,
  text: 'Instances come and go, so addresses do not belong in code. Each instance registers itself and keeps renewing a short lease. Callers ask who is alive right now.',
  make(ui) {
    const g = ui.canvas(), LEASE = 3;
    const slots = [0, 1, 2, 3].map(i => ({ name: `.${i + 4}`, up: i < 3, lease: i < 3 ? LEASE : 0, beat: .2 + i * .3, glow: 0 }));
    let beats = [], calls = [], next = .7, turn = 0, auto = 5, words = '';
    const crash = () => { const live = slots.filter(s => s.up); if (live.length > 1) { const s = live[turn % live.length]; s.up = false; words = `10.0.1${s.name} has crashed. It stays on the list until its lease runs out, so for a moment calls can still fail.`; } };
    const add = () => { const s = slots.find(s => !s.up && s.lease <= 0); if (s) { s.up = true; s.beat = .3; words = `10.0.1${s.name} is starting. After its first heartbeat it will be on the list.`; } };
    ui.key('Crash one', () => { auto = 14; crash(); }); ui.key('Start one', () => { auto = 14; add(); });
    return dt => {
      const { ctx, w, h } = g;
      if (!g.ready) return;
      if ((auto -= dt) <= 0) { auto = 7.5; if (slots.filter(s => s.up).length > 2) crash(); else add(); }
      for (const s of slots) {
        s.glow = Math.max(0, s.glow - dt * 2);
        if (s.lease > 0 && (s.lease -= dt) <= 0) words = s.up ? words : `The lease of 10.0.1${s.name} ran out and it is off the list. Nobody had to edit a config file.`;
        if (s.up && (s.beat -= dt) <= 0) { s.beat = 1.1; beats.push({ s, u: 0 }); }
      }
      for (const b of beats) if ((b.u += dt / .5) >= 1) { if (b.s.lease <= 0) words = `10.0.1${b.s.name} registered itself, and calls start arriving.`; b.s.lease = LEASE; }
      beats = beats.filter(b => b.u < 1);
      if ((next -= dt) <= 0) { next = .62; const listed = slots.filter(s => s.lease > 0); if (listed.length) calls.push({ s: listed[turn++ % listed.length], u: 0 }); }
      for (const c of calls) { const was = c.u; c.u += dt / .95; if (was < 1 && c.u >= 1) { if (c.s.up) { c.s.glow = 1; c.u = 9; } else c.dead = true; } }
      calls = calls.filter(c => c.u < 1.9);

      g.clear();
      const x0 = clamp(w * .2, 70, 104), gap = 8, cw = (w - x0 - gap * 3) / 4, cx = i => x0 + i * (cw + gap) + cw / 2, lane = h * .56, foot = h - 50, path = i => [[x0 - 18, lane], [cx(i), lane], [cx(i), foot]];
      ctx.beginPath(); ctx.roundRect(x0 - 8, 4, w - x0 + 8, 74, 5); ctx.fillStyle = '#17191e'; ctx.fill(); ctx.strokeStyle = '#343843'; ctx.lineWidth = 1; ctx.stroke();
      text(ctx, 'Registry', 0, 41, { align: 'left', color: C.ink, weight: 600, size: 14 });
      wire(ctx, [[x0 - 18, lane], [cx(3), lane]]);
      slots.forEach((s, i) => {
        wire(ctx, [[cx(i), lane], [cx(i), foot]], s.lease > 0 ? C.wire : C.grid);
        ctx.setLineDash([2, 5]); wire(ctx, [[cx(i), foot], [cx(i), 78]], C.wire, 1); ctx.setLineDash([]);
        if (s.lease > 0) {
          block(ctx, cx(i) - cw / 2 + 2, 14, cw - 4, 36, w < 420 ? s.name : `10.0.1${s.name}`, 'store', w < 420 ? 13 : 13.5);
          ctx.fillStyle = '#2f333c'; ctx.fillRect(cx(i) - cw / 2 + 2, 60, cw - 4, 4); ctx.fillStyle = C.acc; ctx.fillRect(cx(i) - cw / 2 + 2, 60, (cw - 4) * clamp(s.lease / LEASE), 4);
        } else block(ctx, cx(i) - cw / 2 + 2, 14, cw - 4, 36, '', 'dashed');
        if (s.up) block(ctx, cx(i) - cw / 2, foot, cw, 46, w < 420 ? 'Pay' : 'Payments'); else block(ctx, cx(i) - cw / 2, foot, cw, 46, '', s.lease > 0 ? 'off' : 'dashed');
        if (s.glow) { ctx.globalAlpha = s.glow; ctx.strokeStyle = C.ceramic; ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(cx(i) - cw / 2 - 2, foot - 2, cw + 4, 50, 5); ctx.stroke(); ctx.globalAlpha = 1; }
      });
      block(ctx, 0, lane - 23, x0 - 18, 46, 'Orders');
      for (const b of beats) capsule(ctx, cx(slots.indexOf(b.s)), foot - (foot - 78) * b.u, 9, 13);
      for (const c of calls) { const [x, y] = along(path(slots.indexOf(c.s)), Math.min(1, c.u)); if (c.dead) cross(ctx, x, y - 10); else if (c.u < 1) dot(ctx, x, y); }
      ui.say(words || `Orders asks for Payments and gets ${slots.filter(s => s.lease > 0).length} addresses. Each bar is a lease, refilled by a heartbeat.`);
    };
  },
};

const queues = {
  title: 'Message queues', warm: 16,
  text: 'A queue lets the sender move on and keeps the work safe until somebody has time. A burst becomes a longer line instead of an outage.',
  make(ui) {
    const g = ui.canvas(), PACE = 1.6, SPAN = 80;
    let rate = 3, crew = [0, 0], depth = 2, debt = 0, incoming = [], history = Array(SPAN).fill(0), sample = 0, burst = 0, auto = 5;
    ui.range('New messages', { min: 0, max: 8, value: 3, step: .5 }, v => { rate = v; auto = 20; });
    ui.pick('Workers', [[1, '1 worker'], [2, '2 workers'], [4, '4 workers']], n => { crew = Array.from({ length: n }, (_, i) => crew[i] ?? 0); auto = 20; }, 1);
    ui.key('Burst', () => { burst += 16; auto = 20; });
    return dt => {
      const { ctx, w, h } = g;
      if (!g.ready) return;
      if ((auto -= dt) <= 0) { auto = 15; burst += 14; }
      debt += dt * rate;
      if (burst > 0) { const n = Math.min(burst, dt * 22); burst -= n; debt += n; }
      while (debt >= 1) { debt--; incoming.push({ u: 0 }); }
      for (const m of incoming) if ((m.u += dt / .45) >= 1) depth++;
      incoming = incoming.filter(m => m.u < 1);
      crew = crew.map(left => { if (left > 0) return Math.max(0, left - dt * PACE); if (depth > 0) { depth--; return 1; } return 0; });
      if ((sample += dt) >= .25) { sample = 0; history.push(depth); history.shift(); }

      g.clear();
      const bw = clamp(w * .17, 58, 84), y = 58, q0 = bw + w * .1, q1 = w - bw - w * .1, step = 11, room = Math.floor((q1 - q0 - 14) / step), shown = Math.min(room, depth);
      wire(ctx, [[bw, y], [q0, y]]);
      ctx.beginPath(); ctx.roundRect(q0, y - 25, q1 - q0, 50, 5); ctx.fillStyle = '#17191e'; ctx.fill(); ctx.strokeStyle = '#3c414c'; ctx.lineWidth = 1.2; ctx.stroke();
      for (let i = 0; i < shown; i++) { ctx.beginPath(); ctx.roundRect(q1 - 9 - i * step - 7, y - 17, 8, 34, 2); ctx.fillStyle = C.acc; ctx.fill(); }
      const tall = 4 * 24 + 3 * 5, top = y - (crew.length * 24 + (crew.length - 1) * 5) / 2;
      crew.forEach((left, i) => {
        const wy = top + i * 29;
        wire(ctx, [[q1, y], [q1 + w * .05, y], [q1 + w * .05, wy + 12], [w - bw, wy + 12]]);
        ctx.beginPath(); ctx.roundRect(w - bw, wy, bw, 24, 3); ctx.fillStyle = '#23272f'; ctx.fill();
        if (left > 0) { ctx.save(); ctx.clip(); ctx.fillStyle = C.acc; ctx.fillRect(w - bw, wy + 20, bw * (1 - left), 4); ctx.restore(); }
        text(ctx, left > 0 ? 'working' : 'idle', w - bw / 2, wy + 11, { size: 12.5, color: left > 0 ? C.ink : C.mute });
      });
      block(ctx, 0, y - 23, bw, 46, 'Sender');
      for (const m of incoming) capsule(ctx, bw + (q0 - bw) * m.u, y, 9, 17);

      // Depth over time: one bar per quarter second.
      const base = h - 6, high = base - (y + tall / 2 + 40), peak = Math.max(20, ...history), bar = w / SPAN;
      ctx.fillStyle = '#2f333c'; ctx.fillRect(0, base, w, 1);
      history.forEach((d, i) => { if (d) { const bh = Math.max(2, d / peak * high); ctx.beginPath(); ctx.roundRect(i * bar, base - bh, Math.max(1.5, bar - 2), bh, [Math.min(2, bar / 3), Math.min(2, bar / 3), 0, 0]); ctx.fillStyle = C.ceramic; ctx.fill(); } });
      text(ctx, 'Messages waiting, last 20 seconds', 0, base - high - 14, { align: 'left', size: 12.5, color: C.mute });
      text(ctx, `${depth} now`, w, base - high - 14, { align: 'right', size: 13, color: C.ink, weight: 620 });
      const can = crew.length * PACE;
      ui.say(rate > can ? `${rate} arrive every second and ${can.toFixed(1)} get done. The line only grows, so add workers.` : depth > 6 ? 'The line is long, but nothing is lost, and it is getting shorter.' : `${rate} arrive every second, ${can.toFixed(1)} could be done. The workers keep up.`);
    };
  },
};

const later = {
  title: 'Async processing', warm: 3.4,
  text: 'The customer needs to know that the order is saved, not that the invoice is rendered. Whatever can happen after the answer goes to background workers.',
  make(ui) {
    const g = ui.canvas();
    let slow = false, t = 0;
    ui.key('Slow email server', b => { slow = !slow; b.setAttribute('aria-pressed', slow); t = 0; }).setAttribute('aria-pressed', 'false');
    ui.key('Run again', () => { t = 0; });
    return dt => {
      const { ctx, w, h } = g;
      if (!g.ready) return;
      const jobs = [['Save', .2], ['Email', slow ? 2.3 : .8], ['Invoice', 1.1], ['Report', .7]], total = jobs.reduce((sum, [, d]) => sum + d, 0), END = 4.6;
      t += dt; if (t > END + 2.2) t = 0;
      const k = w / END, X = v => v * k, bar = (from, d, y, bh, label, color, ink) => {
        const x = X(from), bw = X(d) - 2;
        ctx.beginPath(); ctx.roundRect(x, y, bw, bh, 3); ctx.fillStyle = '#1b1e24'; ctx.fill();
        const done = clamp((t - from) / d);
        if (done) { ctx.save(); ctx.clip(); ctx.fillStyle = color; ctx.fillRect(x, y, bw * done, bh); ctx.restore(); }
        if (label && bw > label.length * 7 + 6) text(ctx, label, x + bw / 2, y + bh / 2, { size: 12.5, weight: 600, color: done > .5 ? ink : C.mute });
      };
      const answer = (at, y, bh, label) => {
        const x = X(at), on = t >= at;
        ctx.fillStyle = on ? '#fff' : C.wire; ctx.fillRect(x - 1, y - 7, 2, bh + 14); if (on) dot(ctx, x, y - 9, 5);
        const left = x + 12 + label.length * 7 > w;
        if (on) text(ctx, label, left ? x - 12 : x + 12, y - 10, { align: left ? 'right' : 'left', color: C.ink, weight: 620 });
      };
      g.clear();
      for (let s = 0; s <= 4; s++) { ctx.fillStyle = C.grid; ctx.fillRect(X(s), 12, 1, h - 36); text(ctx, s ? `${s} s` : '0', X(s) + (s ? 0 : 1), h - 12, { size: 12, color: C.mute, align: s ? 'center' : 'left' }); }
      const a = 42, b = 118;
      let from = 0;
      for (const [name, d] of jobs) { bar(from, d, a, 28, name, C.ceramic, '#101114'); from += d; }
      answer(total, a, 28, `Answer after ${total.toFixed(1)} s`);
      bar(0, .2, b, 24, '', C.ceramic, '#101114');
      jobs.slice(1).forEach(([name, d], i) => bar(.26, d, b + 28 + i * 22, 18, name, C.acc, C.on));
      answer(.24, b, 24, 'Answer after 0.2 s, the rest follows');
      ui.say(slow ? `The email server is slow today. On top the customer waits ${total.toFixed(1)} s for it, below nobody notices.` : 'On top the request does everything itself. Below it saves the order and answers. Durations are examples.');
    };
  },
};

export default [gateway, discovery, queues, later];
