// Hidden admin entry: open the site with #admin to get a login modal.
// Real security is enforced by firestore.rules (admins/{uid}); nothing here is a secret.
import { isAdmin, adminLogin, adminLogout, onAdminChange } from './db.js';

const $ = (id) => document.getElementById(id);
let lastFocus = null;
let escHandler = null;

function clearHash() {
  if (location.hash === '#admin') history.replaceState(null, '', location.pathname + location.search);
}

function closeAdminModal() {
  const m = $('admin-modal');
  if (!m || m.classList.contains('hidden')) { clearHash(); return; }
  m.replaceChildren();
  m.classList.add('hidden');
  m.setAttribute('aria-hidden', 'true');
  if (!document.querySelector('.modal:not(.hidden)')) document.body.classList.remove('modal-open');
  if (escHandler) { document.removeEventListener('keydown', escHandler); escHandler = null; }
  clearHash();
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
}

function mk(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function openAdminModal() {
  const m = $('admin-modal');
  if (!m || !m.classList.contains('hidden')) return;
  lastFocus = document.activeElement;
  m.replaceChildren();

  const backdrop = mk('div', 'modal-backdrop');
  backdrop.addEventListener('click', closeAdminModal);
  const content = mk('div', 'modal-content');
  content.setAttribute('role', 'dialog');
  content.setAttribute('aria-modal', 'true');
  content.setAttribute('aria-label', 'כניסת מנהל');

  const x = mk('button', 'modal-close', '×');
  x.type = 'button'; x.setAttribute('aria-label', 'סגירה');
  x.addEventListener('click', closeAdminModal);

  const form = mk('form', 'admin-form');
  form.noValidate = true;
  form.appendChild(mk('h2', '', 'כניסת מנהל'));

  const l1 = mk('label', '', 'אימייל');
  const email = mk('input'); email.type = 'email'; email.autocomplete = 'username'; email.required = true;
  l1.appendChild(email);
  const l2 = mk('label', '', 'סיסמה');
  const pass = mk('input'); pass.type = 'password'; pass.autocomplete = 'current-password'; pass.required = true;
  l2.appendChild(pass);

  const err = mk('p', 'admin-error'); err.setAttribute('role', 'alert');
  const actions = mk('div', 'admin-actions');
  const submit = mk('button', 'btn btn-primary', 'כניסה'); submit.type = 'submit';
  const cancel = mk('button', 'btn btn-secondary', 'ביטול'); cancel.type = 'button';
  cancel.addEventListener('click', closeAdminModal);
  actions.append(submit, cancel);
  form.append(l1, l2, err, actions);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    if (!email.value.trim() || !pass.value) { err.textContent = 'יש למלא אימייל וסיסמה'; return; }
    submit.disabled = true;
    try {
      await adminLogin(email.value, pass.value);
      closeAdminModal();
      window.dispatchEvent(new CustomEvent('toast', { detail: { message: 'נכנסת כמנהל', type: 'info' } }));
    } catch (ex) {
      err.textContent = ex.message || 'הכניסה נכשלה';
      submit.disabled = false;
    }
  });

  content.append(x, form);
  m.append(backdrop, content);
  m.classList.remove('hidden');
  m.setAttribute('aria-hidden', 'false');
  document.body.classList.add('modal-open');

  escHandler = (e) => { if (e.key === 'Escape') closeAdminModal(); };
  document.addEventListener('keydown', escHandler);
  email.focus();
}

function checkHash() {
  if (location.hash === '#admin' && !isAdmin()) openAdminModal();
  else if (location.hash === '#admin') clearHash();
}

export function initAdmin() {
  const badge = $('admin-badge');
  const sync = (on) => { if (badge) badge.classList.toggle('hidden', !on); };
  sync(isAdmin());

  onAdminChange(async (on) => {
    sync(on);
    // re-render so edit/delete buttons update; close any open details modal
    const { closeDetails, renderApp } = await import('./ui.js');
    const { getCachedProjects } = await import('./db.js');
    closeDetails();
    renderApp(getCachedProjects());
  });

  const out = $('admin-logout');
  if (out) out.addEventListener('click', async () => {
    try {
      await adminLogout();
      window.dispatchEvent(new CustomEvent('toast', { detail: { message: 'יצאת ממצב מנהל', type: 'info' } }));
    } catch (e) {
      console.error(e);
      window.dispatchEvent(new CustomEvent('toast', { detail: { message: 'היציאה נכשלה', type: 'error' } }));
    }
  });

  window.addEventListener('hashchange', checkHash);
  checkHash();
}
