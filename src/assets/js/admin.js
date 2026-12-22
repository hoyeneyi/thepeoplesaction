// Staff portal: events, page text + banner, team, inbox, admins.
// Uses Firebase Auth (email/password) + Firestore. Access is enforced by
// firebase/firestore.rules — this UI only hides what rules would refuse anyway.
import { FIREBASE_CONFIG, FIREBASE_SDK } from './config.js';
import { firebase, normalizeEvent } from './data.js';
import { CATEGORIES, CHAPTERS, categoryLabel } from './categories.js';
import { url } from './base.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const views = ['setup', 'login', 'denied', 'app'];
const show = (v) => views.forEach((x) => { $(`[data-view="${x}"]`).hidden = x !== v; });

function toast(msg, link) {
  const t = $('[data-toast]');
  t.innerHTML = esc(msg) + (link ? ` <a href="${esc(url(link))}" target="_blank" rel="noopener">View on website<span class="visually-hidden"> (opens in a new tab)</span></a>` : '');
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { t.hidden = true; }, link ? 7000 : 3500);
}

function confirmDialog(text, okLabel = 'Delete') {
  const d = $('#confirm');
  $('[data-confirm-text]', d).textContent = text;
  $('[data-confirm-ok]', d).textContent = okLabel;
  return new Promise((resolve) => {
    const done = (v) => { d.close(); resolve(v); };
    $('[data-confirm-ok]', d).onclick = () => done(true);
    $('[data-confirm-cancel]', d).onclick = () => done(false);
    d.onclose = () => resolve(false);
    d.showModal();
  });
}

const pad = (n) => String(n).padStart(2, '0');
const dateVal = (d) => (d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : '');
const timeVal = (d) => (d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : '');
const fmtWhen = (e) =>
  e.start.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) +
  (e.allDay ? ' · All day' : ' · ' + e.start.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }));

// ---------------- Images ----------------
// Photos are resized in the browser and stored as JPEG data in Firestore (free Spark plan;
// no Firebase Storage needed). A Firestore document holds up to 1 MB, so we stay well under.
const isImageData = (v) => typeof v === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(v);
async function decodeImage(file) {
  if (!/^image\//.test(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name)) throw new Error('Choose a JPG, PNG or WebP photo.');
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* fall back below */ }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('That file couldn’t be opened as a photo. Try a JPG or PNG.'));
    img.src = URL.createObjectURL(file);
  });
}
async function compressImage(file, { max = 1600, aspect = null, maxChars = 800000 } = {}) {
  const img = await decodeImage(file);
  let sx = 0, sy = 0, sw = img.width, sh = img.height;
  if (aspect) {
    if (sw / sh > aspect) { const nw = sh * aspect; sx = (sw - nw) / 2; sw = nw; }
    else { const nh = sw / aspect; sy = (sh - nh) * 0.2; sh = nh; } // keep faces: crop mostly from the bottom
  }
  let scale = Math.min(1, max / Math.max(sw, sh));
  let q = 0.84;
  for (let i = 0; i < 8; i++) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(sw * scale)); c.height = Math.max(1, Math.round(sh * scale));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
    const out = c.toDataURL('image/jpeg', q);
    if (out.length <= maxChars) return out;
    q = Math.max(0.5, q - 0.08); scale *= 0.85;
  }
  throw new Error('That photo is too large even after resizing. Try a smaller one.');
}

// “How this works” boxes remember whether you closed them.
function initHowto() {
  $$('details.howto').forEach((d) => {
    const k = 'tpa-howto-' + d.dataset.howto;
    try { if (localStorage.getItem(k) === 'closed') d.open = false; } catch { /* ignore */ }
    d.addEventListener('toggle', () => { try { localStorage.setItem(k, d.open ? 'open' : 'closed'); } catch { /* ignore */ } });
  });
}

let F, fs, auth, authMod, db;

// ---------------- Boot ----------------
async function boot() {
  if (!FIREBASE_CONFIG) return show('setup');
  F = await firebase();
  fs = F.fs; db = F.db;
  authMod = await import(`${FIREBASE_SDK}/firebase-auth.js`);
  auth = authMod.getAuth(F.app);
  authMod.onAuthStateChanged(auth, async (user) => {
    $('[data-user]').hidden = !user;
    if (!user) return show('login');
    $('[data-user-email]').textContent = user.email;
    const isAdmin = await fs.getDoc(fs.doc(db, 'admins', user.uid)).then((s) => s.exists()).catch(() => false);
    if (!isAdmin) { $('[data-uid]').textContent = user.uid; return show('denied'); }
    show('app');
    startApp();
  });
}

$('[data-login-form]').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.currentTarget;
  const st = $('[data-login-status]');
  try {
    await authMod.signInWithEmailAndPassword(auth, f.email.value.trim(), f.password.value);
    st.hidden = true;
  } catch (err) {
    st.className = 'form-status is-err';
    st.textContent = 'Sign-in failed. Check your email and password.';
    st.hidden = false;
  }
});
$('[data-reset]').addEventListener('click', async () => {
  const email = $('#lg-email').value.trim();
  const st = $('[data-login-status]');
  st.hidden = false;
  if (!email) { st.className = 'form-status is-err'; st.textContent = 'Enter your email above first.'; return; }
  try { await authMod.sendPasswordResetEmail(auth, email); } catch { /* don't reveal whether the account exists */ }
  st.className = 'form-status is-ok';
  st.textContent = 'If that email has a staff account, a reset link is on its way.';
});
$('[data-signout]').addEventListener('click', () => authMod.signOut(auth));

// ---------------- Tabs (ARIA tabs pattern) ----------------
function initTabs() {
  const tabs = $$('[role="tab"]');
  const select = (t) => {
    tabs.forEach((x) => {
      const on = x === t;
      x.setAttribute('aria-selected', String(on));
      x.tabIndex = on ? 0 : -1;
      document.getElementById(x.getAttribute('aria-controls')).hidden = !on;
    });
    t.focus();
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => select(t));
    t.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') select(tabs[(i + 1) % tabs.length]);
      if (e.key === 'ArrowLeft') select(tabs[(i - 1 + tabs.length) % tabs.length]);
    });
  });
}

let started = false;
function startApp() {
  if (started) return;
  started = true;
  initTabs();
  initHowto();
  initEvents();
  initPhotos();
  initContent();
  initTeam();
  initInbox();
  initAdmins();
}

// ---------------- Events ----------------
let events = [];
let evFilter = 'upcoming';
function renderEvents() {
  const now = new Date(); now.setHours(0, 0, 0, 0);
  let list = events;
  if (evFilter === 'drafts') list = list.filter((e) => !e.published);
  else if (evFilter === 'past') list = list.filter((e) => e.published && (e.end || e.start) < now).sort((a, b) => b.start - a.start);
  else list = list.filter((e) => e.published && (e.end || e.start) >= now).sort((a, b) => a.start - b.start);
  $('[data-event-list]').innerHTML = list.length
    ? list.map((e) => `<article class="admin-row${e.published ? '' : ' is-draft'}">
        <div><h2>${esc(e.title)} ${e.published ? '' : '<span class="pill">Draft</span>'}</h2>
          <div class="meta"><span>${esc(fmtWhen(e))}</span><span>${esc(categoryLabel(e.category))}${e.chapter === 'houston' ? ' · Houston' : ''}</span>${e.location ? `<span>${esc(e.location)}</span>` : ''}</div></div>
        <div class="actions">
          <button class="btn btn--sm" type="button" data-edit-event="${e.id}">Edit</button>
          <button class="btn btn--sm btn--ghost" type="button" data-dup-event="${e.id}">Duplicate</button>
          <button class="btn btn--sm btn--ghost" type="button" data-del-event="${e.id}">Delete<span class="visually-hidden"> ${esc(e.title)}</span></button>
        </div></article>`).join('')
    : `<p class="muted">No ${evFilter === 'drafts' ? 'draft' : evFilter} events.</p>`;
}

function eventForm(e = {}) {
  const ev = e.start ? e : { published: true, category: 'adopt-the-block', chapter: 'detroit' };
  return `<header><h2 id="editor-title">${e.id ? 'Edit event' : 'New event'}</h2><button class="close" type="button" data-close aria-label="Close"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" stroke="currentColor" stroke-width="2.6"/></svg></button></header>
  <div class="body"><form class="form" data-event-form novalidate>
    <div class="field"><label for="ev-title">Title *</label><input class="input" id="ev-title" name="title" required maxlength="140" value="${esc(ev.title)}"></div>
    <div class="form-row">
      <div class="field"><label for="ev-cat">Program</label><select class="select" id="ev-cat" name="category">${CATEGORIES.map((c) => `<option value="${c.id}"${c.id === ev.category ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}</select></div>
      ${CHAPTERS.length > 1 ? `<div class="field"><label for="ev-chapter">Chapter</label><select class="select" id="ev-chapter" name="chapter">${CHAPTERS.map((c) => `<option value="${c.id}"${c.id === ev.chapter ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}</select></div>` : `<input type="hidden" name="chapter" value="${esc(CHAPTERS[0].id)}">`}
    </div>
    <label class="check"><input type="checkbox" name="allDay"${ev.allDay ? ' checked' : ''}> All-day event</label>
    <div class="form-row">
      <div class="field"><label for="ev-date">Date *</label><input class="input" id="ev-date" name="date" type="date" required value="${dateVal(ev.start)}"></div>
      <div class="field"><label for="ev-end-date">End date <span class="muted">(multi-day only)</span></label><input class="input" id="ev-end-date" name="endDate" type="date" value="${ev.end && dateVal(ev.end) !== dateVal(ev.start) ? dateVal(ev.end) : ''}"></div>
    </div>
    <div class="form-row" data-times>
      <div class="field"><label for="ev-start">Start time *</label><input class="input" id="ev-start" name="startTime" type="time" value="${timeVal(ev.start) || '10:00'}"></div>
      <div class="field"><label for="ev-end">End time</label><input class="input" id="ev-end" name="endTime" type="time" value="${timeVal(ev.end)}"></div>
    </div>
    <div class="form-row">
      <div class="field"><label for="ev-loc">Location name</label><input class="input" id="ev-loc" name="location" maxlength="140" value="${esc(ev.location)}" placeholder="e.g. Community center"></div>
      <div class="field"><label for="ev-addr">Street address</label><input class="input" id="ev-addr" name="address" maxlength="200" value="${esc(ev.address)}"></div>
    </div>
    <div class="field"><label for="ev-desc">Description</label><textarea class="textarea" id="ev-desc" name="description" maxlength="4000">${esc(ev.description)}</textarea><p class="hint">Leave a blank line between paragraphs.</p></div>
    <div class="form-row">
      <div class="field"><label for="ev-link">Registration / info link</label><input class="input" id="ev-link" name="link" type="url" maxlength="400" value="${esc(ev.link)}" placeholder="https://…"></div>
      <div class="field"><label for="ev-linklabel">Button label</label><input class="input" id="ev-linklabel" name="linkLabel" maxlength="40" value="${esc(ev.linkLabel)}" placeholder="Register"></div>
    </div>
    <label class="check"><input type="checkbox" name="published"${ev.published ? ' checked' : ''}> Published (visible on the website)</label>
    <div class="form-status" data-ev-status role="alert" hidden></div>
    <div class="btn-row"><button class="btn btn--gold" type="submit">Save event</button><button class="btn btn--ghost" type="button" data-close>Cancel</button></div>
  </form></div>`;
}

function openEditor(html, onSubmit) {
  const d = $('#editor');
  const opener = document.activeElement;
  d.innerHTML = html;
  $$('[data-close]', d).forEach((b) => b.addEventListener('click', () => d.close()));
  d.addEventListener('close', () => opener?.focus?.(), { once: true });
  const form = $('form', d);
  form.addEventListener('submit', async (e) => { e.preventDefault(); await onSubmit(form, d); });
  d.showModal();
  form.querySelector('input, select, textarea')?.focus();
  return { d, form };
}

function readEventForm(f) {
  const allDay = f.allDay.checked;
  const st = $('[data-ev-status]', f);
  const fail = (m, el) => { st.textContent = m; st.className = 'form-status is-err'; st.hidden = false; el?.focus(); return null; };
  if (!f.title.value.trim()) return fail('Add a title.', f.title);
  if (!f.date.value) return fail('Choose a date.', f.date);
  if (!allDay && !f.startTime.value) return fail('Add a start time (or tick “All-day event”).', f.startTime);
  const start = new Date(`${f.date.value}T${allDay ? '00:00' : f.startTime.value}`);
  let end = null;
  const endDate = f.endDate.value || f.date.value;
  if (allDay) end = f.endDate.value ? new Date(`${f.endDate.value}T23:59`) : null;
  else if (f.endTime.value) end = new Date(`${endDate}T${f.endTime.value}`);
  if (end && end < start) return fail('The end is before the start.', f.endTime);
  const link = f.link.value.trim();
  if (link && !/^https:\/\//.test(link)) return fail('Links must start with https://', f.link);
  return {
    title: f.title.value.trim(), category: f.category.value, chapter: f.chapter.value,
    allDay, start: fs.Timestamp.fromDate(start), end: end ? fs.Timestamp.fromDate(end) : null,
    location: f.location.value.trim(), address: f.address.value.trim(), description: f.description.value.trim(),
    link, linkLabel: f.linkLabel.value.trim(), published: f.published.checked,
    updatedAt: fs.serverTimestamp(),
  };
}

function editEvent(existing) {
  const { form } = openEditor(eventForm(existing || {}), async (f, d) => {
    const data = readEventForm(f);
    if (!data) return;
    try {
      if (existing?.id) await fs.updateDoc(fs.doc(db, 'events', existing.id), data);
      else await fs.addDoc(fs.collection(db, 'events'), { ...data, createdAt: fs.serverTimestamp() });
      d.close();
      toast(data.published ? 'Saved — it’s live on the calendar.' : 'Saved as a draft (not on the website yet).', data.published ? '/events/' : null);
    } catch (err) {
      const st = $('[data-ev-status]', f); st.textContent = 'Could not save: ' + err.message; st.className = 'form-status is-err'; st.hidden = false;
    }
  });
  const toggleTimes = () => { $('[data-times]', form).hidden = form.allDay.checked; };
  form.allDay.addEventListener('change', toggleTimes);
  toggleTimes();
}

function initEvents() {
  fs.onSnapshot(fs.collection(db, 'events'), (snap) => {
    events = snap.docs.map((d) => normalizeEvent(d.data(), d.id)).filter((e) => e.start);
    renderEvents();
  }, (err) => { $('[data-event-list]').innerHTML = `<p class="form-status is-err">Couldn’t load events: ${esc(err.message)}</p>`; });
  $('[data-new-event]').addEventListener('click', () => editEvent(null));
  $$('[data-ev-filter]').forEach((b) => b.addEventListener('click', () => {
    evFilter = b.dataset.evFilter;
    $$('[data-ev-filter]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    renderEvents();
  }));
  $('[data-event-list]').addEventListener('click', async (e) => {
    const id = e.target.closest('[data-edit-event],[data-dup-event],[data-del-event]');
    if (!id) return;
    const ev = events.find((x) => x.id === (id.dataset.editEvent || id.dataset.dupEvent || id.dataset.delEvent));
    if (!ev) return;
    if (id.dataset.editEvent) editEvent(ev);
    if (id.dataset.dupEvent) editEvent({ ...ev, id: undefined, title: ev.title + ' (copy)', published: false });
    if (id.dataset.delEvent && (await confirmDialog(`Delete “${ev.title}”? This can’t be undone.`))) {
      await fs.deleteDoc(fs.doc(db, 'events', ev.id));
      toast('Event deleted.');
    }
  });
}

// ---------------- Page text + banner ----------------
async function initContent() {
  const form = $('[data-content-form]');
  const [registry, snap] = await Promise.all([
    fetch(url('/assets/data/cms-fields.json')).then((r) => r.json()).catch(() => []),
    fs.getDoc(fs.doc(db, 'site', 'content')),
  ]);
  const data = snap.exists() ? snap.data() : {};
  const fields = data.fields || {};
  const a = data.announcement || {};
  form.active.checked = Boolean(a.active);
  form.text.value = a.text || '';
  form.linkText.value = a.linkText || '';
  form.linkUrl.value = a.linkUrl || '';

  const groups = {};
  registry.forEach((f) => { (groups[f.page] ||= []).push(f); });
  const pageName = (p) => ({ '/': 'Home page' }[p] || p.replace(/\//g, ' ').trim().replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) + ' page');
  $('[data-cms-fields]').innerHTML = Object.entries(groups).map(([page, list]) => `
    <fieldset class="admin-fieldset cms-group"><legend>${esc(pageName(page))}</legend>
      ${list.map((f) => {
        const id = 'cms-' + f.key.replace(/\W/g, '-');
        const long = f.default.length > 70;
        return `<div class="field"><label for="${id}">${esc(f.key.split('.').slice(1).join(' › '))}</label>
          ${long ? `<textarea class="textarea" id="${id}" data-key="${esc(f.key)}" rows="3" placeholder="${esc(f.default)}">${esc(fields[f.key] || '')}</textarea>`
                 : `<input class="input" id="${id}" data-key="${esc(f.key)}" placeholder="${esc(f.default)}" value="${esc(fields[f.key] || '')}">`}
          <p class="hint">Original: “${esc(f.default)}”</p></div>`;
      }).join('')}
    </fieldset>`).join('');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const st = $('[data-content-status]');
    const url = form.linkUrl.value.trim();
    if (url && !/^(https:\/\/|\/)/.test(url)) { st.textContent = 'Banner link must start with https:// or /'; form.linkUrl.focus(); return; }
    const newFields = {};
    $$('[data-key]', form).forEach((el) => { if (el.value.trim()) newFields[el.dataset.key] = el.value.trim(); });
    try {
      await fs.setDoc(fs.doc(db, 'site', 'content'), {
        fields: newFields,
        announcement: { active: form.active.checked, text: form.text.value.trim(), linkText: form.linkText.value.trim(), linkUrl: url },
        updatedAt: fs.serverTimestamp(),
      });
      st.textContent = 'Saved. Changes are live.';
      toast('Page text saved — it’s live.', '/');
    } catch (err) { st.textContent = 'Could not save: ' + err.message; }
  });
}

// ---------------- Team ----------------
let team = [];
const SEED_TEAM = [
  {
    "name": "Negus Vu",
    "role": "Executive Director",
    "chapter": "detroit",
    "order": 1,
    "photoUrl": "/assets/img/team-negus-vu-800.jpg",
    "bio": "Negus Vu, founder and president of Detroit Peoples Community, was once a high-school dropout. In his early twenties he suffered from the lack of job opportunities and exposure that led him down a narrow path. He now combats the same cultural deviance that plagued his development for years through community organizing centered on direct services and personal transformational leadership. Vu has a background in Biology from Wayne State University and owns and operates several small businesses."
  },
  {
    "name": "Jacqueline Robinson",
    "role": "Chief Operating Officer",
    "chapter": "detroit",
    "order": 2,
    "photoUrl": "/assets/img/team-jacqueline-robinson-800.jpg",
    "bio": "Jacqueline Robinson is a nonprofit executive, community advocate and public servant committed to advancing social and economic equity in historically underserved communities. As Chief Operating Officer of The Peoples Action (TPA), she oversees organizational operations, strategic planning, program development, grant administration and regulatory compliance.\n\nJacqueline has been instrumental in developing and implementing community-based initiatives addressing community violence, juvenile justice, housing instability, property tax foreclosure and barriers to accessing essential resources. Her work emphasizes sustainable solutions that address the systemic conditions contributing to poverty, violence and socioeconomic disparities.\n\nBeyond her leadership at TPA, Jacqueline serves as Vice Chair of the City of Detroit’s Property Tax Board of Review, representing District 1, and is a Michigan Certified Assessing Officer. Her experience in municipal government, nonprofit administration and community advocacy gives her a unique perspective on the intersection of public policy, institutional accountability and community needs.\n\nJacqueline earned her Bachelor of Social Work from Grand Valley State University, with a minor in Sociology. She brings a multidisciplinary approach to leadership, combining social work principles, data-driven decision-making, strategic resource management and organizational development.\n\nAt the core of her work is a commitment to challenging systemic inequities, strengthening community-based institutions, and ensuring that historically oppressed populations have access to the resources, opportunities and representation necessary to thrive."
  },
  {
    "name": "Arlisa Robinson, LMSW-C",
    "role": "Clinical Case Manager",
    "chapter": "detroit",
    "order": 3,
    "photoUrl": "",
    "bio": "Arlisa Robinson is a fully licensed clinical social worker with diverse experience across the juvenile justice system, outpatient therapy and case management. She earned her Bachelor of Arts in Psychology from the University of Michigan–Dearborn in 2018 and her Master of Social Work from Columbia University in 2023.\n\nThroughout her career, Arlisa has demonstrated a strong commitment to supporting individuals and communities through compassionate, client-centered services. Her professional experience has allowed her to work with diverse populations, address complex needs, and connect individuals with resources that promote stability, growth and overall well-being.\n\nArlisa serves as the Clinical Case Manager for The Peoples Action (TPA), where she continues to use her clinical expertise and passion for advocacy to support individuals and strengthen the communities she serves."
  },
  {
    "name": "Alexis Bruce",
    "role": "Program Manager",
    "chapter": "detroit",
    "order": 4,
    "photoUrl": "",
    "bio": "Alexis serves as Program Manager at The Peoples Action, bringing over 10 years of experience working alongside Detroit communities through education, nonprofit leadership and community engagement. A graduate of the University of Michigan–Dearborn, where she studied Urban Planning and African and African American Studies, she has dedicated her career to advancing opportunities and creating meaningful change for historically marginalized communities.\n\nThroughout her career, she has remained committed to restorative practices, community empowerment, and building relationships that foster equity, healing and lasting impact. Her work is grounded in the belief that meaningful change happens when communities are supported, heard and empowered to shape their own futures."
  },
  {
    "name": "Dominique Allen",
    "role": "CVI Outreach Worker",
    "chapter": "detroit",
    "order": 5,
    "photoUrl": "",
    "bio": "As a community activist and youth behavior specialist, Dominique is dedicated to reforming the very circumstances that once ensnared him. His experiences have shaped him into a visionary leader who advocates for gun violence prevention and youth empowerment in Detroit. He understands the weight of loss, having lost many friends to gun violence, and is committed to using his voice to inspire change and provide guidance to the younger generation."
  },
  {
    "name": "Shayla Howard",
    "role": "CVI Outreach Worker",
    "chapter": "detroit",
    "order": 6,
    "photoUrl": "",
    "bio": "Shayla Howard is an Outreach Worker with TPA, bringing both professional and lived experience to her work. Growing up in one of the city’s most violence-impacted neighborhoods and losing her older sister to gun violence have shaped her passion for making a difference. With a background in social services and working with at-risk youth, Shayla is committed to mentoring, empowering young people, and helping build safer, stronger communities."
  },
  {
    "name": "Jordan McCrimmons",
    "role": "CVI Street Outreach Worker",
    "chapter": "detroit",
    "order": 7,
    "photoUrl": "",
    "bio": "“Driven by a passion for serving others, I believe that real change starts with building trust, being present, and giving the next generation the guidance and support they need to succeed. My mission is simple: make an impact, change lives, and help build a stronger community.”"
  },
  {
    "name": "Kurteiz Thompson",
    "role": "CVI Street Outreach Worker",
    "chapter": "detroit",
    "order": 8,
    "photoUrl": "",
    "bio": "Kurteiz is a community leader dedicated to public safety, youth mentorship and violence prevention. A published author and Detroit native, he uses his lived experience to inspire change. After turning his life around from involvement in a major Detroit racketeering case as a former gang leader, he now serves with The Peoples Action as a Street Outreach Worker, helping youth move toward growth, accountability and long-term success."
  },
  {
    "name": "Diamante Baldwin",
    "role": "CVI Outreach Worker",
    "chapter": "detroit",
    "order": 9,
    "photoUrl": "",
    "bio": "Diamante Baldwin is a dedicated Community Outreach Worker with a passion for serving others, uplifting communities and creating positive change. He is committed to building meaningful relationships, mentoring individuals, and connecting community members with resources and opportunities that encourage personal growth and success. Through his work in community violence intervention, Diamante strives to be a positive influence, advocate for change, and help build safer, stronger communities."
  }
];

function renderTeam() {
  const by = (c) => team.filter((p) => p.chapter === c).sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  $('[data-team-list]').innerHTML = team.length
    ? CHAPTERS.map((c) => `<h2 class="kicker" style="margin-top:1rem">${esc(c.label)}</h2>` + (by(c.id).map((p) => `
      <article class="admin-row${p.visible === false ? ' is-draft' : ''}">
        <div class="row-with-thumb">${p.photoUrl ? `<img class="thumb" src="${esc(url(p.photoUrl))}" alt="">` : '<span class="thumb" aria-hidden="true"></span>'}
          <div><h3>${esc(p.name)} ${p.visible === false ? '<span class="pill">Hidden</span>' : ''}</h3><div class="meta"><span>${esc(p.role)}</span><span>Order ${esc(p.order ?? '–')}</span></div></div></div>
        <div class="actions"><button class="btn btn--sm" type="button" data-edit-person="${p.id}">Edit</button><button class="btn btn--sm btn--ghost" type="button" data-del-person="${p.id}">Remove<span class="visually-hidden"> ${esc(p.name)}</span></button></div>
      </article>`).join('') || '<p class="muted">Nobody listed — the site shows the original listing for this chapter.</p>')).join('')
    : '<p class="muted">No team members in the database yet. Use “Import current team” to start from the people already on the site.</p>';
}

function personForm(p = {}) {
  return `<header><h2 id="editor-title">${p.id ? 'Edit person' : 'Add person'}</h2><button class="close" type="button" data-close aria-label="Close"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" stroke="currentColor" stroke-width="2.6"/></svg></button></header>
  <div class="body"><form class="form" novalidate>
    <div class="form-row">
      <div class="field"><label for="tm-name">Name *</label><input class="input" id="tm-name" name="name" required maxlength="80" value="${esc(p.name)}"></div>
      <div class="field"><label for="tm-role">Role / title</label><input class="input" id="tm-role" name="role" maxlength="80" value="${esc(p.role)}"></div>
    </div>
    <div class="form-row">
      <div class="field"><label for="tm-chapter">Chapter</label><select class="select" id="tm-chapter" name="chapter">${CHAPTERS.map((c) => `<option value="${c.id}"${c.id === (p.chapter || 'detroit') ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}</select></div>
      <div class="field"><label for="tm-order">Display order</label><input class="input" id="tm-order" name="order" type="number" min="1" max="99" value="${esc(p.order ?? '')}"></div>
    </div>
    <div class="field">
      <span class="field-label" id="tm-photo-label">Photo</span>
      <div class="photo-pick">
        <div class="photo-preview" data-photo-preview>${p.photoUrl ? `<img src="${esc(url(p.photoUrl))}" alt="">` : '<span>No photo yet</span>'}</div>
        <div class="stack-sm">
          <input class="file-input" id="tm-file" type="file" accept="image/jpeg,image/png,image/webp" aria-describedby="tm-photo-hint" data-person-file>
          <label class="btn btn--sm" for="tm-file">${p.photoUrl ? 'Change photo' : 'Upload a photo'}</label>
          <button class="btn btn--sm btn--ghost" type="button" data-person-photo-remove${p.photoUrl ? '' : ' hidden'}>Remove photo</button>
          <p class="hint" id="tm-photo-hint">A clear head-and-shoulders photo works best. It’s cropped to a portrait shape automatically.</p>
        </div>
      </div>
      <input type="hidden" name="photoUrl" value="${esc(p.photoUrl)}">
    </div>
    <div class="field"><label for="tm-bio">Bio</label><textarea class="textarea" id="tm-bio" name="bio" maxlength="3000">${esc(p.bio)}</textarea></div>
    <label class="check"><input type="checkbox" name="visible"${p.visible === false ? '' : ' checked'}> Show on the website</label>
    <div class="form-status" data-tm-status role="alert" hidden></div>
    <div class="btn-row"><button class="btn btn--gold" type="submit">Save</button><button class="btn btn--ghost" type="button" data-close>Cancel</button></div>
  </form></div>`;
}


function editPerson(p) {
  const { form } = openEditor(personForm(p || {}), async (f, d) => {
    const status = $('[data-tm-status]', f);
    const fail = (m) => { status.textContent = m; status.className = 'form-status is-err'; status.hidden = false; };
    if (!f.name.value.trim()) return fail('Add a name.');
    const photoUrl = f.photoUrl.value.trim();
    try {
      if (photoUrl && !/^(https:\/\/|\/)/.test(photoUrl) && !isImageData(photoUrl)) return fail('That photo couldn’t be used. Try uploading it again.');
      const data = { name: f.name.value.trim(), role: f.role.value.trim(), chapter: f.chapter.value, order: Number(f.order.value) || 99, photoUrl, bio: f.bio.value.trim(), visible: f.visible.checked, updatedAt: fs.serverTimestamp() };
      if (p?.id) await fs.updateDoc(fs.doc(db, 'team', p.id), data);
      else await fs.addDoc(fs.collection(db, 'team'), data);
      d.close();
      toast('Saved — the staff list is updated.', '/about/#team');
    } catch (err) { fail('Could not save: ' + err.message); }
  });
  const preview = $('[data-photo-preview]', form);
  const removeBtn = $('[data-person-photo-remove]', form);
  const status = $('[data-tm-status]', form);
  $('[data-person-file]', form).addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    preview.innerHTML = '<span>Preparing photo…</span>';
    try {
      const data = await compressImage(file, { max: 900, aspect: 4 / 5, maxChars: 400000 });
      form.photoUrl.value = data;
      preview.innerHTML = `<img src="${data}" alt="">`;
      removeBtn.hidden = false;
      status.className = 'form-status is-ok'; status.textContent = 'Photo ready. Click Save to put it on the website.'; status.hidden = false;
    } catch (err) {
      preview.innerHTML = '<span>No photo</span>';
      status.className = 'form-status is-err'; status.textContent = err.message; status.hidden = false;
    }
    e.target.value = '';
  });
  removeBtn.addEventListener('click', () => {
    form.photoUrl.value = '';
    preview.innerHTML = '<span>No photo — initials will show</span>';
    removeBtn.hidden = true;
  });
}

function initTeam() {
  fs.onSnapshot(fs.collection(db, 'team'), (snap) => { team = snap.docs.map((d) => ({ id: d.id, ...d.data() })); renderTeam(); });
  $('[data-new-person]').addEventListener('click', () => editPerson(null));
  $('[data-import-team]').addEventListener('click', async () => {
    if (team.length && !(await confirmDialog('People are already in the database. Import the original team anyway (may create duplicates)?', 'Import'))) return;
    const batch = fs.writeBatch(db);
    SEED_TEAM.forEach((p) => batch.set(fs.doc(fs.collection(db, 'team')), { ...p, visible: true, updatedAt: fs.serverTimestamp() }));
    await batch.commit();
    toast('Original team imported.');
  });
  $('[data-team-list]').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-edit-person],[data-del-person]');
    if (!b) return;
    const p = team.find((x) => x.id === (b.dataset.editPerson || b.dataset.delPerson));
    if (b.dataset.editPerson) editPerson(p);
    if (b.dataset.delPerson && (await confirmDialog(`Remove ${p.name} from the website?`, 'Remove'))) {
      await fs.deleteDoc(fs.doc(db, 'team', p.id));
      toast('Removed.');
    }
  });
}

// ---------------- Photos ----------------
let galleries = [];
let photoPage = '/';
let photoDocs = [];
let unsubPhotos = null;
let queue = [];

function renderPhotoList() {
  const g = galleries.find((x) => x.page === photoPage);
  const hidden = new Set(photoDocs.filter((p) => p.builtin && p.hidden).map((p) => p.builtin));
  const uploads = photoDocs.filter((p) => isImageData(p.src)).sort((a, b) => (b.order || 0) - (a.order || 0));
  const up = uploads.map((p) => `<figure class="photo-card">
      <img src="${p.src}" alt="">
      <figcaption><span class="pill pill--gold">Your upload</span>
        <label class="visually-hidden" for="alt-${esc(p.id)}">Description</label>
        <input class="input input--sm" id="alt-${esc(p.id)}" value="${esc(p.alt)}" maxlength="300" data-alt-for="${esc(p.id)}">
        <div class="btn-row"><button class="btn btn--sm" type="button" data-alt-save="${esc(p.id)}">Save description</button>
        <button class="btn btn--sm btn--ghost" type="button" data-photo-del="${esc(p.id)}">Remove</button></div></figcaption></figure>`).join('');
  const orig = (g?.items || []).map((it) => {
    const off = hidden.has(it.src);
    return `<figure class="photo-card${off ? ' is-off' : ''}">
      <img src="${esc(url(it.thumb))}" alt="">
      <figcaption><span class="pill">${off ? 'Hidden' : 'Original'}</span><p>${esc(it.alt)}</p>
        <button class="btn btn--sm ${off ? '' : 'btn--ghost'}" type="button" data-builtin="${esc(it.src)}" data-on="${off ? '1' : '0'}">${off ? 'Show again' : 'Hide'}</button></figcaption></figure>`;
  }).join('');
  $('[data-photo-list]').innerHTML = up + orig || '<p class="muted">No photos in this gallery.</p>';
}

function watchPhotos() {
  unsubPhotos?.();
  $('[data-photo-list]').innerHTML = '<p class="muted">Loading…</p>';
  unsubPhotos = fs.onSnapshot(fs.query(fs.collection(db, 'photos'), fs.where('page', '==', photoPage)), (snap) => {
    photoDocs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderPhotoList();
  }, (err) => { $('[data-photo-list]').innerHTML = `<p class="form-status is-err">Couldn’t load photos: ${esc(err.message)}</p>`; });
}

function renderQueue() {
  $('[data-photo-queue]').innerHTML = queue.map((q, i) => `<figure class="photo-card">
    ${q.src ? `<img src="${q.src}" alt="">` : `<div class="photo-wait">${esc(q.error || 'Preparing…')}</div>`}
    <figcaption><label for="q-alt-${i}">Describe this photo *</label>
      <input class="input input--sm" id="q-alt-${i}" data-q-alt="${i}" maxlength="300" value="${esc(q.alt)}" placeholder="e.g. Volunteers cleaning up a lot on the east side">
      <button class="btn btn--sm btn--ghost" type="button" data-q-del="${i}">Remove<span class="visually-hidden"> photo ${i + 1}</span></button></figcaption></figure>`).join('');
  $('[data-photo-queue-actions]').hidden = !queue.length;
  $('[data-photo-save]').textContent = queue.length > 1 ? `Add ${queue.length} photos to website` : 'Add to website';
}

async function initPhotos() {
  galleries = await fetch(url('/assets/data/galleries.json')).then((r) => r.json()).catch(() => []);
  const sel = $('[data-photo-page]');
  sel.innerHTML = galleries.map((g) => `<option value="${esc(g.page)}">${esc(g.name)}</option>`).join('');
  photoPage = galleries[0]?.page || '/';
  const view = $('[data-photo-view]');
  const setView = () => { view.href = url(photoPage); };
  setView();
  sel.addEventListener('change', () => { photoPage = sel.value; setView(); watchPhotos(); });
  watchPhotos();

  $('[data-photo-files]').addEventListener('change', async (e) => {
    const files = [...e.target.files].slice(0, 12);
    e.target.value = '';
    const start = queue.length;
    files.forEach((f) => queue.push({ name: f.name, alt: '', src: '' }));
    renderQueue();
    for (let i = 0; i < files.length; i++) {
      try { queue[start + i].src = await compressImage(files[i]); }
      catch (err) { queue[start + i].error = err.message; }
      renderQueue();
    }
  });
  $('[data-photo-queue]').addEventListener('input', (e) => { const i = e.target.dataset.qAlt; if (i !== undefined) queue[i].alt = e.target.value; });
  $('[data-photo-queue]').addEventListener('click', (e) => { const b = e.target.closest('[data-q-del]'); if (b) { queue.splice(Number(b.dataset.qDel), 1); renderQueue(); } });
  $('[data-photo-clear]').addEventListener('click', () => { queue = []; renderQueue(); });
  $('[data-photo-save]').addEventListener('click', async (e) => {
    const ready = queue.filter((q) => q.src);
    const missing = queue.findIndex((q) => q.src && !q.alt.trim());
    if (!ready.length) return toast('Choose a photo first.');
    if (missing > -1) { toast('Add a short description for each photo.'); $(`[data-q-alt="${missing}"]`)?.focus(); return; }
    const btn = e.currentTarget; btn.disabled = true; btn.textContent = 'Uploading…';
    try {
      let n = Date.now();
      for (const q of ready) await fs.addDoc(fs.collection(db, 'photos'), { page: photoPage, src: q.src, alt: q.alt.trim(), order: n++, createdAt: fs.serverTimestamp() });
      queue = queue.filter((q) => !q.src);
      renderQueue();
      toast(ready.length > 1 ? `${ready.length} photos added — they’re live.` : 'Photo added — it’s live.', photoPage);
    } catch (err) { toast('Couldn’t upload: ' + err.message); }
    finally { btn.disabled = false; renderQueue(); }
  });
  $('[data-photo-list]').addEventListener('click', async (e) => {
    const del = e.target.closest('[data-photo-del]');
    const save = e.target.closest('[data-alt-save]');
    const bi = e.target.closest('[data-builtin]');
    if (del && (await confirmDialog('Remove this photo from the website? This can’t be undone.', 'Remove'))) {
      await fs.deleteDoc(fs.doc(db, 'photos', del.dataset.photoDel)); toast('Photo removed.');
    }
    if (save) {
      const v = $(`[data-alt-for="${save.dataset.altSave}"]`).value.trim();
      if (!v) return toast('Add a short description first.');
      await fs.updateDoc(fs.doc(db, 'photos', save.dataset.altSave), { alt: v, updatedAt: fs.serverTimestamp() }); toast('Description saved.');
    }
    if (bi) {
      const id = 'hide-' + (photoPage.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || 'home') + '-' + bi.dataset.builtin;
      if (bi.dataset.on === '1') { await fs.deleteDoc(fs.doc(db, 'photos', id)); toast('Photo is showing again.', photoPage); }
      else { await fs.setDoc(fs.doc(db, 'photos', id), { page: photoPage, builtin: bi.dataset.builtin, hidden: true, updatedAt: fs.serverTimestamp() }); toast('Photo hidden from the website.', photoPage); }
    }
  });
}

// ---------------- Inbox ----------------
let messages = [];
let msgFilter = 'new';
const TOPICS = {
  general: 'General', volunteer: 'Volunteer', 'volunteer-atb': 'Volunteer · Adopt The Block', 'volunteer-athletics': 'Volunteer · CVI Athletics',
  'volunteer-community': 'Volunteer · Tuesday in the Community', 'volunteer-events': 'Volunteer · Community events',
  'cvi-referral': 'CVI referral', 'mentoring-school': 'School mentoring', athletics: 'CVI Athletics', 'adopt-the-block': 'Adopt The Block',
  community: 'Tuesday in the Community', partnership: 'Partnership', donation: 'Donations', media: 'Media',
  // older topics from the previous site
  'block-club': 'Block club', 'property-tax': 'Property tax help', entrepreneur: 'Entrepreneur workshop', resources: 'Resources', army: 'Peoples Army', politics: 'Peoples Politics', houston: 'Houston',
};
function renderInbox() {
  const list = messages.filter((m) => msgFilter === 'all' || (m.status || 'new') === msgFilter);
  const unread = messages.filter((m) => (m.status || 'new') === 'new').length;
  const badge = $('[data-inbox-count]');
  badge.textContent = unread; badge.hidden = !unread;
  $('[data-msg-list]').innerHTML = list.length
    ? list.map((m) => {
        const when = m.createdAt?.toDate ? m.createdAt.toDate().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : '';
        const subject = encodeURIComponent('Re: your message to The Peoples Action');
        return `<article class="admin-row">
          <div><h3>${esc(m.name)} <span class="pill pill--gold">${esc(TOPICS[m.topic] || m.topic)}</span></h3>
            <div class="meta"><a href="mailto:${esc(m.email)}?subject=${subject}">${esc(m.email)}</a>${m.phone ? `<a href="tel:${esc(m.phone)}">${esc(m.phone)}</a>` : ''}<span>${esc(when)}</span></div></div>
          <div class="actions">
            ${(m.status || 'new') === 'new' ? `<button class="btn btn--sm" type="button" data-handle="${m.id}">Mark handled</button>` : `<button class="btn btn--sm btn--ghost" type="button" data-unhandle="${m.id}">Mark new</button>`}
            <button class="btn btn--sm btn--ghost" type="button" data-del-msg="${m.id}">Delete<span class="visually-hidden"> message from ${esc(m.name)}</span></button>
          </div>
          <p class="msg">${esc(m.message)}</p>
        </article>`;
      }).join('')
    : `<p class="muted">No ${msgFilter === 'all' ? '' : msgFilter + ' '}messages.</p>`;
}
function initInbox() {
  fs.onSnapshot(fs.query(fs.collection(db, 'messages'), fs.orderBy('createdAt', 'desc')), (snap) => {
    messages = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderInbox();
  });
  $$('[data-msg-filter]').forEach((b) => b.addEventListener('click', () => {
    msgFilter = b.dataset.msgFilter;
    $$('[data-msg-filter]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    renderInbox();
  }));
  $('[data-msg-list]').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-handle],[data-unhandle],[data-del-msg]');
    if (!b) return;
    if (b.dataset.handle) await fs.updateDoc(fs.doc(db, 'messages', b.dataset.handle), { status: 'handled' });
    if (b.dataset.unhandle) await fs.updateDoc(fs.doc(db, 'messages', b.dataset.unhandle), { status: 'new' });
    if (b.dataset.delMsg && (await confirmDialog('Delete this message permanently?'))) await fs.deleteDoc(fs.doc(db, 'messages', b.dataset.delMsg));
  });
  $('[data-export]').addEventListener('click', () => {
    const cols = ['createdAt', 'name', 'email', 'phone', 'topic', 'status', 'message'];
    const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = messages.map((m) => cols.map((c) => cell(c === 'createdAt' && m.createdAt?.toDate ? m.createdAt.toDate().toISOString() : m[c])).join(','));
    const url = URL.createObjectURL(new Blob([[cols.join(','), ...rows].join('\n')], { type: 'text/csv' }));
    Object.assign(document.createElement('a'), { href: url, download: `tpa-messages-${dateVal(new Date())}.csv` }).click();
  });
}

// ---------------- Admins ----------------
function initAdmins() {
  fs.onSnapshot(fs.collection(db, 'admins'), (snap) => {
    $('[data-admin-list]').innerHTML = snap.docs.map((d) => `<article class="admin-row"><div><h3>${esc(d.data().email || '(no email noted)')}</h3><div class="meta"><span>UID ${esc(d.id)}</span></div></div>
      <div class="actions">${d.id === auth.currentUser.uid ? '<span class="pill">You</span>' : `<button class="btn btn--sm btn--ghost" type="button" data-del-admin="${esc(d.id)}">Remove</button>`}</div></article>`).join('');
  });
  $('[data-admin-form]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const uid = f.uid.value.trim();
    if (!/^[\w-]{10,128}$/.test(uid)) { toast('That doesn’t look like a Firebase user UID.'); f.uid.focus(); return; }
    await fs.setDoc(fs.doc(db, 'admins', uid), { email: f.email.value.trim(), addedBy: auth.currentUser.email, addedAt: fs.serverTimestamp() });
    f.reset();
    toast('Admin added.');
  });
  $('[data-admin-list]').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-del-admin]');
    if (b && (await confirmDialog('Remove this person’s admin access?', 'Remove'))) await fs.deleteDoc(fs.doc(db, 'admins', b.dataset.delAdmin));
  });
}

boot().catch((err) => {
  show('login');
  const st = $('[data-login-status]');
  st.className = 'form-status is-err';
  st.textContent = 'The staff portal could not connect: ' + err.message;
  st.hidden = false;
});
