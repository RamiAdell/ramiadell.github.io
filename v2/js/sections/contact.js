// Contact: the live model moves in beside the form, and a sent message travels through the gateway.
import { $, icon } from '../core/dom.js';
import { contact } from './system.js';

export function start() {
  // The journey trace draws itself once, when it is first seen.
  const scale = $('#scale');
  if (scale.getBoundingClientRect().top > innerHeight) {
    scale.classList.add('wait');
    const once = new IntersectionObserver(([e]) => { if (e.isIntersecting) { scale.classList.remove('wait'); once.disconnect(); } }, { threshold: .4 });
    once.observe(scale);
  }

  const gate = $('#gate'), form = $('#form'), reply = $('#reply'), button = $('button', form), label = $('span', button), address = $('#copy').dataset.copy;
  new IntersectionObserver(([e]) => { if (e.isIntersecting) contact.enter(gate); else contact.leave(); }, { rootMargin: '80px 0px' }).observe(gate);

  let last = 0;
  form.addEventListener('input', () => { const now = performance.now(); if (now - last > 220) { last = now; contact.tap(); } });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const name = form.elements.name.value.trim().split(/\s+/)[0];
    button.disabled = true; label.textContent = 'Sending'; reply.replaceChildren(); reply.className = 'reply';
    contact.send();
    try {
      const answer = await fetch(form.action, { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' } });
      if (!answer.ok) throw Error(answer.status);
      reply.textContent = `Your message is sent. Thank you, ${name}.`;
      reply.classList.add('sent');
      form.reset();
    } catch {
      const mail = document.createElement('a');
      mail.className = 'link'; mail.textContent = address;
      mail.href = `mailto:${address}?subject=${encodeURIComponent(`Message from ${form.elements.name.value}`)}&body=${encodeURIComponent(form.elements.message.value)}`;
      reply.replaceChildren('That did not go through. Your text is still here. You can also send it by email: ', mail);
    }
    button.disabled = false; label.textContent = 'Send message';
  });

  const copy = $('#copy');
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(address); } catch { return; }
    copy.replaceChildren(icon('check')); copy.setAttribute('aria-label', 'Copied');
    setTimeout(() => { copy.replaceChildren(icon('copy')); copy.setAttribute('aria-label', 'Copy email address'); }, 2200);
  });
}
