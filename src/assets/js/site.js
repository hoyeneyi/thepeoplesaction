// Global behaviour: navigation, editable text, announcement banner, team overrides.
import { loadContent, loadTeam, loadPhotos, isImageData } from './data.js';
import { url } from './base.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

function initNav() {
  const btn = $('.menu-btn');
  const nav = $('#site-nav');
  if (!btn || !nav) return;
  const mq = matchMedia('(max-width: 960px)');

  const setOpen = (open) => {
    btn.setAttribute('aria-expanded', String(open));
    nav.classList.toggle('is-open', open);
    document.body.classList.toggle('nav-open', open);
    btn.lastChild.textContent = open ? 'Close' : 'Menu';
    if (open) nav.querySelector('a, button')?.focus();
  };
  btn.addEventListener('click', () => setOpen(btn.getAttribute('aria-expanded') !== 'true'));

  // Sub-menus (disclosure pattern)
  for (const t of $$('.nav-toggle-sub')) {
    const sub = document.getElementById(t.getAttribute('aria-controls'));
    t.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = t.getAttribute('aria-expanded') !== 'true';
      $$('.nav-toggle-sub').forEach((o) => { o.setAttribute('aria-expanded', 'false'); document.getElementById(o.getAttribute('aria-controls')).hidden = true; });
      t.setAttribute('aria-expanded', String(open));
      sub.hidden = !open;
    });
    // mark Programs current when on a program page
    if (sub && sub.querySelector(`a[href="${location.pathname}"]`)) {
      t.setAttribute('aria-current', 'page');
      sub.querySelector(`a[href="${location.pathname}"]`).setAttribute('aria-current', 'page');
    }
  }
  const closeSubs = () => $$('.nav-toggle-sub').forEach((o) => { o.setAttribute('aria-expanded', 'false'); document.getElementById(o.getAttribute('aria-controls')).hidden = true; });
  document.addEventListener('click', (e) => { if (!e.target.closest('.nav-list > li')) closeSubs(); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const openSub = $('.nav-toggle-sub[aria-expanded="true"]');
    if (openSub) { closeSubs(); openSub.focus(); return; }
    if (btn.getAttribute('aria-expanded') === 'true') { setOpen(false); btn.focus(); }
  });
  mq.addEventListener('change', () => { setOpen(false); closeSubs(); });
}

// Apply admin-edited text. Defaults live in the HTML (good for SEO / no-JS);
// Firestore values override them only when present and non-empty.
function applyContent(content) {
  const fields = content?.fields || {};
  for (const el of $$('[data-cms]')) {
    const v = fields[el.dataset.cms];
    if (typeof v === 'string' && v.trim()) el.textContent = v;
  }
  const a = content?.announcement;
  const bar = $('[data-announce]');
  if (bar && a?.active && a.text) {
    $('[data-announce-text]', bar).textContent = a.text;
    const link = $('[data-announce-link]', bar);
    if (a.linkUrl && /^(https?:\/\/|\/)/.test(a.linkUrl)) {
      link.href = url(a.linkUrl);
      link.textContent = a.linkText || 'Learn more';
      link.hidden = false;
    }
    bar.hidden = false;
  }
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const safeUrl = (u) => (/^(https:\/\/|\/)/.test(u || '') || isImageData(u) ? u : '');

const initials = (n) => String(n || '').split(',')[0].trim().split(/\s+/).map((w) => w[0] || '').slice(0, 2).join('').toUpperCase();

async function applyTeam() {
  const host = $('[data-team]');
  if (!host) return;
  const people = await loadTeam(host.dataset.team);
  if (!people) return;
  $$('[data-team-extra]').forEach((el) => { el.hidden = true; });
  host.innerHTML = people.map((p) => `
    <article class="person">
      ${safeUrl(p.photoUrl) ? `<figure class="photo"><img src="${esc(url(safeUrl(p.photoUrl)))}" alt="Portrait of ${esc(p.name)}" loading="lazy"></figure>` : `<div class="monogram" aria-hidden="true"><img src="${esc(url('/assets/img/tpa-seal-512.png'))}" alt="" width="512" height="512" loading="lazy" decoding="async"></div>`}
      <h3>${esc(p.name)}</h3>
      <p class="role kicker muted">${esc(p.role)}</p>
      ${p.bio ? `<details><summary>Read bio<span class="visually-hidden"> — ${esc(p.name)}</span></summary>${esc(p.bio).split(/\n{2,}/).map((t) => `<p>${t}</p>`).join('')}</details>` : ''}
    </article>`).join('');
}

// Galleries: add photos staff uploaded in the portal (newest first) and hide originals they turned off.
async function applyGalleries() {
  for (const g of $$('[data-gallery]')) {
    const photos = await loadPhotos(g.dataset.gallery);
    if (!photos.length) continue;
    const hidden = new Set(photos.filter((p) => p.builtin && p.hidden).map((p) => p.builtin));
    $$('[data-photo]', g).forEach((a) => { a.hidden = hidden.has(a.dataset.photo); });
    const uploads = photos.filter((p) => isImageData(p.src)).sort((a, b) => (b.order || 0) - (a.order || 0));
    g.insertAdjacentHTML('afterbegin', uploads.map((p) =>
      `<a href="${p.src}" data-lightbox data-upload><img src="${p.src}" alt="${esc(p.alt || 'Photo from The Peoples Action')}" decoding="async"><span class="visually-hidden"> (view larger)</span></a>`).join(''));
  }
}

// Gallery lightbox: links marked data-lightbox open the full photo in a dialog.
function initLightbox() {
  if (!$$('[data-lightbox], [data-gallery]').length) return;
  const dlg = document.createElement('dialog');
  dlg.className = 'lightbox';
  dlg.setAttribute('aria-label', 'Photo viewer');
  const ico = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2.6"/></svg>`;
  dlg.innerHTML = `<img alt=""><div class="lb-bar"><span data-lb-count></span><div>
    <button type="button" data-lb="-1" aria-label="Previous photo">${ico('M15 5l-7 7 7 7')}</button>
    <button type="button" data-lb="1" aria-label="Next photo">${ico('M9 5l7 7-7 7')}</button>
    <button type="button" data-lb-close aria-label="Close photo viewer">${ico('M5 5l14 14M19 5L5 19')}</button></div></div>`;
  document.body.append(dlg);
  let group = [], i = 0, trigger = null;
  const show = () => {
    const a = group[i];
    const img = dlg.querySelector('img');
    img.src = a.href;
    img.alt = a.querySelector('img')?.alt || '';
    dlg.querySelector('[data-lb-count]').textContent = `${i + 1} / ${group.length}`;
  };
  const step = (d) => { i = (i + d + group.length) % group.length; show(); };
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-lightbox]');
    if (!a) return;
    e.preventDefault();
    trigger = a;
    group = [...(a.closest('.gallery') || document).querySelectorAll('[data-lightbox]')].filter((x) => !x.hidden);
    i = group.indexOf(a);
    show();
    dlg.showModal();
  });
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg || e.target.closest('[data-lb-close]')) return dlg.close();
    const b = e.target.closest('[data-lb]');
    if (b) step(Number(b.dataset.lb));
  });
  dlg.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1); });
  dlg.addEventListener('close', () => trigger?.focus());
}

initNav();
initLightbox();
loadContent().then(applyContent).catch(() => {});
applyTeam().catch(() => {});
applyGalleries().catch(() => {});
