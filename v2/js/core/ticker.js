// One animation loop for the whole page. A module registers an element and a tick function.
// The tick runs only while that element is on screen, the tab is visible and motion is allowed.
const items = new Map(), listeners = new Set();
const query = matchMedia('(prefers-reduced-motion: reduce)');
let raf = 0, last = 0, paused = false;

/** True when nothing should move by itself: reduced motion, or the visitor pressed pause. */
export const still = () => query.matches || paused;
export const reduced = () => query.matches;
export function setPaused(value) { paused = value; announce(); }
export const isPaused = () => paused;
export const onMotion = fn => { listeners.add(fn); return () => listeners.delete(fn); };
function announce() { document.documentElement.classList.toggle('still', still()); listeners.forEach(fn => fn(still())); wake(); }
query.addEventListener('change', announce);

const observer = new IntersectionObserver(list => {
  for (const e of list) {
    const item = items.get(e.target);
    if (!item || item.visible === e.isIntersecting) continue;
    item.visible = e.isIntersecting;
    item.onshow?.(item.visible);
  }
  wake();
}, { rootMargin: '60px 0px' });

function frame(now) {
  raf = 0;
  const dt = Math.min(.05, (now - last) / 1000 || .016);
  last = now;
  let busy = false;
  for (const item of items.values()) {
    if (!item.visible || (still() && !item.forced)) continue;
    item.tick(dt, now / 1000);
    busy = true;
  }
  // A tick may have called wake() already. Never run two loops.
  if (busy && !raf && !document.hidden) raf = requestAnimationFrame(frame);
}
export function wake() {
  if (raf || document.hidden) return;
  last = performance.now();
  raf = requestAnimationFrame(frame);
}
document.addEventListener('visibilitychange', wake);

/** Register work for an element. Set item.forced = true to keep ticking when motion is off (user-driven moves). */
export function animate(el, tick, onshow) {
  const item = { tick, onshow, visible: false, forced: false, stop() { observer.unobserve(el); items.delete(el); } };
  items.set(el, item);
  observer.observe(el);
  return item;
}
