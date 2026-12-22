// Data layer shared by the public site and the admin portal.
// Firestore when configured; static JSON fallback otherwise.
import { FIREBASE_CONFIG, FIREBASE_SDK } from './config.js';
import { url } from './base.js';

let fb = null; // { app, db, fs, auth?, authMod? }

export const isLive = () => Boolean(FIREBASE_CONFIG);

export async function firebase() {
  if (!FIREBASE_CONFIG) return null;
  if (fb) return fb;
  const [{ initializeApp }, fs] = await Promise.all([
    import(`${FIREBASE_SDK}/firebase-app.js`),
    import(`${FIREBASE_SDK}/firebase-firestore.js`),
  ]);
  const app = initializeApp(FIREBASE_CONFIG);
  fb = { app, fs, db: fs.getFirestore(app) };
  return fb;
}

// ---------- Normalizers ----------
const toDate = (v) => {
  if (!v) return null;
  if (v instanceof Date) return v;
  if (typeof v.toDate === 'function') return v.toDate();
  if (typeof v === 'object' && 'seconds' in v) return new Date(v.seconds * 1000);
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

export function normalizeEvent(raw, id) {
  const start = toDate(raw.start);
  return {
    id: id || raw.id || '',
    title: String(raw.title || 'Untitled event'),
    description: String(raw.description || ''),
    start,
    end: toDate(raw.end),
    allDay: Boolean(raw.allDay),
    location: String(raw.location || ''),
    address: String(raw.address || ''),
    category: String(raw.category || 'community'),
    chapter: String(raw.chapter || 'detroit'),
    link: String(raw.link || ''),
    linkLabel: String(raw.linkLabel || ''),
    published: raw.published !== false,
    timeNote: String(raw.timeNote || ''),
    recurring: Boolean(raw.recurring),
  };
}

// QA hook: tests can inject fixtures with window.__TPA_DATA = { events: [...], content: {...} }
const override = () => (typeof window !== 'undefined' && window.__TPA_DATA) || null;

async function staticJson(path, fallback) {
  try {
    const r = await fetch(url(path), { cache: 'no-cache' });
    if (!r.ok) return fallback;
    return await r.json();
  } catch {
    return fallback;
  }
}

// ---------- Recurring program schedule ----------
// Weekly sessions (CVI Fellowship, Tuesday in the Community) live in a static file and are
// expanded into dated occurrences, so they appear on the calendar with or without Firebase.
// Major holidays with no CVI Fellowship (TPA, Dec 2026). A date that falls on a weekend is observed on the nearest weekday.
export function majorHolidays(year) {
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const nth = (m, wd, n) => { const d = new Date(year, m, 1); d.setDate(1 + ((wd - d.getDay() + 7) % 7) + (n - 1) * 7); return d; };
  const last = (m, wd) => { const d = new Date(year, m + 1, 0); d.setDate(d.getDate() - ((d.getDay() - wd + 7) % 7)); return d; };
  const fixed = (m, day) => { const d = new Date(year, m, day); if (d.getDay() === 6) d.setDate(day - 1); if (d.getDay() === 0) d.setDate(day + 1); return d; };
  const thanks = nth(10, 4, 4); const blackFri = new Date(year, 10, thanks.getDate() + 1);
  return new Set([fixed(0, 1), nth(0, 1, 3), last(4, 1), fixed(5, 19), fixed(6, 4), nth(8, 1, 1), thanks, blackFri,
    new Date(year, 11, 24), fixed(11, 25), new Date(year, 11, 31)].map(iso));
}

let recurringCache = null;
export async function loadRecurring(now = new Date()) {
  if (!recurringCache) recurringCache = await staticJson('/assets/data/recurring.json', []);
  const from = new Date(now.getFullYear(), now.getMonth() - 2, 1);
  const to = new Date(now.getFullYear(), now.getMonth() + 13, 0);
  const out = [];
  for (const r of recurringCache) {
    const [sh, sm] = String(r.startTime || '00:00').split(':').map(Number);
    const [eh, em] = String(r.endTime || '').split(':').map(Number);
    for (let d = new Date(from); d <= to; d.setDate(d.getDate() + 1)) {
      if (!(r.weekdays || []).includes(d.getDay())) continue;
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if ((r.skipDates || []).includes(iso)) continue;
      if (r.skipHolidays && majorHolidays(d.getFullYear()).has(iso)) continue;
      const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), r.allDay ? 0 : sh, r.allDay ? 0 : sm);
      const end = r.allDay || Number.isNaN(eh) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate(), eh, em);
      const key = `${start.getFullYear()}-${start.getMonth() + 1}-${start.getDate()}`;
      out.push({ ...normalizeEvent({ ...r, start, end, recurring: true }, `${r.id}-${key}`), series: r.id });
    }
  }
  return out;
}
const withRecurring = async (list) => [...list, ...(await loadRecurring().catch(() => []))];

// ---------- Events ----------
export async function loadEvents() {
  const o = override();
  if (o?.events) return o.events.map((e) => normalizeEvent(e)).filter((e) => e.start && e.published);
  const f = await firebase();
  if (!f) {
    const list = await staticJson('/assets/data/events.json', []);
    return list.map((e) => normalizeEvent(e)).filter((e) => e.start && e.published);
  }
  const { collection, query, where, getDocs } = f.fs;
  const snap = await getDocs(query(collection(f.db, 'events'), where('published', '==', true)));
  return snap.docs.map((d) => normalizeEvent(d.data(), d.id)).filter((e) => e.start);
}

// Live updates: calls cb(events) now and whenever staff publish a change.
export async function watchEvents(cb) {
  const o = override();
  const f = !o && (await firebase());
  if (!f) {
    cb(await withRecurring(await loadEvents()));
    return () => {};
  }
  const { collection, query, where, onSnapshot } = f.fs;
  return onSnapshot(
    query(collection(f.db, 'events'), where('published', '==', true)),
    async (snap) => cb(await withRecurring(snap.docs.map((d) => normalizeEvent(d.data(), d.id)).filter((e) => e.start))),
    async () => cb(await withRecurring(await staticJson('/assets/data/events.json', []).then((l) => l.map((e) => normalizeEvent(e)))))
  );
}

// ---------- Site content (editable text + announcement) ----------
export async function loadContent() {
  const o = override();
  if (o?.content) return o.content;
  const f = await firebase();
  if (!f) return staticJson('/assets/data/content.json', { fields: {}, announcement: { active: false } });
  try {
    const { doc, getDoc } = f.fs;
    const s = await getDoc(doc(f.db, 'site', 'content'));
    return s.exists() ? s.data() : { fields: {}, announcement: { active: false } };
  } catch {
    return { fields: {}, announcement: { active: false } };
  }
}

// ---------- Team ----------
export async function loadTeam(chapter) {
  const f = await firebase();
  if (!f) return null; // pages keep their built-in team markup
  try {
    const { collection, getDocs, query, where } = f.fs;
    const snap = await getDocs(query(collection(f.db, 'team'), where('chapter', '==', chapter)));
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((p) => p.visible !== false);
    return list.length ? list.sort((a, b) => (a.order ?? 99) - (b.order ?? 99)) : null;
  } catch {
    return null;
  }
}

// ---------- Gallery photos uploaded in the staff portal ----------
// photos/{id}: { page, src: data:image/… (uploaded), alt, order } or { page, builtin, hidden: true }
export const isImageData = (v) => typeof v === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v);
export async function loadPhotos(page) {
  const o = override();
  if (o?.photos) return o.photos.filter((p) => p.page === page);
  const f = await firebase();
  if (!f) return [];
  try {
    const { collection, getDocs, query, where } = f.fs;
    const snap = await getDocs(query(collection(f.db, 'photos'), where('page', '==', page)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch {
    return [];
  }
}

// ---------- Contact / volunteer messages ----------
export async function submitMessage(data) {
  const f = await firebase();
  if (!f) return { ok: false, reason: 'offline' };
  const { collection, addDoc, serverTimestamp } = f.fs;
  await addDoc(collection(f.db, 'messages'), { ...data, status: 'new', createdAt: serverTimestamp() });
  return { ok: true };
}
