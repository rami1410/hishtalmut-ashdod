// Data layer: Firebase (Firestore + anonymous auth) or localStorage demo mode.
import { firebaseConfig } from './config.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
const LS_PROJECTS = 'ashdod_projects';
const LS_UID = 'ashdod_demo_uid';
const LS_ADMIN = 'ashdod_demo_admin';

let currentUid = null;
let fb = null; // { db, fs, auth }
let adminFlag = false;
const adminListeners = new Set();
const listeners = new Set(); // demo-mode listeners

export function isDemoMode() {
  return !firebaseConfig || !firebaseConfig.apiKey;
}

export function getCurrentUid() {
  return currentUid;
}

// ---------- Demo helpers ----------
function sampleProjects() {
  const now = Date.now();
  const day = 86400000;
  return [
    {
      id: 'demo1', title: 'רובוט מסלולים לכיתה ג׳', teacher: 'דנה כהן', category: 'רובוטיקה',
      description: 'תלמידים מתכנתים רובוט קטן שעוקב אחרי קו שחור ומתגבר על מכשולים. כולל מערך שיעור ודפי עבודה.',
      coverImage: 'https://picsum.photos/seed/robot/800/450', link: 'https://example.com/robot',
      videoUrl: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
      files: [{ name: 'מערך שיעור', url: 'https://example.com/lesson.pdf' }, { name: 'דף עבודה', url: 'https://example.com/worksheet.pdf' }],
      createdAt: now - 1 * day, ownerUid: 'demo-seed'
    },
    {
      id: 'demo2', title: 'מעבדת מים: מסננים ביתיים', teacher: 'יוסי לוי', category: 'מדעים',
      description: 'ניסוי חקר שבו התלמידים בונים מסנני מים ובודקים את יעילותם.',
      coverImage: 'https://picsum.photos/seed/water/800/450', link: '', videoUrl: '',
      files: [{ name: 'טופס תצפית', url: 'https://example.com/observe.docx' }],
      createdAt: now - 2 * day, ownerUid: 'demo-seed'
    },
    {
      id: 'demo3', title: 'משחק ב-Scratch: הרפתקה באשדוד', teacher: 'מיכל אברהם', category: 'תכנות',
      description: 'פרויקט סיום בתכנות בסקראץ׳ - תלמידי כיתה ה׳ יוצרים משחק עם דמויות מהעיר.',
      coverImage: 'https://picsum.photos/seed/scratch/800/450', link: 'https://scratch.mit.edu/',
      videoUrl: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', files: [],
      createdAt: now - 3 * day, ownerUid: 'demo-seed'
    },
    {
      id: 'demo4', title: 'גיאומטריה בטבע', teacher: 'רונית שמעוני', category: 'מתמטיקה',
      description: 'סיור בפארק וצילום צורות גיאומטריות, ואחר כך בניית מצגת משותפת.',
      coverImage: '', link: 'https://example.com/geometry', videoUrl: '', files: [],
      createdAt: now - 4 * day, ownerUid: 'demo-seed'
    },
    {
      id: 'demo5', title: 'תיאטרון קריאה: סיפורי ילדות', teacher: 'אורית דהן', category: 'שפה ואוריינות',
      description: 'תלמידים כותבים ומבצעים קטעי קריאה מול הכיתה, תוך פיתוח שטף ביטוי.',
      coverImage: 'https://picsum.photos/seed/theatre/800/450', link: '', videoUrl: '',
      files: [{ name: 'תסריט לדוגמה', url: 'https://example.com/script.pdf' }],
      createdAt: now - 5 * day, ownerUid: 'demo-seed'
    },
    {
      id: 'demo6', title: 'פסלי חוף ממוחזרים', teacher: 'אבי מזרחי', category: 'אומנות',
      description: 'יצירת פסלים מפסולת שנאספה בחוף הים, שילוב של אומנות ואיכות הסביבה.',
      coverImage: 'https://picsum.photos/seed/beach/800/450', link: '', videoUrl: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
      files: [], createdAt: now - 6 * day, ownerUid: 'demo-seed'
    }
  ];
}

function readDemo() {
  try {
    const raw = localStorage.getItem(LS_PROJECTS);
    if (raw) return JSON.parse(raw);
  } catch (e) { /* fall through to seed */ }
  const seed = sampleProjects();
  writeDemo(seed, false);
  return seed;
}

function writeDemo(list, notify = true) {
  try { localStorage.setItem(LS_PROJECTS, JSON.stringify(list)); } catch (e) { /* quota */ throw new Error('האחסון המקומי מלא'); }
  if (notify) emitDemo();
}

function emitDemo() {
  const sorted = readDemo().slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  listeners.forEach(cb => { try { cb(sorted); } catch (e) { console.error(e); } });
}

function newId() {
  return 'p_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// ---------- Firebase init ----------
async function loadFirebase() {
  if (fb) return fb;
  const [appM, authM, fsM] = await Promise.all([
    import(SDK + 'firebase-app.js'),
    import(SDK + 'firebase-auth.js'),
    import(SDK + 'firebase-firestore.js')
  ]);
  const app = appM.initializeApp(firebaseConfig);
  fb = { app, auth: authM.getAuth(app), authM, db: fsM.getFirestore(app), fs: fsM };
  return fb;
}

function setAdmin(v) {
  v = !!v;
  if (v === adminFlag) return;
  adminFlag = v;
  adminListeners.forEach(cb => { try { cb(v); } catch (e) { console.error(e); } });
}

// Admin = a signed-in (non-anonymous) user that has a document admins/{uid}.
// The real enforcement is in firestore.rules; this flag only drives the UI.
async function checkAdminDoc(user) {
  if (!user || user.isAnonymous) return false;
  try {
    const { db, fs } = await loadFirebase();
    const snap = await fs.getDoc(fs.doc(db, 'admins', user.uid));
    return snap.exists();
  } catch (e) {
    console.error('admin check failed', e);
    return false;
  }
}

export async function initAuth() {
  if (isDemoMode()) {
    let uid = null;
    try { uid = localStorage.getItem(LS_UID); } catch (e) {}
    if (!uid) {
      uid = 'demo-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      try { localStorage.setItem(LS_UID, uid); } catch (e) {}
    }
    currentUid = uid;
    try { adminFlag = localStorage.getItem(LS_ADMIN) === '1'; } catch (e) {}
    return uid;
  }
  const { auth, authM } = await loadFirebase();
  // Wait for a persisted session (anonymous or admin) to be restored
  if (auth.authStateReady) await auth.authStateReady();
  if (!auth.currentUser) await authM.signInAnonymously(auth);
  currentUid = auth.currentUser.uid;
  setAdmin(await checkAdminDoc(auth.currentUser));
  authM.onAuthStateChanged(auth, async (user) => {
    if (!user) return;
    currentUid = user.uid;
    setAdmin(await checkAdminDoc(user));
  });
  return currentUid;
}

export function isAdmin() { return adminFlag; }

export function onAdminChange(cb) {
  adminListeners.add(cb);
  return () => adminListeners.delete(cb);
}

function authErrorMessage(err) {
  switch (err && err.code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-email':
      return 'אימייל או סיסמה שגויים';
    case 'auth/too-many-requests': return 'יותר מדי ניסיונות. נסו שוב מאוחר יותר';
    case 'auth/network-request-failed': return 'שגיאת רשת. בדקו את החיבור';
    case 'auth/operation-not-allowed': return 'התחברות באימייל וסיסמה לא מופעלת בפרויקט';
    default: return 'הכניסה נכשלה';
  }
}

export async function adminLogin(email, password) {
  if (isDemoMode()) {
    // DEMO-ONLY: any email with the password "admin" is accepted. Not secure by design;
    // real mode relies on Firebase Auth + the admins/{uid} document + firestore.rules.
    if (password !== 'admin') throw new Error('אימייל או סיסמה שגויים');
    try { localStorage.setItem(LS_ADMIN, '1'); } catch (e) {}
    setAdmin(true);
    return;
  }
  const { auth, authM } = await loadFirebase();
  let cred;
  try {
    cred = await authM.signInWithEmailAndPassword(auth, String(email || '').trim(), password || '');
  } catch (err) {
    throw new Error(authErrorMessage(err));
  }
  currentUid = cred.user.uid;
  if (!(await checkAdminDoc(cred.user))) {
    await authM.signOut(auth);
    await authM.signInAnonymously(auth);
    currentUid = auth.currentUser.uid;
    setAdmin(false);
    throw new Error('החשבון אינו מוגדר כמנהל');
  }
  setAdmin(true);
}

export async function adminLogout() {
  if (isDemoMode()) {
    try { localStorage.removeItem(LS_ADMIN); } catch (e) {}
    setAdmin(false);
    return;
  }
  const { auth, authM } = await loadFirebase();
  setAdmin(false);
  await authM.signOut(auth);
  await authM.signInAnonymously(auth);
  currentUid = auth.currentUser.uid;
}

// Last list delivered to listeners (used e.g. for known categories)
let cachedProjects = [];
export function getCachedProjects() { return cachedProjects; }

// ---------- Public API ----------
export function listenProjects(userCb) {
  const cb = projects => { cachedProjects = projects; userCb(projects); };
  if (isDemoMode()) {
    listeners.add(cb);
    emitDemoTo(cb);
    return () => listeners.delete(cb);
  }
  let unsub = null;
  let cancelled = false;
  loadFirebase().then(({ db, fs }) => {
    if (cancelled) return;
    const q = fs.query(fs.collection(db, 'projects'), fs.orderBy('createdAt', 'desc'));
    unsub = fs.onSnapshot(q,
      snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
      err => console.error('listenProjects error', err));
  }).catch(err => console.error('Firebase load error', err));
  return () => { cancelled = true; if (unsub) unsub(); };
}

function emitDemoTo(cb) {
  const sorted = readDemo().slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  cb(sorted);
}

export async function addProject(data) {
  const doc = { ...data, createdAt: Date.now(), ownerUid: currentUid };
  delete doc.id;
  if (isDemoMode()) {
    const id = newId();
    const list = readDemo();
    list.push({ id, ...doc });
    writeDemo(list);
    return id;
  }
  const { db, fs } = await loadFirebase();
  const ref = await fs.addDoc(fs.collection(db, 'projects'), doc);
  return ref.id;
}

export async function updateProject(id, data) {
  // Never allow ownership/creation date to change
  const patch = { ...data };
  delete patch.id; delete patch.ownerUid; delete patch.createdAt;
  if (isDemoMode()) {
    const list = readDemo();
    const i = list.findIndex(p => p.id === id);
    if (i < 0) throw new Error('הפרויקט לא נמצא');
    list[i] = { ...list[i], ...patch };
    writeDemo(list);
    return;
  }
  const { db, fs } = await loadFirebase();
  await fs.updateDoc(fs.doc(db, 'projects', id), patch);
}

export async function deleteProject(id) {
  if (isDemoMode()) {
    writeDemo(readDemo().filter(p => p.id !== id));
    return;
  }
  const { db, fs } = await loadFirebase();
  await fs.deleteDoc(fs.doc(db, 'projects', id));
}
