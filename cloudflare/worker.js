const tokenKeysUrl = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let keyCache = { expiresAt: 0, keys: [] };

function json(value, status, origin) {
  return new Response(JSON.stringify(value), {
    status: status || 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'GET, PUT, OPTIONS',
      'access-control-allow-headers': 'authorization, content-type',
      'vary': 'Origin'
    }
  });
}

function decodeBase64Url(input) {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, function (char) { return char.charCodeAt(0); });
  return new TextDecoder().decode(bytes);
}

async function verifyFirebaseToken(token, projectId) {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('auth/invalid-token');
  const header = JSON.parse(decodeBase64Url(parts[0]));
  const claims = JSON.parse(decodeBase64Url(parts[1]));
  if (header.alg !== 'RS256' || !header.kid) throw new Error('auth/invalid-token');
  if (claims.iss !== 'https://securetoken.google.com/' + projectId || claims.aud !== projectId || !claims.sub) throw new Error('auth/invalid-token');
  const now = Math.floor(Date.now() / 1000);
  if (Number(claims.exp) <= now || Number(claims.iat) > now + 300) throw new Error('auth/token-expired');
  if (keyCache.expiresAt <= Date.now()) {
    const response = await fetch(tokenKeysUrl);
    if (!response.ok) throw new Error('auth/key-service-unavailable');
    keyCache = { expiresAt: Date.now() + 45 * 60 * 1000, keys: (await response.json()).keys || [] };
  }
  const jwk = keyCache.keys.find(function (item) { return item.kid === header.kid; });
  if (!jwk) throw new Error('auth/invalid-token');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const signatureText = parts[2].replace(/-/g, '+').replace(/_/g, '/');
  const signatureBinary = atob(signatureText + '='.repeat((4 - signatureText.length % 4) % 4));
  const signature = Uint8Array.from(signatureBinary, function (char) { return char.charCodeAt(0); });
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, signature, new TextEncoder().encode(parts[0] + '.' + parts[1]));
  if (!valid) throw new Error('auth/invalid-token');
  return claims;
}

function cleanPath(path) {
  if (typeof path !== 'string' || path.length > 500) throw new Error('database/invalid-path');
  const cleaned = path.replace(/^\/+|\/+$/g, '');
  if (!cleaned) return '';
  if (cleaned.split('/').some(function (part) { return !part || part === '.' || part === '..' || /[.#$\[\]\u0000-\u001f]/.test(part); })) {
    throw new Error('database/invalid-path');
  }
  return cleaned;
}

function deepMerge(base, patch) {
  if (!base || typeof base !== 'object' || Array.isArray(base) || !patch || typeof patch !== 'object' || Array.isArray(patch)) return patch;
  const output = Object.assign({}, base);
  Object.keys(patch).forEach(function (key) {
    output[key] = patch[key] && typeof patch[key] === 'object' && !Array.isArray(patch[key])
      ? deepMerge(output[key], patch[key]) : patch[key];
  });
  return output;
}

async function readTree(db, path) {
  const prefix = path ? path + '/' : '';
  const rows = path
    ? await db.prepare('SELECT path, value FROM forum_data WHERE path = ? OR substr(path, 1, ?) = ?').bind(path, prefix.length, prefix).all()
    : await db.prepare('SELECT path, value FROM forum_data').all();
  const found = rows.results || [];
  let root;
  const exact = found.find(function (row) { return row.path === path; });
  if (exact) root = JSON.parse(exact.value);
  for (const row of found) {
    if (row.path === path) continue;
    const relative = path ? row.path.slice(prefix.length) : row.path;
    const segments = relative.split('/');
    const value = JSON.parse(row.value);
    if (root == null || typeof root !== 'object' || Array.isArray(root)) root = {};
    let cursor = root;
    for (let index = 0; index < segments.length - 1; index++) {
      const segment = segments[index];
      if (!cursor[segment] || typeof cursor[segment] !== 'object' || Array.isArray(cursor[segment])) cursor[segment] = {};
      cursor = cursor[segment];
    }
    cursor[segments[segments.length - 1]] = value;
  }
  return root === undefined ? null : root;
}

async function writeTree(db, path, value) {
  const prefix = path ? path + '/' : '';
  if (path) await db.prepare('DELETE FROM forum_data WHERE path = ? OR substr(path, 1, ?) = ?').bind(path, prefix.length, prefix).run();
  else await db.prepare('DELETE FROM forum_data').run();
  if (value !== null && value !== undefined) {
    await db.prepare('INSERT INTO forum_data (path, value, updated_at) VALUES (?, ?, ?)').bind(path, JSON.stringify(value), Date.now()).run();
  }
}

async function isAdmin(db, claims, env) {
  if ((claims.email || '').toLowerCase() === (env.BOOTSTRAP_ADMIN_EMAIL || '').toLowerCase() && claims.email_verified === true) return true;
  const row = await db.prepare('SELECT value FROM forum_data WHERE path = ?').bind('adminsByUid/' + claims.sub).first();
  return !!row && JSON.parse(row.value) === true;
}

function selfPath(path, root, uid) { return path === root + '/' + uid || path.startsWith(root + '/' + uid + '/'); }

async function authorizeRead(path, claims, db, env) {
  if (path === 'categories' || path.startsWith('categories/') || path === 'topics' || path.startsWith('topics/') || path === 'stats/memberCount') return true;
  if (!claims) return false;
  if (selfPath(path, 'profiles', claims.sub) || selfPath(path, 'rolesByUid', claims.sub) || selfPath(path, 'adminsByUid', claims.sub)) return true;
  return await isAdmin(db, claims, env);
}

async function authorizeWrite(path, op, value, claims, db, env) {
  if (!claims) return false;
  const admin = await isAdmin(db, claims, env);
  if (admin) return true;
  if (selfPath(path, 'profiles', claims.sub) && path.split('/').length === 2) return true;
  if (path === 'topics' && op === 'push' && value && value.authorUid === claims.sub) return true;
  const replyMatch = path.match(/^topics\/([^/]+)\/replies$/);
  if (replyMatch && op === 'push' && value && value.authorUid === claims.sub) return true;
  return false;
}

export default {
  async fetch(request, env) {
    const requestOrigin = request.headers.get('origin') || '';
    const allowedOrigin = env.ALLOWED_ORIGIN || 'https://forum.upacreek.space';
    if (requestOrigin && requestOrigin !== allowedOrigin) return json({ error: 'cors/origin-not-allowed' }, 403, allowedOrigin);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: {
      'access-control-allow-origin': allowedOrigin,
      'access-control-allow-methods': 'GET, PUT, OPTIONS',
      'access-control-allow-headers': 'authorization, content-type',
      'access-control-max-age': '86400',
      'vary': 'Origin'
    } });
    if (new URL(request.url).pathname !== '/db') return json({ error: 'not-found' }, 404, allowedOrigin);
    if (request.method !== 'GET' && request.method !== 'PUT') return json({ error: 'method-not-allowed' }, 405, allowedOrigin);
    try {
      const url = new URL(request.url);
      const path = cleanPath(url.searchParams.get('path') || '');
      let claims = null;
      const authorization = request.headers.get('authorization') || '';
      if (authorization.startsWith('Bearer ')) claims = await verifyFirebaseToken(authorization.slice(7), env.FIREBASE_PROJECT_ID);
      if (request.method === 'GET') {
        if (!await authorizeRead(path, claims, env.DB, env)) return json({ error: 'permission-denied', code: 'database/permission-denied' }, 403, allowedOrigin);
        return json({ value: await readTree(env.DB, path) }, 200, allowedOrigin);
      }
      const bodyText = await request.text();
      if (bodyText.length > 50000) return json({ error: 'payload-too-large' }, 413, allowedOrigin);
      const body = bodyText ? JSON.parse(bodyText) : {};
      const operation = body.op;
      if (!['set', 'update', 'push', 'remove'].includes(operation)) return json({ error: 'invalid-operation' }, 400, allowedOrigin);
      if (!await authorizeWrite(path, operation, body.value, claims, env.DB, env)) return json({ error: 'permission-denied', code: 'database/permission-denied' }, 403, allowedOrigin);
      if (operation === 'remove' || (operation === 'set' && body.value == null)) await writeTree(env.DB, path, null);
      else if (operation === 'set') await writeTree(env.DB, path, body.value);
      else if (operation === 'update') await writeTree(env.DB, path, deepMerge(await readTree(env.DB, path), body.value || {}));
      else {
        const key = crypto.randomUUID().replace(/-/g, '').slice(0, 20);
        await writeTree(env.DB, path ? path + '/' + key : key, body.value);
        return json({ key: key }, 200, allowedOrigin);
      }
      return json({ ok: true }, 200, allowedOrigin);
    } catch (error) {
      const code = error && error.message && error.message.startsWith('auth/') ? error.message : 'database/request-failed';
      const status = code === 'auth/invalid-token' || code === 'auth/token-expired' ? 401 : 400;
      return json({ error: code, code: code }, status, allowedOrigin);
    }
  }
};

