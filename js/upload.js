// Upload / edit project modal.
import { CATEGORIES, AGES } from './config.js';
import { addProject, updateProject, getCachedProjects } from './db.js';

const TEACHER_KEY = 'ashdod_teacher_name';
const INSTITUTION_KEY = 'ashdod_institution';
const MAX_BYTES = 300 * 1024;

// ---------- Image compression ----------
function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('לא ניתן לקרוא את התמונה')); };
    img.src = url;
  });
}

function dataUrlBytes(s) {
  return Math.floor((s.length - s.indexOf(',') - 1) * 3 / 4);
}

// Resize to max width 800px, JPEG 0.7; retry smaller if > 300KB
export async function compressImage(file) {
  const img = await loadImage(file);
  let maxW = 800, quality = 0.7, out = '';
  for (let i = 0; i < 6; i++) {
    const scale = Math.min(1, maxW / img.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // JPEG has no alpha
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    out = canvas.toDataURL('image/jpeg', quality);
    if (dataUrlBytes(out) <= MAX_BYTES) break;
    quality = Math.max(0.3, quality - 0.1);
    maxW = Math.round(maxW * 0.8);
  }
  return out;
}

// ---------- Helpers ----------
function el(tag, props = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k in n) n[k] = v;
    else n.setAttribute(k, v);
  }
  children.forEach(c => c && n.append(c));
  return n;
}

// Returns normalized URL, '' for empty, or null if invalid
function normalizeUrl(v) {
  v = (v || '').trim();
  if (!v) return '';
  if (/^https?:\/\//i.test(v)) {
    try { new URL(v); return v; } catch (e) { return null; }
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(v) && !/^[^\s/]+\.[^\s/]+(:\d+)?(\/|$)/.test(v)) return null; // other scheme
  const withScheme = 'https://' + v.replace(/^\/\/+/, '');
  try {
    const u = new URL(withScheme);
    return u.hostname.includes('.') ? withScheme : null;
  } catch (e) { return null; }
}

// Input with autocomplete suggestions (existing values) – user may still type anything
function suggestInput(id, value, suggestions, maxLength = 80, placeholder = '') {
  const listId = id + '-list';
  const input = el('input', { type: 'text', id, maxLength, value: value || '', placeholder, autocomplete: 'off' });
  input.setAttribute('list', listId);
  const dl = el('datalist', { id: listId });
  const seen = new Set();
  suggestions.forEach(v => {
    const t = (v || '').trim();
    if (t && !seen.has(t)) { seen.add(t); dl.append(el('option', { value: t })); }
  });
  return { input, dl };
}

function existingValues(key) {
  return getCachedProjects().map(x => x[key]).filter(Boolean);
}

let escHandler = null;

function closeModal(root) {
  root.classList.add('hidden');
  root.setAttribute('aria-hidden', 'true');
  root.replaceChildren();
  if (escHandler) { document.removeEventListener('keydown', escHandler); escHandler = null; }
}

// ---------- Modal ----------
export function openUploadModal(existingProject) {
  const root = document.getElementById('upload-modal');
  if (!root) return;
  const editing = !!(existingProject && existingProject.id);
  const p = existingProject || {};
  let coverData = p.coverImage || '';

  root.replaceChildren();

  // Fields
  const titleIn = el('input', { type: 'text', id: 'up-title', maxLength: 120, required: true, value: p.title || '' });
  let teacherInit = p.teacher || '';
  if (!editing) { try { teacherInit = localStorage.getItem(TEACHER_KEY) || ''; } catch (e) {} }
  const teacher = suggestInput('up-teacher', teacherInit, existingValues('teacher'), 80);
  const teacherIn = teacher.input;
  let instInit = p.institution || '';
  if (!editing) { try { instInit = localStorage.getItem(INSTITUTION_KEY) || ''; } catch (e) {} }
  const inst = suggestInput('up-institution', instInit, existingValues('institution'), 100, 'למשל: בית ספר אלונים');
  const topic = suggestInput('up-topic', p.topic, existingValues('topic'), 80, 'למשל: חשמל, שברים, מים');
  const age = suggestInput('up-age', p.age, [...AGES, ...existingValues('age')], 40, 'בחרו או הקלידו');
  const catSel = el('select', { id: 'up-category' });
  // Built-in categories + any custom ones teachers already added
  const NEW_CAT = '__new__';
  const known = [...CATEGORIES];
  [...getCachedProjects().map(x => x.category), p.category].forEach(c => {
    const t = (c || '').trim();
    if (t && !known.includes(t)) known.push(t);
  });
  catSel.append(el('option', { value: '', text: 'בחרו תחום דעת' }));
  known.forEach(c => catSel.append(el('option', { value: c, text: c })));
  catSel.append(el('option', { value: NEW_CAT, text: '+ תחום דעת חדש...' }));
  catSel.value = p.category || '';
  const newCatIn = el('input', { type: 'text', id: 'up-new-category', maxLength: 40, placeholder: 'שם תחום הדעת החדש' });
  newCatIn.classList.add('new-category-input', 'hidden');
  catSel.addEventListener('change', () => {
    const isNew = catSel.value === NEW_CAT;
    newCatIn.classList.toggle('hidden', !isNew);
    if (isNew) newCatIn.focus();
  });
  const descIn = el('textarea', { id: 'up-desc', maxLength: 2000, value: p.description || '' });

  const preview = el('div', { class: 'cover-preview' });
  const removeCover = el('button', { type: 'button', class: 'btn btn-secondary cover-remove', text: 'הסרה' });
  preview.append(removeCover);
  const fileIn = el('input', { type: 'file', id: 'up-cover', accept: 'image/*' });
  function renderCover() {
    if (coverData) {
      preview.style.backgroundImage = `url("${coverData.replace(/"/g, '%22')}")`;
      preview.classList.add('has-image');
    } else {
      preview.style.backgroundImage = '';
      preview.classList.remove('has-image');
    }
  }
  renderCover();
  removeCover.addEventListener('click', () => { coverData = ''; fileIn.value = ''; renderCover(); });

  const errBox = el('div', { class: 'upload-error', role: 'alert' });

  fileIn.addEventListener('change', async () => {
    const f = fileIn.files && fileIn.files[0];
    if (!f) return;
    errBox.textContent = '';
    try {
      coverData = await compressImage(f);
      renderCover();
    } catch (e) {
      errBox.textContent = e.message || 'שגיאה בעיבוד התמונה';
    }
  });

  const linkIn = el('input', { type: 'url', id: 'up-link', placeholder: 'https://', value: p.link || '' });
  linkIn.setAttribute('dir', 'ltr');
  const videoIn = el('input', { type: 'url', id: 'up-video', placeholder: 'YouTube / Drive', value: p.videoUrl || '' });
  videoIn.setAttribute('dir', 'ltr');

  // Dynamic files list
  const filesList = el('div', { class: 'files-list' });
  function addFileRow(f = {}) {
    const name = el('input', { type: 'text', class: 'file-name', placeholder: 'שם הקובץ', maxLength: 100, value: f.name || '' });
    const url = el('input', { type: 'url', class: 'file-url', placeholder: 'קישור', value: f.url || '' });
    url.setAttribute('dir', 'ltr');
    const rm = el('button', { type: 'button', class: 'file-remove', text: '✕', title: 'הסרה' });
    rm.setAttribute('aria-label', 'הסרת קובץ');
    const row = el('div', { class: 'file-row' }, name, url, rm);
    rm.addEventListener('click', () => row.remove());
    filesList.append(row);
  }
  (p.files || []).forEach(addFileRow);
  const addFileBtn = el('button', { type: 'button', class: 'btn btn-secondary add-file-btn', text: '+ הוספת קובץ' });
  addFileBtn.addEventListener('click', () => addFileRow());

  const submitBtn = el('button', { type: 'submit', class: 'btn btn-primary', text: editing ? 'שמירת שינויים' : 'פרסום' });
  const cancelBtn = el('button', { type: 'button', class: 'btn btn-secondary', text: 'ביטול' });

  function field(labelText, input, { full = false, required = false, forId = null, extra = null } = {}) {
    const lab = el('label', { text: labelText });
    if (forId) lab.htmlFor = forId;
    if (required) lab.append(el('span', { class: 'req', text: ' *' }));
    return el('div', { class: 'field' + (full ? ' full' : '') }, lab, input, extra);
  }

  const form = el('form', { class: 'upload-form', noValidate: true });
  form.append(
    field('שם הפרויקט', titleIn, { required: true, forId: 'up-title', full: true }),
    field('שם היוצר/ת', teacherIn, { forId: 'up-teacher', extra: teacher.dl }),
    field('מוסד', inst.input, { forId: 'up-institution', extra: inst.dl }),
    field('תחום דעת (מקצוע)', catSel, { forId: 'up-category', extra: newCatIn }),
    field('נושא', topic.input, { forId: 'up-topic', extra: topic.dl }),
    field('גיל / שכבה', age.input, { forId: 'up-age', extra: age.dl }),
    field('תיאור', descIn, { full: true, forId: 'up-desc' }),
    field('תמונת כריכה', fileIn, { full: true, forId: 'up-cover', extra: preview }),
    field('קישור לפרויקט', linkIn, { forId: 'up-link' }),
    field('קישור לסרטון (YouTube/Drive)', videoIn, { forId: 'up-video' }),
    (() => {
      const wrap = el('div', { class: 'field full' },
        el('span', { class: 'label', text: 'קבצים' }),
        filesList, addFileBtn,
        el('p', { class: 'upload-hint', text: 'העלו ל-Google Drive ושתפו קישור' }));
      return wrap;
    })(),
    errBox,
    el('div', { class: 'upload-actions' }, submitBtn, cancelBtn)
  );

  const closeX = el('button', { type: 'button', class: 'upload-close', text: '×' });
  closeX.setAttribute('aria-label', 'סגירה');
  const header = el('div', { class: 'upload-header' },
    el('h2', { text: editing ? 'עריכת פרויקט' : 'הוספת פרויקט' }), closeX);

  const backdrop = el('div', { class: 'modal-backdrop' });
  const content = el('div', { class: 'modal-content upload-content' }, header, form);
  content.setAttribute('role', 'dialog');
  content.setAttribute('aria-modal', 'true');
  root.append(backdrop, content);

  const close = () => closeModal(root);
  closeX.addEventListener('click', close);
  cancelBtn.addEventListener('click', close);
  backdrop.addEventListener('click', close);
  if (escHandler) document.removeEventListener('keydown', escHandler);
  escHandler = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', escHandler);

  form.addEventListener('submit', async e => {
    e.preventDefault();
    errBox.textContent = '';
    const title = titleIn.value.trim();
    if (!title) { errBox.textContent = 'יש להזין שם לפרויקט'; titleIn.focus(); return; }

    const link = normalizeUrl(linkIn.value);
    if (link === null) { errBox.textContent = 'קישור הפרויקט אינו תקין'; linkIn.focus(); return; }
    const videoUrl = normalizeUrl(videoIn.value);
    if (videoUrl === null) { errBox.textContent = 'קישור הסרטון אינו תקין'; videoIn.focus(); return; }

    let category = catSel.value;
    if (category === NEW_CAT) {
      category = newCatIn.value.trim().replace(/\s+/g, ' ');
      if (!category) { errBox.textContent = 'יש להזין שם לתחום הדעת החדש'; newCatIn.focus(); return; }
      // Reuse an existing category if the name matches (case/space-insensitive)
      const match = known.find(k => k.toLowerCase() === category.toLowerCase());
      if (match) category = match;
    }

    const files = [];
    for (const row of filesList.querySelectorAll('.file-row')) {
      const nameV = row.querySelector('.file-name').value.trim();
      const urlRaw = row.querySelector('.file-url').value;
      if (!nameV && !urlRaw.trim()) continue; // skip empty rows
      const u = normalizeUrl(urlRaw);
      if (!u) { errBox.textContent = 'קישור לקובץ חסר או אינו תקין'; row.querySelector('.file-url').focus(); return; }
      files.push({ name: nameV || u, url: u });
    }

    const data = {
      title,
      teacher: teacherIn.value.trim(),
      institution: inst.input.value.trim(),
      category,
      topic: topic.input.value.trim(),
      age: age.input.value.trim(),
      description: descIn.value.trim(),
      coverImage: coverData,
      link, videoUrl, files
    };

    submitBtn.disabled = true;
    submitBtn.textContent = 'שומר...';
    try {
      if (editing) await updateProject(p.id, data);
      else await addProject(data);
      try {
        if (data.teacher) localStorage.setItem(TEACHER_KEY, data.teacher);
        if (data.institution) localStorage.setItem(INSTITUTION_KEY, data.institution);
      } catch (e2) {}
      closeModal(root);
      window.dispatchEvent(new CustomEvent('toast', { detail: { message: 'הפרויקט נשמר!', type: 'info' } }));
    } catch (err) {
      console.error(err);
      errBox.textContent = 'השמירה נכשלה: ' + ((err && err.message) || 'שגיאה לא ידועה') + '. נסו שוב.';
      submitBtn.disabled = false;
      submitBtn.textContent = editing ? 'שמירת שינויים' : 'פרסום';
    }
  });

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');
  titleIn.focus();
}
