// Projects: one sheet at a time behind tabs. Every drawing plays its flows, and every part explains itself.
import { $, $$, h, rove } from '../core/dom.js';
import { animate, onMotion, still } from '../core/ticker.js';
import { diagram } from '../core/diagram.js';
import { projects } from '../data/projects.js';

export function start() {
  const root = $('#sheets'), sheets = $$('.sheet', root), drawn = new Set();
  const tabs = sheets.map(sheet => h('button', { class: 'tab', type: 'button', role: 'tab', id: `tab-${sheet.id}`, 'aria-controls': sheet.id, onclick: () => open(sheet) },
    h('strong', { text: $('h3', sheet).textContent }), h('span', { text: $('.what', sheet).textContent })));
  const picker = h('div', { class: 'picker', role: 'tablist', 'aria-label': 'Projects' }, tabs);
  rove(picker, tab => tab.click());

  function open(sheet) {
    sheets.forEach((one, i) => { const on = one === sheet; one.hidden = !on; tabs[i].setAttribute('aria-selected', on); tabs[i].tabIndex = on ? 0 : -1; });
    // A drawing needs a size, so it is made when its sheet is first visible.
    if (!drawn.has(sheet)) { drawn.add(sheet); const figure = $('.drawing', sheet); draw(figure, projects[figure.dataset.project]); }
  }
  for (const sheet of sheets) { sheet.setAttribute('role', 'tabpanel'); sheet.setAttribute('aria-labelledby', `tab-${sheet.id}`); sheet.removeAttribute('aria-label'); }
  root.prepend(picker);
  root.classList.add('ready');
  root.addEventListener('reveal', e => { const sheet = e.target.closest('.sheet'); if (sheet) open(sheet); });
  open(sheets[0]);
}

function draw(figure, { flows, label, ...spec }) {
  const host = h('div', { role: 'group', 'aria-label': `${label}. Arrow keys move between the parts.` }), note = h('p', { class: 'flow-note', 'aria-live': 'polite' });
  const keys = flows.map(([name], i) => h('button', { class: 'key small', type: 'button', role: 'radio', onclick: () => { picked = true; select(i); } }, name));
  const bank = h('div', { class: 'flows', role: 'radiogroup', 'aria-label': 'Flow to show' }, keys);
  figure.prepend(bank, host, note);
  let flow = 0, step = 0, pause = 0, moving = false, picked = false, pointed = null;
  const dg = diagram(host, spec, id => { pointed = id; dg.lit(id); write(); });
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
    dg.travel(travels[step], () => { moving = false; mark(); pause = ++step < travels.length ? .35 : picked ? 2.6 : 4; });
  });
  onMotion(() => select(flow));
  select(0);
}
