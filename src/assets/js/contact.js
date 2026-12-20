// Contact / volunteer form. Saves to the Firestore "messages" inbox (read in the admin
// portal). If Firebase isn't configured or the save fails, it falls back to opening the
// visitor's email app with the message pre-filled, so no message is silently lost.
import { submitMessage, isLive } from './data.js';
import { CONTACT_EMAIL } from './config.js';

const form = document.querySelector('[data-contact-form]');

function preselectTopic() {
  const topic = new URLSearchParams(location.search).get('topic');
  const sel = form?.querySelector('#cf-topic');
  if (sel && topic && [...sel.options].some((o) => o.value === topic)) sel.value = topic;
}

// Links like "?topic=army#contact-form" on the same page: set the topic without reload.
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-topic]');
  if (!a || !form) return;
  e.preventDefault();
  form.querySelector('#cf-topic').value = a.dataset.topic;
  history.replaceState(null, '', `?topic=${a.dataset.topic}#contact-form`);
  document.getElementById('contact-form').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  form.querySelector('#cf-name').focus({ preventScroll: true });
});

// Extra fields (e.g. on the volunteer interest form) are folded into the message text,
// so the Firestore "messages" schema stays the same for every form.
function composeMessage() {
  const extras = [...form.querySelectorAll('[data-extra]')]
    .map((el) => [el.dataset.extra, el.tagName === 'SELECT' ? el.selectedOptions[0]?.textContent : el.value.trim()])
    .filter(([, v]) => v);
  const msg = form.message.value.trim();
  return [...extras.map(([k, v]) => `${k}: ${v}`), ...(msg ? [extras.length ? '\n' + msg : msg] : [])].join('\n').slice(0, 4000);
}

const emailOk = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);

function validate() {
  const checks = [
    ['cf-name', (v) => v.trim().length > 0],
    ['cf-email', (v) => emailOk(v.trim())],
    ['cf-message', (v) => v.trim().length > 0],
    ...[...form.querySelectorAll('[data-extra][required]')].map((el) => [el.id, (v) => v.trim().length > 0]),
  ];
  let first = null;
  for (const [id, ok] of checks) {
    const el = form.querySelector('#' + id);
    if (!el || !el.required) continue;
    const valid = ok(el.value);
    el.setAttribute('aria-invalid', String(!valid));
    form.querySelector(`#${id}-err`).hidden = valid;
    if (!valid && !first) first = el;
  }
  first?.focus();
  return !first;
}

function status(kind, html) {
  const s = form.querySelector('[data-form-status]');
  s.className = `form-status ${kind === 'ok' ? 'is-ok' : kind === 'err' ? 'is-err' : ''}`;
  s.innerHTML = html;
  s.hidden = false;
}

function mailtoFallback(d) {
  const topic = form.querySelector('#cf-topic').selectedOptions[0].textContent;
  const body = `${d.message}\n\n— ${d.name}\n${d.email}${d.phone ? '\n' + d.phone : ''}`;
  return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Website message: ' + topic)}&body=${encodeURIComponent(body)}`;
}

if (form) {
  preselectTopic();
  const sb = form.querySelector('[type="submit"]');
  sb.dataset.label = sb.textContent;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (form.querySelector('#cf-website').value) return; // honeypot: silently ignore bots
    if (!validate()) return;
    const d = {
      name: form.querySelector('#cf-name').value.trim(),
      email: form.email.value.trim(),
      phone: form.phone.value.trim(),
      topic: form.topic.value,
      message: composeMessage(),
      page: location.pathname,
    };
    const btn = form.querySelector('[type="submit"]');
    btn.disabled = true;
    btn.textContent = 'Sending…';
    try {
      if (!isLive()) throw new Error('offline');
      await submitMessage(d);
      form.reset();
      status('ok', form.dataset.okMessage || '<strong>Thank you — your message was sent.</strong> Someone from TPA will get back to you.');
    } catch {
      const href = mailtoFallback(d);
      status('err', `<strong>We couldn’t send this through the website.</strong> <a href="${href}">Open it in your email app</a> to send it to ${CONTACT_EMAIL} instead — your message is already filled in.`);
    } finally {
      btn.disabled = false;
      btn.textContent = btn.dataset.label || 'Send message';
    }
  });
}
