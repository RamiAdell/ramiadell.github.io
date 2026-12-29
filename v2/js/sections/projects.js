// Case studies: every drawing plays its flows, and every part explains itself.
import { $, $$, h, rove } from '../core/dom.js';
import { animate, onMotion, still } from '../core/ticker.js';
import { diagram } from '../core/diagram.js';
import { projects } from '../data/projects.js';

export function start() {
  for (const figure of $$('.drawing')) draw(figure, projects[figure.dataset.project]);
  stack($$('.sheet'));
}

function draw(figure, { flows, label, ...spec }) {
  const host = h('div', { role: 'group', 'aria-label': `${label}. Arrow keys move between the parts.` }), note = h('p', { class: 'flow-note', 'aria-live': 'polite' });
  const keys = flows.map(([name], i) => h('button', { class: 'key small', type: 'button', role: 'radio', onclick: () => { picked = true; select(i); } }, name));
  const bank = h('div', { class: 'flows', role: 'radiogroup', 'aria-label': 'Flow to show' }, keys);
  figure.prepend(bank, host, note);
  let flow = 0, step = 0, pause = 0, moving = false, picked = false, pointed = null;
  const dg = diagram(host, { interactive: true, onnote(id) { pointed = id; dg.lit(id); write(); } });
  dg.show(spec);
  rove(host, () => {});
  rove(bank, key => key.click());

  function write() {
    const part = pointed && spec.nodes[pointed];
    note.replaceChildren(...(part ? [h('strong', { text: part[0] }), part[3] ? `. ${part[3]}` : ''] : [flows[flow][2]]));
  }
  function select(i) {
    const [, travels, , o = {}] = flows[flow = i];
    keys.forEach((key, k) => { key.setAttribute('aria-checked', k === i); key.tabIndex = k === i ? 0 : -1; });
    step = 0; pause = .25; moving = false;
    dg.clear(); dg.unmark();
    if (o.down) dg.down(o.down);
    write();
    if (still()) { dg.travel(travels.join(',')); mark(); }
  }
  const mark = () => { for (const [id, text] of Object.entries(flows[flow][3]?.mark ?? {})) dg.mark(id, text); };
  animate(figure, dt => {
    if (moving || (pause -= dt) > 0) return;
    const travels = flows[flow][1];
    if (step >= travels.length) return void select(picked ? flow : (flow + 1) % flows.length);
    moving = true;
    dg.travel(travels[step], { ondone() { moving = false; mark(); pause = ++step < travels.length ? .35 : picked ? 2.6 : 4; } });
  });
  onMotion(() => select(flow));
  select(0);
}

/** Sheets lie on top of each other: each one sticks where its last line is still visible, then the next covers it. */
function stack(sheets) {
  const place = () => { for (const s of sheets) s.style.setProperty('--stick', `${Math.min(80, innerHeight - s.offsetHeight - 20)}px`); };
  const watch = new ResizeObserver(place);
  sheets.forEach(s => watch.observe(s));
  addEventListener('resize', place);
}
