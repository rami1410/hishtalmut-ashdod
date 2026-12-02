// UI rendering: hero, rows, search grid, details modal, toasts.
// All user data is inserted via textContent / DOM APIs (never raw innerHTML).
import { CATEGORIES } from './config.js';
import { getCurrentUid, deleteProject, isAdmin } from './db.js';
import { openUploadModal } from './upload.js';

const $ = (id) => document.getElementById(id);

// ---- State ----
let allProjects = [];
let query = '';
// Active filters: subject (= category / תחום דעת), topic, age
const filters = { category: '', topic: '', age: '' };
let lastFocus = null;

// ---- Helpers ----

/** Create an element with optional class and text. */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

/** Return the URL only if it is http(s); otherwise ''. */
export function safeUrl(u) {
  if (typeof u !== 'string') return '';
  const s = u.trim();
  try {
    const p = new URL(s);
    return p.protocol === 'http:' || p.protocol === 'https:' ? p.href : '';
  } catch { return ''; }
}

/** Cover may be http(s) or an image data URL. */
function safeCover(u) {
  if (typeof u !== 'string') return '';
  const s = u.trim();
  if (/^data:image\/(png|jpe?g|gif|webp|avif|bmp)[;,]/i.test(s)) return s;
  return safeUrl(s);
}

function hash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Deterministic gradient from title. */
function gradientFor(title) {
  const h = hash(title || '');
  const h2 = (h + 40 + (h % 60)) % 360;
  return `linear-gradient(135deg, hsl(${h % 360} 60% 38%), hsl(${h2} 65% 22%))`;
}

function categoryOf(p) {
  return p.category && String(p.category).trim() ? String(p.category).trim() : 'אחר';
}

function formatDate(ms) {
  if (!ms || isNaN(ms)) return '';
  return new Date(ms).toLocaleDateString('he-IL', { year: 'numeric', month: 'long', day: 'numeric' });
}

/** Extract an 11-char YouTube id from youtu.be, watch?v=, shorts/, embed/. */
function youtubeId(url) {
  const s = safeUrl(url);
  if (!s) return '';
  const u = new URL(s);
  const host = u.hostname.replace(/^(www|m)\./, '');
  let id = '';
  if (host === 'youtu.be') id = u.pathname.split('/')[1] || '';
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v') || '';
    else {
      const m = u.pathname.match(/^\/(shorts|embed|live|v)\/([^/?]+)/);
      if (m) id = m[2];
    }
  }
  return /^[\w-]{11}$/.test(id) ? id : '';
}

/** Primary outbound link for a project (link, else video). */
function primaryLink(p) { return safeUrl(p.link) || safeUrl(p.videoUrl); }

/** Admin can edit anything; others only their own projects. */
export function canEdit(p) {
  return isAdmin() || !!(p.ownerUid && p.ownerUid === getCurrentUid());
}

// ---- Toast ----
export function showToast(message, type = 'info') {
  const box = $('toast-container');
  if (!box) return;
  const t = el('div', 'toast' + (type === 'error' ? ' error' : ''), message);
  box.appendChild(t);
  setTimeout(() => t.remove(), 4000);
}

// ---- Cards ----
function makeCard(p) {
  const card = el('button', 'card');
  card.type = 'button';
  card.setAttribute('aria-label', p.title || 'פרויקט');
  const cover = safeCover(p.coverImage);
  if (cover) {
    const img = el('img', 'card-img');
    img.src = cover; img.alt = ''; img.loading = 'lazy';
    img.addEventListener('error', () => img.replaceWith(makePlaceholder(p)));
    card.appendChild(img);
  } else {
    card.appendChild(makePlaceholder(p));
  }
  const ov = el('div', 'card-overlay');
  ov.appendChild(el('strong', '', p.title || ''));
  const by = [p.teacher, p.institution].filter(Boolean).join(' · ');
  if (by) ov.appendChild(el('span', '', by));
  card.appendChild(ov);
  card.addEventListener('click', () => openDetails(p));
  return card;
}

function makePlaceholder(p) {
  const ph = el('div', 'card-ph', p.title || '');
  ph.style.background = gradientFor(p.title);
  return ph;
}

// ---- Hero ----
function renderHero(projects) {
  const hero = $('hero');
  hero.replaceChildren();
  if (!projects.length) { hero.classList.add('hidden'); return; }
  hero.classList.remove('hidden');
  // projects are newest first; prefer newest with a usable cover
  const p = projects.find((x) => safeCover(x.coverImage)) || projects[0];
  const cover = safeCover(p.coverImage);
  if (cover) {
    const bg = el('img', 'hero-bg'); bg.src = cover; bg.alt = '';
    hero.appendChild(bg);
  } else {
    hero.style.background = gradientFor(p.title);
  }
  const c = el('div', 'hero-content');
  c.appendChild(el('h1', 'hero-title', p.title || ''));
  if (p.teacher) c.appendChild(el('p', 'hero-teacher', p.teacher));
  if (p.description) c.appendChild(el('p', 'hero-desc', p.description));
  const btns = el('div', 'hero-buttons');
  const more = el('button', 'btn btn-secondary', 'פרטים'); more.type = 'button';
  more.addEventListener('click', () => openDetails(p));
  btns.appendChild(more);
  const href = primaryLink(p);
  if (href) {
    const go = el('a', 'btn btn-primary', 'לפרויקט');
    go.href = href; go.target = '_blank'; go.rel = 'noopener';
    btns.appendChild(go);
  }
  c.appendChild(btns);
  hero.appendChild(c);
}

// ---- Rows ----
function makeRow(title, projects) {
  const row = el('section', 'row');
  row.appendChild(el('h2', 'row-title', title));
  const wrap = el('div', 'row-wrap');
  const track = el('div', 'row-track');
  projects.forEach((p) => track.appendChild(makeCard(p)));
  const mk = (cls, label, dir) => {
    const b = el('button', 'row-arrow ' + cls, label);
    b.type = 'button'; b.setAttribute('aria-label', cls === 'next' ? 'הבא' : 'הקודם');
    // RTL: scrollLeft goes negative, so "next" scrolls by a negative amount
    b.addEventListener('click', () => track.scrollBy({ left: dir * track.clientWidth * 0.8, behavior: 'smooth' }));
    return b;
  };
  wrap.append(mk('prev', '›', 1), track, mk('next', '‹', -1));
  row.appendChild(wrap);
  return row;
}

function renderRows(projects) {
  const rows = $('rows');
  rows.replaceChildren();
  rows.appendChild(makeRow('נוספו לאחרונה', projects.slice(0, 12)));
  const groups = new Map();
  projects.forEach((p) => {
    const c = categoryOf(p);
    if (!groups.has(c)) groups.set(c, []);
    groups.get(c).push(p);
  });
  // known categories in config order, then any unknown ones (grouped as-is), "אחר" last
  const known = CATEGORIES.filter((c) => groups.has(c));
  const extra = [...groups.keys()].filter((c) => !CATEGORIES.includes(c) && c !== 'אחר');
  const order = [...known.filter((c) => c !== 'אחר'), ...extra];
  if (groups.has('אחר')) order.push('אחר');
  order.forEach((c) => rows.appendChild(makeRow(c, groups.get(c))));
}

// ---- Search ----
function matches(p, q) {
  const hay = [p.title, p.description, p.teacher, p.institution, p.category, p.topic, p.age].filter(Boolean).join(' ').toLowerCase();
  return hay.includes(q);
}

function passesFilters(p) {
  if (filters.category && categoryOf(p) !== filters.category) return false;
  if (filters.topic && (p.topic || '').trim() !== filters.topic) return false;
  if (filters.age && (p.age || '').trim() !== filters.age) return false;
  return true;
}

function filtersActive() { return !!(filters.category || filters.topic || filters.age); }

// ---- Filter bar ----
const FILTER_DEFS = [
  { key: 'category', all: 'כל תחומי הדעת', label: 'תחום דעת', get: categoryOf },
  { key: 'topic', all: 'כל הנושאים', label: 'נושא', get: (p) => (p.topic || '').trim() },
  { key: 'age', all: 'כל הגילאים', label: 'גיל', get: (p) => (p.age || '').trim() },
];

function renderFilters() {
  const bar = $('filters');
  if (!bar) return;
  bar.replaceChildren();
  FILTER_DEFS.forEach((d) => {
    const values = [...new Set(allProjects.map(d.get).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'he'));
    if (filters[d.key] && !values.includes(filters[d.key])) values.push(filters[d.key]);
    const sel = el('select', 'filter-select' + (filters[d.key] ? ' active' : ''));
    sel.setAttribute('aria-label', d.label);
    const all = el('option', '', d.all); all.value = '';
    sel.appendChild(all);
    values.forEach((v) => { const o = el('option', '', v); o.value = v; sel.appendChild(o); });
    sel.value = filters[d.key];
    sel.disabled = !values.length;
    sel.addEventListener('change', () => { filters[d.key] = sel.value; render(); });
    bar.appendChild(sel);
  });
  if (filtersActive()) {
    const clr = el('button', 'filter-clear', 'ניקוי סינון ✕'); clr.type = 'button';
    clr.addEventListener('click', () => { filters.category = filters.topic = filters.age = ''; render(); });
    bar.appendChild(clr);
  }
}

function renderResults(list) {
  const box = $('search-results');
  box.replaceChildren();
  if (!list.length) {
    box.appendChild(el('p', 'no-results', 'לא נמצאו פרויקטים'));
    return;
  }
  box.appendChild(el('h2', '', `${query ? 'תוצאות חיפוש' : 'תוצאות סינון'} (${list.length})`));
  const grid = el('div', 'grid');
  list.forEach((p) => grid.appendChild(makeCard(p)));
  box.appendChild(grid);
}

// ---- Main render ----
export function renderApp(projects) {
  allProjects = Array.isArray(projects) ? projects.filter((p) => p && p.title !== undefined) : [];
  render();
}

/** Update the search query and re-render. */
export function setSearchQuery(q) {
  query = (q || '').trim().toLowerCase();
  render();
}

function render() {
  const hero = $('hero'), rows = $('rows'), results = $('search-results'), empty = $('empty-state');
  results.classList.add('hidden'); rows.classList.add('hidden'); empty.classList.add('hidden');
  const bar = $('filters');
  bar.classList.toggle('hidden', !allProjects.length);
  renderFilters();

  if (!allProjects.length) {
    hero.classList.add('hidden');
    empty.replaceChildren(
      el('h2', '', 'עדיין אין פרויקטים'),
      el('p', '', 'היו הראשונים להעלות פרויקט ולשתף עם שאר המורים בהשתלמות!')
    );
    const b = el('button', 'btn btn-primary', '+ העלאת פרויקט'); b.type = 'button';
    b.addEventListener('click', () => openUploadModal());
    empty.appendChild(b);
    empty.classList.remove('hidden');
    return;
  }

  const filtering = !!query || filtersActive();
  bar.classList.toggle('filters-top', filtering);
  if (filtering) {
    hero.classList.add('hidden');
    renderResults(allProjects.filter((p) => passesFilters(p) && (!query || matches(p, query))));
    results.classList.remove('hidden');
  } else {
    renderHero(allProjects);
    renderRows(allProjects);
    rows.classList.remove('hidden');
  }
}

// ---- Details modal ----
export function closeDetails() {
  const m = $('details-modal');
  if (m.classList.contains('hidden')) return;
  m.replaceChildren(); // removing the iframe stops playback
  m.classList.add('hidden');
  m.setAttribute('aria-hidden', 'true');
  if (!document.querySelector('.modal:not(.hidden)')) document.body.classList.remove('modal-open');
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
}

export function openDetails(p) {
  const m = $('details-modal');
  lastFocus = document.activeElement;
  m.replaceChildren();

  const backdrop = el('div', 'modal-backdrop');
  backdrop.addEventListener('click', closeDetails);
  const content = el('div', 'modal-content');
  content.setAttribute('role', 'dialog');
  content.setAttribute('aria-modal', 'true');
  content.setAttribute('aria-label', p.title || 'פרויקט');

  const close = el('button', 'modal-close', '×');
  close.type = 'button'; close.setAttribute('aria-label', 'סגירה');
  close.addEventListener('click', closeDetails);
  content.appendChild(close);

  // Cover (or the video if it's YouTube, shown below instead)
  const cover = safeCover(p.coverImage);
  if (cover) {
    const img = el('img', 'd-cover'); img.src = cover; img.alt = p.title || '';
    content.appendChild(img);
  } else {
    const ph = el('div', 'd-cover ph', p.title || '');
    ph.style.background = gradientFor(p.title);
    content.appendChild(ph);
  }

  const body = el('div', 'd-body');
  body.appendChild(el('h2', 'd-title', p.title || ''));

  const meta = el('div', 'd-meta');
  if (p.teacher) meta.appendChild(el('span', '', p.teacher));
  if (p.institution) meta.appendChild(el('span', '', p.institution));
  meta.appendChild(el('span', 'chip', categoryOf(p)));
  if (p.topic) meta.appendChild(el('span', 'chip', p.topic));
  if (p.age) meta.appendChild(el('span', 'chip', p.age));
  const date = formatDate(p.createdAt);
  if (date) meta.appendChild(el('span', '', date));
  body.appendChild(meta);

  if (p.description) body.appendChild(el('p', 'd-desc', p.description));

  // Video
  const vUrl = safeUrl(p.videoUrl);
  const yid = youtubeId(p.videoUrl);
  if (yid) {
    const box = el('div', 'd-video');
    const f = document.createElement('iframe');
    f.src = `https://www.youtube-nocookie.com/embed/${yid}`;
    f.title = 'סרטון הפרויקט';
    f.allow = 'accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen';
    f.allowFullscreen = true;
    f.referrerPolicy = 'strict-origin-when-cross-origin';
    box.appendChild(f);
    body.appendChild(box);
  }

  // Action buttons
  const actions = el('div', 'd-actions');
  const lUrl = safeUrl(p.link);
  const addLink = (href, label, cls) => {
    const a = el('a', 'btn ' + cls, label);
    a.href = href; a.target = '_blank'; a.rel = 'noopener';
    actions.appendChild(a);
  };
  if (lUrl) addLink(lUrl, 'לפרויקט', 'btn-primary');
  if (vUrl && !yid) addLink(vUrl, 'צפייה בסרטון', 'btn-secondary');

  if (canEdit(p)) {
    const edit = el('button', 'btn btn-secondary', 'עריכה'); edit.type = 'button';
    edit.addEventListener('click', () => { closeDetails(); openUploadModal(p); });
    const del = el('button', 'btn btn-danger', 'מחיקה'); del.type = 'button';
    del.addEventListener('click', async () => {
      if (!confirm('למחוק את הפרויקט? לא ניתן לשחזר פעולה זו.')) return;
      try {
        await deleteProject(p.id);
        closeDetails();
        showToast('הפרויקט נמחק');
      } catch (err) {
        console.error(err);
        showToast('מחיקת הפרויקט נכשלה', 'error');
      }
    });
    actions.append(edit);
    if (isAdmin()) actions.append(del); // only the admin may delete
  }
  if (actions.childNodes.length) body.appendChild(actions);

  // Files
  const files = (Array.isArray(p.files) ? p.files : []).filter((f) => f && safeUrl(f.url));
  if (files.length) {
    const box = el('div', 'd-files');
    box.appendChild(el('h3', '', 'קבצים'));
    const ul = el('ul');
    files.forEach((f) => {
      const li = el('li');
      const a = el('a', '', f.name || 'קובץ');
      a.href = safeUrl(f.url); a.target = '_blank'; a.rel = 'noopener';
      li.appendChild(a); ul.appendChild(li);
    });
    box.appendChild(ul);
    body.appendChild(box);
  }

  content.appendChild(body);
  m.append(backdrop, content);
  m.classList.remove('hidden');
  m.setAttribute('aria-hidden', 'false');
  document.body.classList.add('modal-open');
  m.scrollTop = 0;
  close.focus();
}

// Close details on Escape
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeDetails();
});
