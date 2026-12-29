// Survive failure: retries, circuit breaker, replication, sagas.
import { clamp, damp } from '../core/dom.js';
import { C, block, cross, dot, limit, text, wire } from './kit.js';

const retries = {
  title: 'Fault tolerance', warm: 5,
  text: 'Most failures are short, so trying again is right. But when everybody tries again at the same moment, the retry becomes the next outage.',
  make(ui) {
    const g = ui.canvas(), CLIENTS = 60, CAP = 12, DOWN = 2.5, END = 16, BIN = .5;
    const wait = { fixed: () => 1, backoff: n => 2 ** (n - 1), jitter: n => Math.random() * 2 ** (n - 1) };
    /** 60 clients call at the same moment. The service is down at first, then takes CAP requests per half second. */
    function simulate(mode) {
      const clients = Array.from({ length: CLIENTS }, () => ({ at: 0, tries: 0 })), bins = [];
      for (let i = 0; i < END / BIN; i++) {
        const now = clients.filter(c => !c.done && c.at < (i + 1) * BIN).sort(() => Math.random() - .5), bin = { ok: 0, no: 0 };
        for (const c of now) { c.tries++; if ((i + 1) * BIN > DOWN && bin.ok < CAP) { bin.ok++; c.done = (i + 1) * BIN; } else { bin.no++; c.at = Math.max(c.at, i * BIN) + wait[mode](c.tries); } }
        bins.push(bin);
      }
      const left = clients.filter(c => !c.done).length;
      return { bins, left, calls: clients.reduce((sum, c) => sum + c.tries, 0), last: Math.max(...clients.map(c => c.done ?? 0)), waves: bins.filter((b, i) => (i + 1) * BIN > DOWN && b.ok + b.no > CAP).length };
    }
    let mode = 'fixed', run = simulate(mode), t = 0;
    const again = () => { run = simulate(mode); t = 0; };
    ui.pick('Retry strategy', [['fixed', 'Every second'], ['backoff', 'Backoff'], ['jitter', 'Backoff and jitter']], id => { mode = id; again(); });
    return dt => {
      const { ctx, w, h } = g;
      if (!g.ready) return;
      t += dt; if (t > 11) again();
      const seen = t / 4.2 * END, base = h - 26, high = base - 58, k = w / END, Y = n => base - n / CLIENTS * high;
      g.clear();
      ctx.save(); ctx.beginPath(); ctx.rect(0, 26, DOWN * k, base - 26); ctx.fillStyle = '#15171c'; ctx.fill(); ctx.clip();
      ctx.strokeStyle = '#1f222a'; ctx.lineWidth = 5; ctx.beginPath(); for (let x = -h; x < w; x += 13) { ctx.moveTo(x, base); ctx.lineTo(x + h, base - h); } ctx.stroke(); ctx.restore();
      ctx.fillStyle = '#3a3f4a'; ctx.fillRect(0, base, w, 1);
      for (const s of [0, 4, 8, 12, 16]) text(ctx, s ? `${s} s` : '0', s === 16 ? w : s * k, h - 10, { size: 12, color: C.mute, align: s === 0 ? 'left' : s === 16 ? 'right' : 'center' });
      run.bins.forEach(({ ok, no }, i) => {
        if (i * BIN > seen || !(ok + no)) return;
        const x = i * BIN * k + 1, bw = BIN * k - 2, grow = clamp((seen - i * BIN) / .8), top = Y((ok + no) * grow), mid = Y(ok * grow);
        if (no) { ctx.beginPath(); ctx.roundRect(x, top, bw, mid - top - (ok ? 2 : 0), [Math.min(4, bw / 2), Math.min(4, bw / 2), 0, 0]); ctx.fillStyle = C.acc; ctx.fill(); }
        if (ok) { ctx.beginPath(); ctx.roundRect(x, mid, bw, base - mid, no ? 0 : [Math.min(4, bw / 2), Math.min(4, bw / 2), 0, 0]); ctx.fillStyle = C.ceramic; ctx.fill(); }
      });
      limit(ctx, Y(CAP), 0, w, `capacity ${CAP}`);
      text(ctx, 'service down', 8, 38, { align: 'left', size: 12.5, color: C.soft });
      dot(ctx, w - 118, 12, 5, C.ceramic); text(ctx, 'served', w - 108, 12, { align: 'left', size: 12.5 });
      dot(ctx, w - 50, 12, 5, C.acc); text(ctx, 'failed', w - 40, 12, { align: 'left', size: 12.5 });
      text(ctx, 'Calls per half second', 0, 12, { align: 'left', size: 12.5, color: C.mute });
      const end = run.left ? `After ${END} s, ${run.left} of 60 customers still wait` : `Everyone is served after ${run.last} s`;
      ui.say(seen < END ? '60 customers, and the service is down for 2.5 seconds. A simulation, with new random numbers every time.' : `${end}. ${run.calls} calls${run.waves ? `, in ${run.waves} ${run.waves === 1 ? 'wave' : 'waves'} above capacity.` : ', and never more than the service can take.'}`);
    };
  },
};

const breaker = {
  title: 'Circuit breakers', warm: 9,
  text: 'When a dependency keeps failing, stop calling it for a while. Callers get a quick answer instead of a slow timeout, and the dependency gets room to recover.',
  make(ui) {
    const g = ui.canvas(), LIMIT = 4, REST = 4;
    let state = 'closed', fails = 0, rest = 0, sick = false, flow = [], next = .3, lever = 0, auto = 3.5, busy = 0;
    const button = ui.key('Break the service', () => { sick = !sick; auto = Infinity; label(); });
    const label = () => { button.textContent = sick ? 'Repair the service' : 'Break the service'; };
    return dt => {
      const { ctx, w, h } = g;
      if (!g.ready) return;
      if ((auto -= dt) <= 0) { sick = !sick; auto = sick ? 14 : 9; label(); }
      if (state === 'open' && (rest -= dt) <= 0) state = 'half';
      if ((next -= dt) <= 0) { next = .72; flow.push({ x: 0, leg: 'go' }); }
      const bw = clamp(w * .19, 66, 94), x0 = bw, x1 = w - bw, mx = w / 2, y = h * .5, back = y + 30, speed = w * .62;
      const trial = flow.some(f => f.trial && f.leg !== 'end');
      for (const f of flow) {
        if (f.leg === 'go') {
          const was = f.x; f.x += dt * speed;
          if (was < mx - 26 - x0 && f.x >= mx - 26 - x0) { if (state === 'open' || (state === 'half' && trial)) { f.leg = 'back'; f.bad = f.quick = true; f.x = mx - 26 - x0; } else if (state === 'half') f.trial = true; }
          if (f.leg === 'go' && f.x >= x1 - x0) { f.x = x1 - x0; f.leg = 'wait'; f.t = sick ? 1.3 : .12; f.bad = sick; busy = 1; }
        } else if (f.leg === 'wait') { if ((f.t -= dt) <= 0) f.leg = 'back'; }
        else if (f.leg === 'back') {
          const was = f.x; f.x -= dt * speed;
          if (!f.quick && was >= mx - x0 && f.x < mx - x0) {
            if (f.bad) { if (f.trial || ++fails >= LIMIT) { state = 'open'; rest = REST; fails = LIMIT; } } else { fails = 0; if (f.trial) state = 'closed'; }
            f.trial = false;
          }
          if (f.x <= 0) f.leg = 'end';
        }
      }
      flow = flow.filter(f => f.leg !== 'end');
      busy = Math.max(0, busy - dt * 2);
      lever = dt ? damp(lever, { closed: 0, half: .45, open: 1 }[state], 9, dt) : { closed: 0, half: .45, open: 1 }[state];

      g.clear();
      const hot = state === 'open' ? C.acc : C.wire;
      wire(ctx, [[x0, y], [mx - 26, y]]); wire(ctx, [[mx + 26, y], [x1, y]]);
      wire(ctx, [[x1, back], [x0, back]], C.grid);
      // the switch
      ctx.beginPath(); ctx.roundRect(mx - 44, y - 62, 88, 78, 5); ctx.fillStyle = '#17191e'; ctx.fill(); ctx.strokeStyle = hot; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.save(); ctx.translate(mx - 26, y); ctx.rotate(-lever * .82); ctx.fillStyle = C.ceramic; ctx.beginPath(); ctx.roundRect(-3, -3.5, 56, 7, 3); ctx.fill(); ctx.restore();
      dot(ctx, mx - 26, y, 6, C.ceramic); dot(ctx, mx + 26, y, 6, state === 'closed' ? C.ceramic : '#3c414c'); dot(ctx, mx - 26, y, 2.5, '#101114');
      text(ctx, { closed: 'Closed', open: 'Open', half: 'Half-open' }[state], mx, y - 76, { color: C.ink, weight: 640, size: 14.5 });
      if (state === 'open') { ctx.fillStyle = '#2f333c'; ctx.fillRect(mx - 34, back + 16, 68, 4); ctx.fillStyle = C.acc; ctx.fillRect(mx - 34, back + 16, 68 * clamp(rest / REST), 4); }
      else for (let i = 0; i < LIMIT; i++) { ctx.beginPath(); ctx.roundRect(mx - 34 + i * 17.5, back + 15, 15, 6, 2); ctx.fillStyle = i < fails ? C.acc : '#2f333c'; ctx.fill(); }
      text(ctx, state === 'open' ? 'cooling down' : 'failures in a row', mx, back + 36, { size: 12.5, color: C.mute });
      block(ctx, 0, y - 24, bw, 66, 'Caller'); block(ctx, x1, y - 24, bw, 66, 'Service', sick ? 'off' : 'code');
      if (busy && !sick) { ctx.globalAlpha = busy; ctx.strokeStyle = C.ceramic; ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(x1 - 3, y - 27, bw + 6, 72, 6); ctx.stroke(); ctx.globalAlpha = 1; }
      const waiting = flow.filter(f => f.leg === 'wait' && sick);
      waiting.forEach((f, i) => dot(ctx, x1 - 10 - i * 13, y, 5));
      for (const f of flow) {
        if (f.leg === 'go') dot(ctx, x0 + f.x, y, 5);
        if (f.leg === 'back') { if (f.bad) cross(ctx, x0 + f.x, back, 4.5); else { dot(ctx, x0 + f.x, back, 5.5, C.ceramic); dot(ctx, x0 + f.x, back, 3.3, C.bg); } }
      }
      ui.say(state === 'open' ? `Open. Calls fail at once instead of waiting for a timeout. The next try is in ${Math.max(0, rest).toFixed(1)} s.` : state === 'half' ? 'Half-open. One call may try. If it works the circuit closes, if not it opens again.'
        : fails ? `${fails} of ${LIMIT} failures. Each of them kept the caller waiting for a timeout.` : 'Closed. Calls go through, and failures are counted.');
    };
  },
};

const replication = {
  title: 'Database replication',
  text: 'One primary takes the writes. Replicas copy them and share the reads, and one can take over. The copy is always a little behind, and sometimes that matters.',
  make(ui) {
    let lead = 'a', others = ['b', 'c'], version = { a: 7, b: 7, c: 7 }, dead = null, busy = false, queued = null, pause = 1.2, turn = 0, reads = 0;
    const spec = () => ({
      wide: 0, size: [98, 54],
      nodes: { app: ['App', 'node', [0, 50]], [lead]: ['Primary', 'store', [50, 50]], [others[0]]: ['Replica', 'store', [100, 4]], [others[1]]: ['Replica', 'store', [100, 90]] },
      edges: [['app', lead], [lead, others[0]], [lead, others[1]], ['app', others[0], { how: 'vh' }], ['app', others[1], { how: 'vh' }]],
    });
    const dg = ui.diagram(spec()), live = () => others.filter(id => id !== dead);
    const show = () => { for (const id of ['a', 'b', 'c']) dg.mark(id, id === dead ? 'down' : `v${version[id]}`); };
    const run = (go, onhop, words) => { busy = true; dg.travel(go, { onhop, speed: 1.2, ondone: () => { busy = false; pause = 1.7; show(); ui.say(words()); } }); };
    const copy = () => { for (const id of live()) { const v = version[lead], from = lead; dg.travel(`${lead}*${id}`, { side: true, speed: id === 'c' ? .24 : .34, ondone: () => { if (from === lead || id !== lead) version[id] = Math.max(version[id], v); show(); } }); } };
    const act = {
      write: () => run(`app>${lead}~app`, id => { if (id === lead) { version[lead]++; show(); copy(); } }, () => `v${version[lead]} is saved on the primary. The replicas get it a moment later.`),
      read() {
        const id = live()[reads++ % live().length];
        let got;
        run(`app>${id}~app`, at => { if (at === id) got = version[id]; }, () => got < version[lead] ? `The replica answered with v${got}, but v${version[lead]} is already saved. Whoever just wrote it will be surprised.` : `The replica answered with v${got}. The primary had nothing to do.`);
      },
      fail() {
        const old = lead, lost = version[old] - Math.max(...live().map(id => version[id])), next = [...live()].sort((x, y) => version[y] - version[x])[0];
        dead = old; busy = true; dg.down(old, true); show(); ui.say('The primary is gone. Reads still work, writes have to wait.');
        wait = 2.2; after = () => {
          lead = next; others = others.map(id => id === next ? old : id);
          dg.show(spec()); show(); dg.down(old, true); busy = false; pause = 3;
          ui.say(lost > 0 ? `A replica was promoted. ${lost} ${lost === 1 ? 'write' : 'writes'} had not been copied yet and ${lost === 1 ? 'is' : 'are'} lost.` : 'The most recent replica was promoted, and writes work again. Nothing was lost.');
          back = 6;
        };
      },
    };
    let wait = 0, after = null, back = 0;
    const ask = name => { if (busy) queued = name; else act[name](); };
    ui.key('Write', () => ask('write')); ui.key('Read from a replica', () => ask('read')); ui.key('Primary fails', () => { if (!dead) ask('fail'); });
    show(); ui.say('Three copies of the same data. The label shows which version each one has.');
    return dt => {
      if (!dt) return;
      if (after && (wait -= dt) <= 0) { const go = after; after = null; go(); return; }
      if (dead && !after && (back -= dt) <= 0) { version[dead] = version[lead]; const id = dead; dead = null; dg.down(id, false); show(); }
      if (busy) return;
      if (queued) { const name = queued; queued = null; act[name](); return; }
      if ((pause -= dt) <= 0) act[['write', 'read', 'read', 'write', 'read', 'read', 'fail'][turn++ % 7]]();
    };
  },
};

const saga = {
  title: 'Distributed transactions',
  text: 'Four services, four databases, and no shared rollback. A saga commits step by step. If a later step fails, the finished ones are undone in reverse order.',
  make(ui) {
    const names = { order: ['Order', 'created', 'canceled'], pay: ['Payment', 'paid', 'refunded'], stock: ['Stock', 'reserved', 'released'], ship: ['Shipping', 'booked', ''] }, ids = Object.keys(names);
    const dg = ui.diagram({
      nodes: { saga: ['Saga coordinator', 'core', [50, 0], null, { size: [150, 48] }], ...Object.fromEntries(ids.map((id, i) => [id, [names[id][0], 'node', [i * 100 / 3, 92], null, { size: ['22%', 54] }]])) },
      edges: ids.map(id => ['saga', id, { how: 'v' }]),
    });
    let plan = 'stock', todo = [], busy = false, pause = .8, ended = true;
    const step = (go, id, mark, words) => () => dg.travel(go, { speed: 1.25, onhop: at => { if (at === id) dg.mark(id, mark); }, ondone: () => { busy = false; pause = .35; if (words) ui.say(words); } });
    function begin() {
      dg.unmark(); ended = false; todo = [];
      for (const [i, id] of ids.entries()) {
        const [name, done] = names[id];
        if (id !== plan) { todo.push(step(`saga>${id}~saga`, id, done, i < 3 ? `${name}: ${done}. That is committed, whatever happens next.` : 'Every step succeeded, and nobody ever held a lock across services.')); continue; }
        todo.push(step(`saga>${id}!saga`, id, 'failed', id === 'stock' ? 'Nothing left in stock. Now the finished steps have to be undone.' : 'No courier is available. Now the finished steps have to be undone.'));
        ids.slice(0, i).reverse().forEach((done, k, all) => todo.push(step(`saga*${done}~saga`, done, names[done][2], k < all.length - 1 ? `${names[done][0]}: ${names[done][2]}.` : 'All undone. But a refund is a new entry, not a rollback, so the customer can see both.')));
        break;
      }
    }
    ui.pick('Outcome', [['none', 'All succeed'], ['stock', 'Out of stock'], ['ship', 'No courier']], id => { plan = id; dg.clear(); busy = false; pause = 0; begin(); }, 1);
    ui.say('One coordinator remembers how far the order got.');
    return dt => {
      if (!dt || busy || (pause -= dt) > 0) return;
      if (todo.length) { busy = true; todo.shift()(); return; }
      if (!ended) { ended = true; pause = 4.5; return; }
      begin();
    };
  },
};

export default [retries, breaker, replication, saga];
