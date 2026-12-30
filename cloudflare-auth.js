const API_BASE = 'https://upacreek-db.eclipserprbx.workers.dev';
const STORAGE_KEY = 'upacreek.session.v1';
let currentUser = null;
let authInstance = null;
let authStarted = false;
const listeners = new Set();

function authError(code) { const error = new Error(code); error.code = code; return error; }
async function call(route, body, token) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = 'Bearer ' + token;
  const response = await fetch(API_BASE + route, { method: body === undefined ? 'GET' : 'POST', headers: headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const result = await response.json().catch(function () { return {}; });
  if (!response.ok) throw authError(result.code || result.error || 'auth/network-request-failed');
  return result;
}
function emit() { listeners.forEach(function (callback) { callback(currentUser); }); }
function makeUser(info, token) {
  return { uid: info.uid, email: info.email, displayName: info.displayName || '', getIdToken: async function () { return localStorage.getItem(STORAGE_KEY) || token; } };
}
function store(result) {
  localStorage.setItem(STORAGE_KEY, result.token);
  currentUser = makeUser(result.user, result.token);
  emit();
  return { user: currentUser, admin: !!result.admin };
}
export function getAuth() {
  if (!authInstance) authInstance = { get currentUser() { return currentUser; } };
  if (!authStarted) {
    authStarted = true;
    const token = localStorage.getItem(STORAGE_KEY);
    if (token) call('/auth/me', undefined, token).then(function (result) {
      currentUser = makeUser(result.user, token); emit();
    }).catch(function () { localStorage.removeItem(STORAGE_KEY); currentUser = null; emit(); });
    else queueMicrotask(emit);
  }
  return authInstance;
}
export function onAuthStateChanged(_auth, callback) { listeners.add(callback); if (currentUser !== null) queueMicrotask(function () { callback(currentUser); }); return function () { listeners.delete(callback); }; }
export async function createUserWithEmailAndPassword(_auth, email, password, displayName) {
  return store(await call('/auth/register', { email: email, password: password, displayName: displayName || '' }));
}
export async function signInWithEmailAndPassword(_auth, email, password) { return store(await call('/auth/login', { email: email, password: password })); }
export async function updateProfile(user, profile) {
  const result = await call('/auth/profile', { displayName: profile.displayName || '' }, localStorage.getItem(STORAGE_KEY));
  user.displayName = result.user.displayName;
  currentUser = user;
  emit();
}
export async function signOut() {
  const token = localStorage.getItem(STORAGE_KEY);
  localStorage.removeItem(STORAGE_KEY);
  currentUser = null;
  emit();
  if (token) await call('/auth/logout', {}, token).catch(function () {});
}
export function authMessageCode(error) { return error && error.code || 'auth/request-failed'; }

