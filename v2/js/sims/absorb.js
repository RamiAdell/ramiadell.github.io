// Absorb load: load balancing, horizontal scaling, caching, rate limiting.
import { clamp, damp } from '../core/dom.js';
import { C, along, block, capsule, cross, dot, limit, text, wire } from './kit.js';

const balancing = {
  title: 'Load balancing', warm: 14,
  text: 'Round robin takes turns, which is fair until one server is slower than the rest. Least connections looks at who is actually free.',
  make(ui) {
    const g = ui.canvas(), servers = [1, 1, .36].map(speed => ({ speed, queue: 0, job: 0, up: true, known: true, timer: 0 }));
    let mode = 'turns', turn = 0, next = .2, flying = [], broken = [];
    ui.pick('Strategy', [['turns', 'Round robin'], ['least', 'Least connections']], id => { mode = id; });
    ui.key('Stop server 1', b => { const s = servers[0]; s.up = !s.up; s.timer = 0; b.textContent = s.up ? 'Stop server 1' : 'Start server 1'; if (!s.up) { broken.push(...Array.from({ length: s.queue }, (_, i) => ({ i, t: 0 }))); s.queue = 0; s.job = 0; } });
    const load = s => s.queue + flying.filter(f => f.to === s).length;
    return dt => {
      const { ctx, w, h } = g;
      if (!g.ready) return;
      for (const s of servers) if (s.up !== s.known && (s.timer += dt) > 1.8) { s.known = s.up; s.timer = 0; }
      next -= dt;
      if (next <= 0) {
        next += .3;
        const live = servers.filter(s => s.known);
        if (live.length) flying.push({ to: mode === 'turns' ? live[turn++ % live.length] : live.reduce((a, b) => load(b) < load(a) ? b : a), u: 0 });
      }
      for (const f of flying) { f.u += dt / .55; if (f.u >= 1) { if (f.to.up) f.to.queue = Math.min(30, f.to.queue + 1); else broken.push({ i: 0, t: 0, miss: true }); } }
      flying = flying.filter(f => f.u < 1);
      for (const s of servers) if (s.up && s.queue) { s.job += dt * s.speed / .52; if (s.job >= 1) { s.job = 0; s.queue--; } }
      broken = broken.filter(b => (b.t += dt) < .8);

      g.clear();
      const bw = clamp(w * .2, 76, 96), lx = w * .16, sx = w - bw, cy = h / 2, ys = [34, cy, h - 34], line = i => [[lx + bw / 2, cy], [lx + bw / 2 + 24, cy], [lx + bw / 2 + 24, ys[i]], [sx - 8, ys[i]]];
      wire(ctx, [[0, cy], [lx, cy]]);
      servers.forEach((s, i) => wire(ctx, line(i), s.known ? C.wire : C.grid));
      dot(ctx, (lx - bw / 2) * (1 - next / .3), cy);
      flying.forEach(f => dot(ctx, ...along(line(servers.indexOf(f.to)), f.u)));
      servers.forEach((s, i) => {
        const room = Math.floor((sx - lx - bw / 2 - 52) / 12), shown = Math.min(s.queue, room);
        for (let k = 0; k < shown; k++) dot(ctx, sx - 14 - k * 12, ys[i], 5, i === 2 && s.queue > 6 ? C.acc : '#fff');
        if (s.queue > shown) text(ctx, `+${s.queue - shown}`, sx - 16 - shown * 12, ys[i] - 15, { color: C.ink });
        block(ctx, sx, ys[i] - 23, bw, 46, `Server ${i + 1}`, s.up ? 'code' : 'off');
        if (i === 2) text(ctx, 'slower', sx + bw / 2, ys[i] - 33, { size: 12, color: C.mute });
        if (s.queue) { ctx.fillStyle = C.acc; ctx.fillRect(sx + 8, ys[i] + 15, (bw - 16) * s.job, 3); }
      });
      broken.forEach(b => cross(ctx, sx - 16 - b.i * 12, ys[0] + b.t * 16));
      block(ctx, lx - bw / 2, cy - 27, bw, 54, 'Balancer', 'store');
      const [first] = servers, most = Math.max(...servers.map(s => s.queue));
      ui.say(!first.up && first.known ? 'Server 1 is down, and until a health check notices, its share of requests fails.' : !first.up ? 'Server 1 is out of the rotation. Nobody sends it anything.'
        : mode === 'turns' ? `Longest queue: ${most}. The slow server gets as much work as the fast ones.` : `Longest queue: ${most}. The slow server gets less work.`);
    };
  },
};

const scaling = {
  title: 'Horizontal scaling', warm: 8,
  text: 'Add identical servers instead of a bigger one. Kubernetes compares average load with a target and works out how many pods that takes. It only works when no pod keeps state of its own.',
  make(ui) {
    const g = ui.canvas();
    let traffic = 430, pods = [{ age: 9 }, { age: 9 }], check = 1, calm = 0, shown = 0, sum = '';
    ui.range('Traffic', { min: 60, max: 660, value: 430, step: 10 }, v => { traffic = v; check = Math.min(check, .5); });
    return dt => {
      const { ctx, w, h } = g;
      if (!g.ready) return;
      pods.forEach(p => { p.age += dt; });
      const ready = pods.filter(p => p.age > 1.4).length, use = traffic / (ready * 100), want = clamp(Math.ceil(ready * use / .7), 2, 10);
      check -= dt;
      if (check <= 0) {
        check = 1.5;
        if (want > pods.length) { pods.push(...Array.from({ length: want - pods.length }, () => ({ age: 0 }))); calm = 0; } else if (want < pods.length && ready === pods.length) { if (++calm >= 2) { pods.length = want; calm = 0; } } else calm = 0;
      }
      sum = `${ready} pods at ${Math.round(use * 100)}%. ${ready} × ${Math.round(use * 100)} ÷ 70, rounded up, is ${Math.ceil(ready * use / .7)}.`;
      shown = dt ? damp(shown, use, 7, dt) : use;
      g.clear();
      const x0 = 0, gap = 8, bw = (w - gap * 9) / 10, top = 30, base = h - 30, full = base - top;
      for (let i = 0; i < 10; i++) {
        const x = x0 + i * (bw + gap), p = pods[i];
        if (!p || p.age <= 1.4) { block(ctx, x, top, bw, full, '', 'dashed'); if (p) { ctx.fillStyle = '#2a2e37'; ctx.fillRect(x + 2, base - full * clamp(p.age / 1.4) + 1, bw - 4, full * clamp(p.age / 1.4) - 3); } continue; }
        ctx.beginPath(); ctx.roundRect(x, top, bw, full, 4); ctx.fillStyle = '#1b1e24'; ctx.fill();
        const fill = full * Math.min(1, shown);
        ctx.beginPath(); ctx.roundRect(x, base - fill, bw, fill, [4, 4, 0, 0]); ctx.fillStyle = shown > .95 ? C.acc : C.ceramic; ctx.fill();
      }
      ctx.fillStyle = C.wire; ctx.fillRect(0, base, w, 1);
      limit(ctx, base - full * .7, 0, w, '');
      text(ctx, 'target 70%', w, top - 14, { align: 'right', size: 12.5 });
      text(ctx, `${traffic} requests per second`, 0, top - 14, { align: 'left', size: 12.5, color: C.ink });
      text(ctx, 'CPU use per pod', 0, h - 12, { align: 'left', size: 12.5, color: C.mute });
      ui.say(sum);
    };
  },
};

const caching = {
  title: 'Caching strategies',
  text: 'Where a copy lives is easy. When it is written is the decision: after a read, together with the database, or before it.',
  make(ui) {
    const dg = ui.diagram({
      size: [92, 50], tallSize: [92, 50],
      nodes: { app: ['App', 'node', [0, 50]], cache: ['Cache', 'cache', [50, 3]], db: ['Database', 'store', [100, 92]] },
      edges: [['app', 'cache', { how: 'vh' }], ['app', 'db', { how: 'vh' }], ['cache', 'db', { how: 'hv' }]],
    });
    let mode = 'aside', db = 1, copy = null, dirty = 0, busy = false, queued = null, pause = 1, turn = 0;
    const show = () => { dg.mark('db', `v${db}`); dg.mark('cache', copy ? `v${copy}` : 'empty'); };
    const run = (go, onhop, words) => { busy = true; dg.travel(go, { onhop, speed: 1.15, ondone: () => { busy = false; pause = 2.4; show(); ui.say(words()); } }); };
    const act = {
      read() {
        if (copy) return run('app>cache~app', null, () => copy === db ? 'Hit. The database was not asked.' : `Hit, from the cache. The database still has v${db}.`);
        if (mode === 'aside') return run('app>cache~app>db~app>cache', id => { if (id === 'db') copy = db; }, () => 'Miss. The app read the database, then left a copy for the next reader.');
        run('app>cache>db~cache~app', id => { if (id === 'db') copy = db; show(); }, () => 'Miss. The cache fetched the value itself and kept it.');
      },
      write() {
        const next = Math.max(db, copy ?? 0) + 1;
        if (mode === 'aside') return run('app>db~app>cache', id => { if (id === 'db') db = next; if (id === 'cache') copy = null; show(); }, () => 'Written to the database, then the old copy was deleted. The next read fills it again.');
        if (mode === 'through') return run('app>cache>db~cache~app', id => { if (id === 'db') db = next; copy = next; show(); }, () => 'Cache and database agree before the app gets its answer. Safe, but every write is slower.');
        run('app>cache~app', id => { if (id === 'cache') { copy = next; dirty++; show(); } }, () => `Answered at once. ${dirty} ${dirty === 1 ? 'write' : 'writes'} not in the database yet, and lost if the cache dies now.`);
      },
      flush() { run('cache*db', () => { db = copy; dirty = 0; show(); }, () => 'Now the database has it too, all changes in one go.'); },
    };
    const ask = name => { if (busy) queued = name; else act[name](); };
    ui.pick('Strategy', [['aside', 'Cache-aside'], ['through', 'Write-through'], ['behind', 'Write-behind']], id => { mode = id; copy = null; dirty = 0; show(); queued = 'write'; });
    ui.row();
    ui.key('Read', () => ask('read')); ui.key('Write', () => ask('write'));
    show();
    ui.say('A cache is a copy, so it can be missing or out of date.');
    return dt => {
      if (busy) return;
      if (queued) { const name = queued; queued = null; act[name](); return; }
      if ((pause -= dt) > 0 || !dt) return;
      act[dirty >= 2 ? 'flush' : ['read', 'read', 'write', 'read', 'write'][turn++ % 5]]();
    };
  },
};

const limiting = {
  title: 'Rate limiting', warm: 3,
  text: 'A token bucket. Every request takes a token and tokens come back at a steady pace. Short bursts are fine, constant pressure is not.',
  make(ui) {
    const g = ui.canvas(), SIZE = 10, RATE = 3;
    let tokens = SIZE, next = .6, flow = [], waiting = 0, gap = 0, ok = 0, no = 0, fresh = 0;
    ui.key('Send a burst of 20', () => { waiting += 20; });
    return dt => {
      const { ctx, w, h } = g;
      if (!g.ready) return;
      tokens = Math.min(SIZE, tokens + RATE * dt); fresh = Math.max(0, fresh - dt);
      next -= dt; gap -= dt;
      if (next <= 0) { next = .75; flow.push({ u: 0 }); }
      if (waiting && gap <= 0) { gap = .055; waiting--; flow.push({ u: 0 }); }
      for (const f of flow) {
        f.u += dt / 1.5;
        if (f.pass === undefined && f.u >= .5) { f.pass = tokens >= 1; if (f.pass) { tokens--; ok++; } else { no++; fresh = 1.6; } }
      }
      flow = flow.filter(f => f.u < 1.05);
      g.clear();
      const cx = w / 2, y = h - 52, bw = 74, slots = 116 / SIZE;
      wire(ctx, [[0, y], [w, y]]);
      text(ctx, 'requests', 0, y + 22, { align: 'left', size: 12.5, color: C.mute });
      text(ctx, `${ok} passed`, w, y + 22, { align: 'right', size: 12.5, color: C.soft });
      text(ctx, `${no} rejected, 429`, cx + 62, h - 8, { align: 'left', size: 12.5, color: C.soft });
      // the bucket
      ctx.strokeStyle = C.ceramic; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(cx - bw / 2, 18); ctx.lineTo(cx - bw / 2, y - 25); ctx.lineTo(cx + bw / 2, y - 25); ctx.lineTo(cx + bw / 2, 18); ctx.stroke();
      const n = Math.floor(tokens), part = tokens - n;
      for (let i = 0; i < n; i++) capsule(ctx, cx, y - 33 - i * slots, bw - 14, slots - 3.5, C.acc);
      if (n < SIZE) { ctx.globalAlpha = part * .8; capsule(ctx, cx, y - 33 - n * slots - (1 - part) * 22, bw - 14, slots - 3.5, C.acc); ctx.globalAlpha = 1; }
      text(ctx, `${n} of ${SIZE} tokens`, cx + bw / 2 + 14, 30, { align: 'left', size: 13, color: C.ink });
      text(ctx, `${RATE} new ones per second`, cx + bw / 2 + 14, 49, { align: 'left', size: 12.5, color: C.mute });
      block(ctx, cx - 45, y - 21, 90, 42, 'Limiter', 'store');
      for (const f of flow) {
        if (f.u < .5) { dot(ctx, f.u * 2 * (cx - 45), y); continue; }
        const k = (f.u - .5) * 2;
        if (f.pass) dot(ctx, cx + 45 + k * (w - cx - 45), y); else cross(ctx, cx + k * 34, y + 26 + k * 30, 4.5);
      }
      ui.say(fresh ? `The bucket is empty. Next token in ${((1 - part) / RATE).toFixed(1)} s, and the answer says so: Retry-After.` : n === SIZE ? 'The bucket is full. Ten requests could arrive at once and all of them would pass.' : 'Tokens are coming back while requests keep passing.');
    };
  },
};

export default [balancing, scaling, caching, limiting];
