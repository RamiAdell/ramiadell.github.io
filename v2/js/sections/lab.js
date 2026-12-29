// Architecture lab: twelve architectures, one use case, with a normal run and a failing payment provider.
import { $, h, icon, rove, clamp } from '../core/dom.js';
import { animate, onMotion, still } from '../core/ticker.js';
import { diagram } from '../core/diagram.js';
import { architectures, questions } from '../data/architectures.js';

export function start() {
  const bench = $('#bench'), bank = $('#bank'), title = $('#arch-name'), list = $('#arch-steps'), spec = $('#spec'), fault = $('#fault'), playKey = $('#arch-play');
  const note = h('p', { class: 'node-note' }), dg = diagram($('#arch-diagram'), { onnote: describe });
  $('.legend', bench).after(note);
  let arch = architectures.find(a => a.id === 'monolith'), i = 0, playing = false, hold = 0, arrived = false, started = false;
  const steps = () => arch[fault.checked ? 'fault' : 'flow'];

  // ---- Choosing ----
  const keys = architectures.map(a => h('button', { class: 'key', type: 'button', role: 'radio', 'data-id': a.id, onclick: () => choose(a, true) }, a.name));
  bank.append(...questions.map((q, group) => h('div', { class: 'bank-group' }, h('p', { class: 'label', text: q }), h('div', { class: 'keys' }, keys.filter((_, k) => architectures[k].group === group)))));
  rove(bank, key => key.click());
  fault.addEventListener('change', () => { list_(); enter(0, !still()); });

  function choose(next, play) {
    arch = next;
    for (const key of keys) { const on = key.dataset.id === arch.id; key.setAttribute('aria-checked', on); key.tabIndex = on ? 0 : -1; }
    title.textContent = arch.name;
    dg.show(arch);
    list_();
    const parts = Object.entries(arch.nodes).filter(([, n]) => n[3]);
    spec.replaceChildren(
      h('div', { class: 'idea' }, h('p', { class: 'lede', text: arch.idea }), h('h4', { text: 'Data flow' }), h('p', { text: arch.data }), h('h4', { text: 'Where it fits' }), h('p', { text: arch.fits })),
      h('div', {}, h('h4', { text: 'Main components' }), h('dl', {}, parts.map(([id, [label, , , text]]) =>
        h('div', { onpointerenter: () => dg.lit(id), onpointerleave: () => dg.lit(null) }, h('dt', { text: label }), h('dd', { text }))))),
      h('div', {}, h('h4', { text: 'Advantages' }), h('ul', { class: 'plus' }, arch.pros.map(text => h('li', { text })))),
      h('div', {}, h('h4', { text: 'Trade-offs' }), h('ul', { class: 'minus' }, arch.cons.map(text => h('li', { text })))));
    enter(0, play && !still());
  }
  function describe(id) {
    const text = id && arch.nodes[id]?.[3];
    note.textContent = text ? `${arch.nodes[id][0]}: ${text}` : '';
    bench.classList.toggle('noting', !!text);
    dg.lit(id);
  }

  // ---- Walking through the request ----
  function list_() {
    list.replaceChildren(...steps().map(([, text], k) => h('li', {}, h('button', { type: 'button', onclick: () => enter(k, false) }, text))),
      ...(fault.checked ? [h('li', { class: 'notices' }, h('strong', { text: 'Who notices? ' }), arch.notices)] : []));
    bench.classList.toggle('failing', fault.checked);
  }
  function apply([, , o = {}]) {
    for (const [id, text] of Object.entries(o.mark ?? {})) dg.mark(id, text);
    if (o.append) {
      const [id, text] = o.append, node = dg.node(id);
      const cells = $('.cells', node) ?? node.appendChild(h('span', { class: 'cells' }));
      cells.append(h('span', { text }));
    }
  }
  function enter(k, play) {
    i = k; playing = play; arrived = false; hold = 0;
    dg.unmark();
    for (const node of Object.keys(arch.nodes)) $('.cells', dg.node(node))?.remove();
    const all = steps();
    if (fault.checked) dg.down('provider', !all.slice(0, k + 1).some(s => s[2]?.up));
    all.slice(0, k).forEach(apply);
    [...list.children].forEach((li, n) => {
      if (li.className === 'notices') return void li.classList.toggle('shown', k === all.length - 1);
      li.className = n === k ? 'on' : n < k ? 'past' : '';
      const b = li.firstChild;
      if (n === k) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    });
    const [go, text, o] = all[k];
    dg.item.forced = play || !still();
    dg.travel(go, { ondone: () => { apply(all[k]); arrived = true; hold = clamp(text.split(' ').length * .27, 1.6, 5) - (go ? 0 : -.6); button(); } });
    if (o?.at) { dg.lit(o.at); dg.pulse(o.at); } else dg.lit(null);
    clock.forced = play;
    button();
  }
  const clock = animate(bench, dt => {
    if (!playing || !arrived) return;
    hold -= dt;
    if (hold > 0) return;
    if (i < steps().length - 1) enter(i + 1, true); else { playing = false; clock.forced = false; button(); }
  }, visible => { if (visible && !started) { started = true; if (!still()) enter(0, true); } });

  function button() {
    const last = i === steps().length - 1, ended = last && arrived && !playing;
    playKey.replaceChildren(icon(playing ? 'pause' : ended ? 'again' : 'play'));
    playKey.setAttribute('aria-label', playing ? 'Pause' : ended ? 'Play again' : 'Play');
    $('#arch-back').disabled = i === 0;
    $('#arch-next').disabled = last;
  }
  playKey.addEventListener('click', () => {
    if (playing) { playing = false; button(); } else enter(arrived ? (i + 1) % steps().length : i, true);
  });
  $('#arch-back').addEventListener('click', () => enter(Math.max(0, i - 1), false));
  $('#arch-next').addEventListener('click', () => enter(Math.min(steps().length - 1, i + 1), false));

  // The drafting grid lights up around the pointer.
  const board = $('.board', bench);
  board.addEventListener('pointermove', e => { const r = board.getBoundingClientRect(); board.style.setProperty('--mx', `${e.clientX - r.left}px`); board.style.setProperty('--my', `${e.clientY - r.top}px`); });

  onMotion(off => { if (off) enter(i, false); });
  choose(arch, false);
}
