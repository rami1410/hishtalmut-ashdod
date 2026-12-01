// App entry: auth, live project listener, search and header wiring.
import { SITE_TITLE } from './config.js';
import { isDemoMode, initAuth, listenProjects } from './db.js';
import { openUploadModal } from './upload.js';
import { initAdmin } from './admin.js';
import { renderApp, setSearchQuery, showToast } from './ui.js';

document.addEventListener('DOMContentLoaded', async () => {
  // Site title
  if (SITE_TITLE) {
    document.getElementById('site-logo').textContent = SITE_TITLE;
    document.title = SITE_TITLE;
  }

  // Demo banner
  if (isDemoMode()) document.getElementById('demo-banner').classList.remove('hidden');

  // Toasts dispatched by other modules (e.g. upload.js after save)
  window.addEventListener('toast', (e) => showToast(e.detail?.message || '', e.detail?.type || 'info'));

  // Upload button
  document.getElementById('upload-btn').addEventListener('click', () => openUploadModal());

  // Live search (debounced slightly)
  const input = document.getElementById('search-input');
  let timer;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => setSearchQuery(input.value), 120);
  });

  // Header turns solid on scroll
  const header = document.getElementById('site-header');
  const onScroll = () => header.classList.toggle('scrolled', window.scrollY > 40);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // Auth then live data
  try {
    await initAuth();
  } catch (err) {
    console.error(err);
    showToast('שגיאה בהתחברות. נסו לרענן את הדף.', 'error');
  }
  initAdmin();
  try {
    listenProjects((projects) => renderApp(projects));
  } catch (err) {
    console.error(err);
    showToast('שגיאה בטעינת הפרויקטים', 'error');
  }
});
