// Small Firebase Realtime Database compatibility layer backed by the Upacreek Worker API.
// Set this to the workers.dev URL after creating the Cloudflare Worker.
const API_URL = 'https://upacreek-db.eclipserprbx.workers.dev/db';
let currentAuth = null;

export function bindAuth(auth) { currentAuth = auth; }
export function getDatabase() { return {}; }
export function ref(_db, path) { return { path: String(path || '').replace(/^\/+|\/+$/g, '') }; }

async function request(path, method, body) {
  const url = new URL(API_URL);
  url.searchParams.set('path', path);
  const headers = { 'content-type': 'application/json' };
  if (currentAuth && currentAuth.currentUser) {
    headers.authorization = 'Bearer ' + await currentAuth.currentUser.getIdToken();
  }
  const response = await fetch(url, { method: method, headers: headers, body: body ? JSON.stringify(body) : undefined });
  const result = await response.json().catch(function () { return {}; });
  if (!response.ok) {
    const error = new Error(result.message || result.error || 'Cloudflare database request failed');
    error.code = result.code || 'database/request-failed';
    throw error;
  }
  return result;
}

function snapshot(value) {
  return { val: function () { return value == null ? null : value; }, exists: function () { return value != null; } };
}
export async function get(reference) { const result = await request(reference.path, 'GET'); return snapshot(result.value); }
export async function set(reference, value) { await request(reference.path, 'PUT', { op: 'set', value: value }); }
export async function update(reference, value) { await request(reference.path, 'PUT', { op: 'update', value: value }); }
export async function push(reference, value) { const result = await request(reference.path, 'PUT', { op: 'push', value: value }); return { key: result.key }; }
export async function remove(reference) { await request(reference.path, 'PUT', { op: 'remove' }); }
export function onValue(reference, callback, onError) {
  let closed = false;
  let last = '';
  const poll = async function () {
    if (closed) return;
    try {
      const result = await request(reference.path, 'GET');
      const encoded = JSON.stringify(result.value);
      if (encoded !== last) { last = encoded; callback(snapshot(result.value)); }
    } catch (error) {
      if (onError) onError(error);
    }
    if (!closed) window.setTimeout(poll, 5000);
  };
  poll();
  return function () { closed = true; };
}

