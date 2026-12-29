// Think in systems: twelve small simulations in three groups.
import { $, h } from '../core/dom.js';
import { cell } from '../sims/kit.js';
import absorb from '../sims/absorb.js';
import connect from '../sims/connect.js';
import survive from '../sims/survive.js';

const groups = [
  ['Absorb load', 'What to do when more arrives than one machine can take.', absorb],
  ['Connect and move work', 'How parts find each other, and who has to wait for whom.', connect],
  ['Survive failure', 'Something is always broken. The question is who notices.', survive],
];

export function start() {
  $('#sims').append(...groups.map(([name, text, sims]) => h('section', { class: 'sim-group' },
    h('header', {}, h('h3', { text: name }), h('p', { text })),
    h('div', { class: 'sim-grid' }, sims.map(cell)))));
}
