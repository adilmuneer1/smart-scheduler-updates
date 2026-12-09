import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js';
import {
  getAuth, isSignInWithEmailLink, onAuthStateChanged, sendSignInLinkToEmail,
  signInAnonymously, signInWithEmailLink, signOut, setPersistence, browserLocalPersistence,
  signInWithEmailAndPassword, sendPasswordResetEmail,
} from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js';
import {
  getFirestore, doc, setDoc, getDoc, onSnapshot, collection, query, where,
  orderBy, limit, serverTimestamp, deleteDoc, writeBatch,
} from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js';
import QRCode from 'https://esm.sh/qrcode@1.5.4';

// Stop other sites from showing this page inside a frame (clickjacking).
if (window.top !== window.self) {
  document.documentElement.innerHTML = '';
  throw new Error('Framed');
}

// Public web settings of the Smart Scheduler Firebase project.
// Security comes from the Firestore rules, not from hiding these values.
const app = initializeApp({
  apiKey: 'AIzaSyBXgMu-dz4BN4ErvWiue6-nIasW9cXkDiU',
  authDomain: 'smart-scheduler-cb141.firebaseapp.com',
  projectId: 'smart-scheduler-cb141',
  storageBucket: 'smart-scheduler-cb141.firebasestorage.app',
  messagingSenderId: '667896292292',
});
const auth = getAuth(app);
const db = getFirestore(app);
await setPersistence(auth, browserLocalPersistence).catch(() => {});

const $ = (id) => document.getElementById(id);
const status = (m) => { $('status').textContent = m; };
const screen = (name) => { for (const id of ['login', 'handoff', 'home']) $(id).hidden = id !== name; };
const emailKey = 'smart_scheduler_web_email';
const CODE_MINUTES = 5;

const errorMessage = (error) => ({
  'auth/expired-action-code': 'This link has expired. Request a new one.',
  'auth/invalid-action-code': 'This link is invalid or has already been used.',
  'auth/invalid-email': 'Enter a valid email address (the same one used in the app).',
  'auth/network-request-failed': 'Check your internet connection and retry.',
  'auth/too-many-requests': 'Too many requests. Try again later.',
  'auth/quota-exceeded': 'The daily email sign-in limit has been reached.',
  'auth/unauthorized-continue-uri': 'This website is not allowed yet in Firebase settings.',
  'auth/unauthorized-domain': 'This website is not allowed yet in Firebase settings.',
  'auth/operation-not-allowed': 'This sign-in method is not turned on in Firebase.',
  'auth/admin-restricted-operation': 'This sign-in method is not turned on in Firebase.',
  'auth/invalid-credential': 'Email or password is wrong. Try again or tap "Forgot password?".',
  'auth/wrong-password': 'Email or password is wrong. Try again or tap "Forgot password?".',
  'auth/user-not-found': 'Email or password is wrong. Try again or tap "Forgot password?".',
  'auth/invalid-login-credentials': 'Email or password is wrong. Try again or tap "Forgot password?".',
  'auth/missing-password': 'Enter your password.',
  'auth/user-disabled': 'This account has been turned off. Contact support.',
  'permission-denied': 'Access denied. Log in again from your phone.',
  unavailable: 'You are offline. Reconnecting…',
}[error?.code] ?? 'Something went wrong. Try again.');

async function run(button, action) {
  button.disabled = true;
  status('');
  try { await action(); } catch (e) { console.error(e); status(errorMessage(e)); } finally { button.disabled = false; }
}

/** Short, readable name for this browser, shown on the phone before it allows access. */
function deviceName() {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Android/.test(ua) ? 'Android'
    : /iPhone|iPad/.test(ua) ? 'iOS' : /Linux/.test(ua) ? 'Linux' : 'computer';
  return `${browser} on ${os}`;
}

// ---------- Tabs ----------
const showPane = (name) => {
  for (const t of document.querySelectorAll('.tab')) {
    // "forgot" belongs to the Password tab.
    t.classList.toggle('active', t.dataset.tab === (name === 'forgot' ? 'password' : name));
  }
  for (const p of document.querySelectorAll('.pane')) p.hidden = p.id !== `tab-${name}`;
  status('');
  // A failed password login removes the phone code; make a fresh one when needed.
  if (name === 'qr' && !currentCode && auth.currentUser?.isAnonymous) {
    newLinkCode().catch((e) => status(errorMessage(e)));
  }
};
for (const tab of document.querySelectorAll('.tab')) tab.onclick = () => showPane(tab.dataset.tab);

// ---------- Email + password (same account as the app) ----------
const lastEmailKey = 'smart_scheduler_web_last_email';
const validEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
$('pw-email').value = localStorage.getItem(lastEmailKey) ?? '';
$('pw-toggle').onclick = () => {
  const show = $('pw-pass').type === 'password';
  $('pw-pass').type = show ? 'text' : 'password';
  $('pw-toggle').textContent = show ? 'Hide' : 'Show';
  $('pw-toggle').setAttribute('aria-label', show ? 'Hide password' : 'Show password');
};
$('pw-form').onsubmit = (e) => {
  e.preventDefault();
  const address = $('pw-email').value.trim();
  const password = $('pw-pass').value;
  if (!validEmail(address)) { status('Enter a valid email address.'); $('pw-email').focus(); return; }
  if (password.length < 6) { status('Enter your password (at least 6 characters).'); $('pw-pass').focus(); return; }
  return run($('pw-login'), async () => {
    $('pw-login').textContent = 'Logging in…';
    try {
      // Remove the unused phone code while we still own it.
      clearInterval(expiryTimer);
      if (currentCode) await deleteDoc(doc(db, 'webLinks', currentCode)).catch(() => {});
      currentCode = null;
      await signInWithEmailAndPassword(auth, address, password);
      localStorage.setItem(lastEmailKey, address);
      $('pw-pass').value = '';
    } finally {
      $('pw-login').textContent = 'Log in';
    }
  });
};

// ---------- Forgot password ----------
$('forgot-link').onclick = () => {
  $('reset-email').value = $('pw-email').value.trim();
  $('reset-done').hidden = true;
  $('reset-form').hidden = false;
  showPane('forgot');
  $('reset-email').focus();
};
$('back-to-login').onclick = () => {
  if (validEmail($('reset-email').value.trim())) $('pw-email').value = $('reset-email').value.trim();
  showPane('password');
};
$('reset-form').onsubmit = (e) => {
  e.preventDefault();
  const address = $('reset-email').value.trim();
  if (!validEmail(address)) { status('Enter a valid email address.'); $('reset-email').focus(); return; }
  return run($('reset-send'), async () => {
    try {
      await sendPasswordResetEmail(auth, address, { url: location.origin + location.pathname });
    } catch (err) {
      // Never reveal whether an account exists for this email.
      if (err?.code !== 'auth/user-not-found') throw err;
    }
    $('reset-form').hidden = true;
    $('reset-done').hidden = false;
    localStorage.setItem(lastEmailKey, address);
  });
};

// ---------- QR / code login: the phone approves this computer ----------
let expiryTimer = null;
let currentCode = null;

function randomCode() {
  // Uniform 6 digits from the browser's secure random generator.
  const max = 4294967296 - (4294967296 % 1000000);
  let n;
  do { n = crypto.getRandomValues(new Uint32Array(1))[0]; } while (n >= max);
  return String(n % 1000000).padStart(6, '0');
}

async function newLinkCode() {
  clearInterval(expiryTimer);
  if (currentCode) deleteDoc(doc(db, 'webLinks', currentCode)).catch(() => {});
  currentCode = null;
  const user = auth.currentUser ?? (await signInAnonymously(auth)).user;
  let code;
  for (let i = 0; ; i++) {
    code = randomCode();
    try {
      await setDoc(doc(db, 'webLinks', code), { webUid: user.uid, agent: deviceName(), createdAt: serverTimestamp() });
      break;
    } catch (e) {
      if (i === 4) throw e; // that code is in use by another computer: try another
    }
  }
  currentCode = code;
  $('code').textContent = `${code.slice(0, 3)} ${code.slice(3)}`;
  $('qr').innerHTML = await QRCode.toString(`smartscheduler-login:${code}`, {
    type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#120e29', light: '#ffffff' },
  });
  const until = Date.now() + CODE_MINUTES * 60000;
  const tick = () => {
    const left = Math.max(0, Math.round((until - Date.now()) / 1000));
    $('expires').textContent = `Code expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    if (!left) {
      clearInterval(expiryTimer);
      // Keep a fresh code on screen while the page is open.
      if (!$('login').hidden) newLinkCode().catch((e) => status(errorMessage(e)));
    }
  };
  tick();
  expiryTimer = setInterval(tick, 1000);
  status('');
}

// ---------- Email link login ----------
const incoming = location.href;
const hasIncomingLink = isSignInWithEmailLink(auth, incoming);
if (hasIncomingLink) history.replaceState(null, '', location.pathname);
const initiatedHere = localStorage.getItem(emailKey);
if (initiatedHere) $('email').value = initiatedHere;
if (hasIncomingLink && initiatedHere) $('link').value = incoming;
$('copy').onclick = () => run($('copy'), async () => {
  await navigator.clipboard.writeText(incoming);
  status('Link copied. Paste it on your computer.');
});
$('sign-in').onsubmit = (e) => {
  e.preventDefault();
  return run($('send'), async () => {
    const address = $('email').value.trim();
    await sendSignInLinkToEmail(auth, address, { url: location.origin + location.pathname, handleCodeInApp: true });
    localStorage.setItem(emailKey, address);
    status('Link sent. Check Inbox or Spam on your phone.');
  });
};
$('confirm').onsubmit = (e) => {
  e.preventDefault();
  if (!$('email').reportValidity()) return;
  return run($('finish'), async () => {
    const link = $('link').value.trim();
    let url;
    try { url = new URL(link); } catch { url = null; }
    // Only accept Firebase's own sign-in links for this project.
    if (!url || url.protocol !== 'https:' || !isSignInWithEmailLink(auth, link)) {
      status('Paste the original Smart Scheduler sign-in link.');
      return;
    }
    await signInWithEmailLink(auth, $('email').value.trim(), link);
    localStorage.removeItem(emailKey);
    $('link').value = '';
  });
};

// ---------- Home: chats ----------
let owner = null;
let ownerName = '';
let chatsUnsub = null;
let msgsUnsub = null;
let sessionUnsub = null;
let openChatId = null;
let chatDocs = [];
let firstChatsLoad = true;
let unread = 0;
const lastSeen = new Map();
const names = new Map();

async function nameOf(uid) {
  if (names.has(uid)) return names.get(uid);
  let name = 'Smart Scheduler user';
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    name = snap.data()?.name || snap.data()?.phone || name;
  } catch { /* keep default */ }
  names.set(uid, name);
  return name;
}

const chatIdFor = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
const timeOf = (ts) => {
  if (!ts?.toDate) return '';
  const d = ts.toDate();
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString([], { day: 'numeric', month: 'short' });
};

function setTitle() {
  document.title = unread ? `(${unread}) Smart Scheduler Web` : 'Smart Scheduler Web';
}

async function openHome(uid, email) {
  owner = uid;
  ownerName = await nameOf(uid);
  if (owner !== uid) return; // logged out meanwhile
  $('greeting').textContent = ownerName && ownerName !== 'Smart Scheduler user' ? `Hi, ${ownerName} 👋` : 'Welcome 👋';
  $('account').textContent = email || 'Linked with your phone · ' + deviceName();
  screen('home');
  status('');
  firstChatsLoad = true;
  chatsUnsub?.();
  chatsUnsub = onSnapshot(
    query(collection(db, 'chats'), where('members', 'array-contains', uid)),
    async (snap) => {
      const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.updatedAt?.seconds ?? 0) - (a.updatedAt?.seconds ?? 0));
      for (const c of docs) {
        c.peer = c.members.find((m) => m !== uid) ?? uid;
        c.peerName = c.names?.[c.peer] || await nameOf(c.peer);
        const at = c.updatedAt?.seconds ?? 0;
        const before = lastSeen.get(c.id);
        lastSeen.set(c.id, at);
        if (!firstChatsLoad && before !== undefined && at > before && c.lastFrom && c.lastFrom !== uid) {
          if (c.id !== openChatId || document.hidden) { unread++; setTitle(); }
          notify(c.peerName, c.lastText ?? '');
        }
      }
      firstChatsLoad = false;
      chatDocs = docs;
      renderChats();
    },
    (e) => status(errorMessage(e)),
  );
}

function renderChats() {
  const filter = $('search').value.trim().toLowerCase();
  const list = $('chats');
  list.replaceChildren();
  const shown = chatDocs.filter((c) => !filter || c.peerName.toLowerCase().includes(filter)
    || (c.lastText ?? '').toLowerCase().includes(filter));
  $('no-chats').hidden = chatDocs.length > 0;
  for (const c of shown) {
    const li = document.createElement('li');
    li.className = c.id === openChatId ? 'active' : '';
    const top = document.createElement('div');
    const name = document.createElement('b');
    name.textContent = c.peerName;
    const time = document.createElement('time');
    time.textContent = timeOf(c.updatedAt);
    top.append(name, time);
    const last = document.createElement('span');
    last.textContent = (c.lastFrom === owner ? 'You: ' : '') + (c.lastText ?? '');
    li.append(top, last);
    li.onclick = () => openChat(c.peer, c.peerName);
    list.append(li);
  }
}
$('search').oninput = renderChats;

function openChat(peer, peerName) {
  const chatId = chatIdFor(owner, peer);
  openChatId = chatId;
  unread = 0; setTitle();
  $('chat').hidden = false;
  $('empty-chat').hidden = true;
  document.querySelector('.chat-layout').classList.add('open');
  $('chat-title').textContent = peerName;
  renderChats();
  msgsUnsub?.();
  $('messages').replaceChildren();
  msgsUnsub = onSnapshot(
    query(collection(db, 'chats', chatId, 'messages'), orderBy('at', 'desc'), limit(200)),
    (snap) => {
      const ul = $('messages');
      ul.replaceChildren();
      let lastDay = '';
      for (const d of [...snap.docs].reverse()) {
        const m = d.data();
        const day = m.at?.toDate?.().toDateString() ?? '';
        if (day && day !== lastDay) {
          const sep = document.createElement('li');
          sep.className = 'day';
          sep.textContent = new Date(day).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
          ul.append(sep);
          lastDay = day;
        }
        const li = document.createElement('li');
        li.className = m.from === owner ? 'me' : 'them';
        const text = document.createElement('span');
        text.textContent = m.text ?? '';
        const time = document.createElement('time');
        time.textContent = m.at?.toDate ? m.at.toDate().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '…';
        li.append(text, time);
        ul.append(li);
      }
      ul.scrollTop = ul.scrollHeight;
    },
    (e) => status(errorMessage(e)),
  );
  $('send-form').onsubmit = (e) => {
    e.preventDefault();
    const text = $('text').value.trim();
    if (!text) return;
    return run($('send-btn'), async () => {
      const me = owner;
      const batch = writeBatch(db);
      batch.set(doc(db, 'chats', chatId), {
        members: [me, peer], names: { [me]: ownerName }, lastText: text, lastFrom: me, updatedAt: serverTimestamp(),
      }, { merge: true });
      batch.set(doc(collection(db, 'chats', chatId, 'messages')), { from: me, text, at: serverTimestamp() });
      $('text').value = '';
      await batch.commit();
    });
  };
  $('text').focus();
}
$('back').onclick = () => {
  document.querySelector('.chat-layout').classList.remove('open');
  $('chat').hidden = true; $('empty-chat').hidden = false;
  openChatId = null; msgsUnsub?.(); renderChats();
};

$('new-chat').onsubmit = (e) => {
  e.preventDefault();
  return run($('new-chat-btn'), async () => {
    const digits = $('new-phone').value.replace(/\D/g, '');
    const key = digits.length > 10 ? digits.slice(-10) : digits;
    if (key.length < 7) { status('Enter a full phone number.'); return; }
    const snap = await getDoc(doc(db, 'phoneIndex', key));
    const peer = snap.data()?.uid;
    if (!peer) { status('This number does not use Smart Scheduler yet.'); return; }
    if (peer === owner) { status('That is your own number.'); return; }
    $('new-phone').value = '';
    openChat(peer, snap.data()?.name || await nameOf(peer));
  });
};

// Desktop notifications for new messages.
function notify(title, body) {
  if (!document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
  const n = new Notification(title, { body, icon: 'logo.png', tag: 'smart-scheduler-chat' });
  n.onclick = () => { window.focus(); n.close(); };
}
const notifyButton = () => {
  const on = 'Notification' in window && Notification.permission === 'granted';
  $('notify').textContent = on ? '🔔' : '🔕';
  $('notify').title = on ? 'Notifications on' : 'Turn on notifications';
};
notifyButton();
$('notify').onclick = async () => {
  if (!('Notification' in window)) { status('This browser does not support notifications.'); return; }
  await Notification.requestPermission();
  notifyButton();
};
document.addEventListener('visibilitychange', () => { if (!document.hidden && openChatId) { unread = 0; setTitle(); } });

function closeHome() {
  chatsUnsub?.(); msgsUnsub?.(); sessionUnsub?.();
  chatsUnsub = msgsUnsub = sessionUnsub = null;
  owner = null; openChatId = null; chatDocs = []; lastSeen.clear(); unread = 0; setTitle();
  $('chat').hidden = true; $('empty-chat').hidden = false; $('chats').replaceChildren(); $('messages').replaceChildren();
}

$('logout').onclick = () => run($('logout'), async () => {
  const user = auth.currentUser;
  closeHome();
  // Remove this computer's access so the session can never be reused.
  if (user?.isAnonymous) await deleteDoc(doc(db, 'webOwners', user.uid)).catch(() => {});
  await signOut(auth);
});
$('new-code').onclick = () => run($('new-code'), newLinkCode);

// ---------- Start ----------
onAuthStateChanged(auth, async (user) => {
  if (!user && !(hasIncomingLink && !initiatedHere)) {
    // Every visitor gets a private, temporary identity before showing a code.
    try { await signInAnonymously(auth); } catch (e) { screen('login'); status(errorMessage(e)); }
    return;
  }
  if (user && !user.isAnonymous) { openHome(user.uid, user.email ?? ''); return; }
  if (user) {
    // Wait for the phone to allow this computer, and log out at once if the
    // phone removes it later ("Log out all computers") or it expires.
    sessionUnsub?.();
    sessionUnsub = onSnapshot(doc(db, 'webOwners', user.uid), (snap) => {
      const data = snap.data();
      const valid = data?.owner && (data.expiresAt?.toMillis?.() ?? 0) > Date.now();
      if (valid && owner !== data.owner) {
        clearInterval(expiryTimer);
        if (currentCode) deleteDoc(doc(db, 'webLinks', currentCode)).catch(() => {});
        currentCode = null;
        openHome(data.owner, '');
      } else if (!valid && owner) {
        closeHome();
        status('This computer was logged out from your phone.');
        signOut(auth);
      }
    }, () => {});
  }
  if (hasIncomingLink && !initiatedHere) { screen('handoff'); status(''); return; }
  if (owner) return;
  screen('login');
  try { await newLinkCode(); } catch (e) { console.error(e); status(errorMessage(e)); }
});

// Top-left back arrow: close the open chat first, otherwise go one page back.
$('go-back').onclick = () => {
  if (!$('chat').hidden) { $('back').click(); return; }
  if (history.length > 1 && document.referrer !== '') history.back();
  else location.href = './';
};
