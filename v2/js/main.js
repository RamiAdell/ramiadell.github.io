// Page shell: navigation, entrances, and loading each section's script.
import { $, $$, clamp, mix, icon } from './core/dom.js';
import { still, reduced, setPaused, isPaused } from './core/ticker.js';
import { start as startSystem } from './sections/system.js';

clearTimeout(window.bootTimer);
startSystem();

// ---- Sections load after the first screen, in page order, so nothing competes with the 3D model. ----
const sections = ['lab', 'design', 'projects', 'toolbox', 'principles', 'contact'];
let all = null;
const loadAll = () => all ??= sections.reduce((before, name) => before.then(() => import(`./sections/${name}.js`)).then(m => m.start()).catch(error => console.error(name, error)), Promise.resolve()).then(measure);
const idle = window.requestIdleCallback ?? (fn => setTimeout(fn, 300));
addEventListener('load', () => idle(loadAll, { timeout: 1500 }));
addEventListener('scroll', loadAll, { once: true, passive: true });

// A jump past a section that is still loading would land in the wrong place, so jumps wait for the full layout.
function goTo(target, behavior) {
  // Project sheets are sticky. While one is stuck it reports that place, so measure it at rest.
  target.style.position = 'static';
  const top = target.getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(target).scrollMarginTop);
  target.style.position = '';
  scrollTo({ top, behavior });
}
async function jump(hash, smooth) {
  const target = hash.length > 1 && document.getElementById(hash.slice(1));
  if (!target) return;
  await loadAll();
  const behavior = smooth && !reduced() ? 'smooth' : 'instant';
  goTo(target, behavior);
  // Keyboard and screen reader users continue from where they landed.
  if (!target.matches('a, button, input, [tabindex]')) target.tabIndex = -1;
  target.focus({ preventScroll: true });
  // Fonts and drawings may still be settling. Stay on target until they have, unless the visitor moves on.
  const hold = new ResizeObserver(() => goTo(target, behavior)), free = () => hold.disconnect();
  hold.observe(document.body);
  for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) addEventListener(type, free, { once: true, passive: true });
  setTimeout(free, 2500);
}
document.addEventListener('click', e => {
  const link = e.target.closest('a[href^="#"]');
  if (!link || link.classList.contains('skip')) return;
  e.preventDefault();
  toggleMenu(false);
  history.pushState(null, '', link.hash);
  jump(link.hash, true);
});
if (location.hash) jump(location.hash, false);

// ---- Navigation: a wire through every section, with a packet at the current scroll position ----
const bar = $('#bar'), nav = $('#nav'), links = $$('a', nav), wire = $('.wire i', nav), packet = $('.wire b', nav), menu = $('.menu', bar);
let stops = [];
function measure() {
  const left = nav.getBoundingClientRect().left, width = nav.offsetWidth;
  stops = links.map(link => {
    const r = link.getBoundingClientRect();
    return { link, x: r.left + r.width / 2 - left, y: document.getElementById(link.hash.slice(1)).getBoundingClientRect().top + scrollY };
  });
  stops.width = width;
  follow();
}
function follow() {
  bar.classList.toggle('on', scrollY > innerHeight * .6);
  if (!stops.length) return;
  const y = scrollY + innerHeight * .35, end = document.documentElement.scrollHeight - innerHeight * .65;
  const marks = [{ x: 0, y: innerHeight * .35 }, ...stops, { x: stops.width, y: Math.max(end, stops[stops.length - 1].y + 1) }];
  const i = clamp(marks.findIndex(m => m.y > y) - 1, 0, marks.length - 2), a = marks[y >= marks[marks.length - 1].y ? marks.length - 2 : i], b = marks[marks.indexOf(a) + 1];
  const x = mix(a.x, b.x, clamp((y - a.y) / (b.y - a.y)));
  wire.style.transform = `scaleX(${x / stops.width})`;
  packet.style.transform = `translateX(${x}px)`;
  for (const { link, y: top } of stops) link.classList.toggle('done', top <= y);
  const current = stops.filter(s => s.y <= y).pop()?.link;
  for (const link of links) if (link === current) link.setAttribute('aria-current', 'true'); else link.removeAttribute('aria-current');
}
let queued = false;
addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; follow(); }); } }, { passive: true });
new ResizeObserver(measure).observe(document.body);
document.fonts?.ready.then(measure);

function toggleMenu(open) {
  nav.classList.toggle('open', open);
  menu.setAttribute('aria-expanded', open);
  menu.setAttribute('aria-label', open ? 'Close menu' : 'Menu');
  menu.replaceChildren(icon(open ? 'close' : 'menu'));
  document.documentElement.style.overflow = open ? 'hidden' : '';
}
menu.addEventListener('click', () => toggleMenu(!nav.classList.contains('open')));
bar.addEventListener('keydown', e => { if (e.key === 'Escape' && nav.classList.contains('open')) { toggleMenu(false); menu.focus(); } });
matchMedia('(min-width: 1100px)').addEventListener('change', () => toggleMenu(false));

// ---- Entrances ----
const seen = new IntersectionObserver(list => {
  for (const { target, isIntersecting } of list) if (isIntersecting) { target.classList.add('in'); seen.unobserve(target); }
}, { rootMargin: '0px 0px -12% 0px' });
$$('.rise').forEach(el => seen.observe(el));

// ---- One switch stops everything that moves by itself ----
const motion = $('#motion');
motion.addEventListener('click', () => {
  setPaused(!isPaused());
  motion.setAttribute('aria-pressed', isPaused());
  motion.textContent = isPaused() ? 'Resume motion' : 'Pause motion';
});
if (reduced()) motion.hidden = true;
