const SESSION_DAYS = 30;
const ITERATIONS = 100000;
const FORUM_LAYOUT_VERSION = 5;
const DEFAULT_FORUMS = {
  main: ['Новости и информация', 'Технический раздел', 'Правила проекта', 'Амнистии', 'Предложения по улучшению игры (мода)'],
  servers: ['Сервера Upacreek RP', 'Сервера Upacreek Online'],
  other: ['Игровое комьюнити']
};
const SERVER_NAMES = ['Phoenix', 'Tucson', 'Scottdale', 'Chandler', 'Brainburg', 'Saint Rose', 'Mesa', 'Red-Rock', 'Yuma', 'Surprise', 'Prescott', 'Glendale', 'Kingman', 'Winslow', 'Payson', 'Gilbert', 'Show Low', 'Casa-Grande', 'Page', 'Sun-City', 'Queen-Creek', 'Sedona', 'Holiday', 'Wednesday', 'Yava', 'Faraway', 'Bumble Bee', 'Christmas', 'Mirage', 'Love', 'Drake', 'Space', 'Home'];
const BUILTIN_SUBFORUMS = Object.fromEntries(SERVER_NAMES.map(function (name, index) {
  const id = 'server-' + String(index + 1).padStart(2, '0') + '-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return [id, { categoryId: 'servers', forum: 'Сервера Upacreek RP' }];
}));
let schemaPromise = null;

function json(value, status, origin) {
  return new Response(JSON.stringify(value), { status: status || 200, headers: {
    'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
    'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type', 'vary': 'Origin'
  }});
}
function fail(code, status) { const error = new Error(code); error.status = status || 400; throw error; }
async function ensureSchema(db) {
  if (!schemaPromise) schemaPromise = (async function () {
    await db.prepare('CREATE TABLE IF NOT EXISTS forum_data(path TEXT PRIMARY KEY NOT NULL,value TEXT NOT NULL,updated_at INTEGER NOT NULL)').run();
    await db.prepare('CREATE INDEX IF NOT EXISTS forum_data_updated_at ON forum_data(updated_at)').run();
    await db.prepare("CREATE TABLE IF NOT EXISTS auth_users(uid TEXT PRIMARY KEY NOT NULL,email TEXT NOT NULL COLLATE NOCASE UNIQUE,display_name TEXT NOT NULL DEFAULT '',password_salt TEXT NOT NULL,password_hash TEXT NOT NULL,created_at INTEGER NOT NULL)").run();
    await db.prepare('CREATE TABLE IF NOT EXISTS auth_sessions(token_hash TEXT PRIMARY KEY NOT NULL,uid TEXT NOT NULL,expires_at INTEGER NOT NULL,created_at INTEGER NOT NULL)').run();
    await db.prepare('CREATE INDEX IF NOT EXISTS auth_sessions_uid ON auth_sessions(uid)').run();
    await db.prepare('CREATE INDEX IF NOT EXISTS auth_sessions_expires_at ON auth_sessions(expires_at)').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS auth_login_attempts(bucket TEXT PRIMARY KEY NOT NULL,count INTEGER NOT NULL,first_at INTEGER NOT NULL)').run();
  })();
  try { await schemaPromise; } catch (error) { schemaPromise = null; throw error; }
}
function bytesToHex(bytes) { return Array.from(bytes).map(function (b) { return b.toString(16).padStart(2, '0'); }).join(''); }
function hexToBytes(hex) { return Uint8Array.from(hex.match(/.{2}/g) || [], function (x) { return parseInt(x, 16); }); }
function randomHex(size) { const bytes = new Uint8Array(size); crypto.getRandomValues(bytes); return bytesToHex(bytes); }
async function digestHex(value) { return bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))); }
async function passwordHash(password, saltHex) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: hexToBytes(saltHex), iterations: ITERATIONS, hash: 'SHA-256' }, key, 256);
  return bytesToHex(new Uint8Array(bits));
}
function cleanPath(path) {
  if (typeof path !== 'string' || path.length > 500) fail('database/invalid-path');
  const cleaned = path.replace(/^\/+|\/+$/g, '');
  if (!cleaned) return '';
  if (cleaned.split('/').some(function (part) { return !part || part === '.' || part === '..' || /[.#$\[\]\u0000-\u001f]/.test(part); })) fail('database/invalid-path');
  return cleaned;
}
function deepMerge(base, patch) {
  if (!base || typeof base !== 'object' || Array.isArray(base) || !patch || typeof patch !== 'object' || Array.isArray(patch)) return patch;
  const output = Object.assign({}, base);
  Object.keys(patch).forEach(function (key) { output[key] = patch[key] && typeof patch[key] === 'object' && !Array.isArray(patch[key]) ? deepMerge(output[key], patch[key]) : patch[key]; });
  return output;
}
async function readTree(db, path) {
  const prefix = path ? path + '/' : '';
  const rows = path ? await db.prepare('SELECT path, value FROM forum_data WHERE path = ? OR substr(path, 1, ?) = ?').bind(path, prefix.length, prefix).all() : await db.prepare('SELECT path, value FROM forum_data').all();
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
    for (let i = 0; i < segments.length - 1; i++) { const segment = segments[i]; if (!cursor[segment] || typeof cursor[segment] !== 'object' || Array.isArray(cursor[segment])) cursor[segment] = {}; cursor = cursor[segment]; }
    cursor[segments[segments.length - 1]] = value;
  }
  return root === undefined ? null : root;
}
async function writeTree(db, path, value) {
  const prefix = path ? path + '/' : '';
  if (path) await db.prepare('DELETE FROM forum_data WHERE path = ? OR substr(path, 1, ?) = ?').bind(path, prefix.length, prefix).run(); else await db.prepare('DELETE FROM forum_data').run();
  if (value !== null && value !== undefined) await db.prepare('INSERT INTO forum_data(path,value,updated_at) VALUES(?,?,?)').bind(path, JSON.stringify(value), Date.now()).run();
}
async function sessionUser(request, db) {
  const header = request.headers.get('authorization') || '';
  if (!header.startsWith('Bearer ')) return null;
  const tokenHash = await digestHex(header.slice(7));
  const row = await db.prepare('SELECT u.uid,u.email,u.display_name FROM auth_sessions s JOIN auth_users u ON u.uid=s.uid WHERE s.token_hash=? AND s.expires_at>?').bind(tokenHash, Date.now()).first();
  return row ? { sub: row.uid, email: row.email, displayName: row.display_name } : null;
}
async function isAdmin(db, user, env) {
  if (!user) return false;
  const row = await db.prepare('SELECT value FROM forum_data WHERE path=?').bind('adminsByUid/' + user.sub).first();
  return !!row && JSON.parse(row.value) === true;
}
function selfPath(path, root, uid) { return path === root + '/' + uid || path.startsWith(root + '/' + uid + '/'); }
async function forumPolicy(db, categoryId, forumName) {
  const categories = await readTree(db, 'categories') || {};
  const seededLayout = categories.layoutVersion === FORUM_LAYOUT_VERSION;
  const category = seededLayout ? categories[categoryId] : (DEFAULT_FORUMS[categoryId] ? { forums: DEFAULT_FORUMS[categoryId].map(function (name) { return [name, '']; }), forumSettings: {} } : null);
  const exists = !!category && Array.isArray(category.forums) && category.forums.some(function (forum) { return Array.isArray(forum) && forum[0] === forumName; });
  const settings = category && category.forumSettings && category.forumSettings[forumName] || {};
  return { exists: exists, settings: settings };
}
async function authorizeRead(path, user, db, env) {
  if (path === 'categories' || path.startsWith('categories/') || path === 'topics' || path.startsWith('topics/') || path === 'subforums' || path.startsWith('subforums/') || path === 'stats/memberCount') return true;
  if (!user) return false;
  if (selfPath(path, 'profiles', user.sub) || selfPath(path, 'rolesByUid', user.sub) || selfPath(path, 'adminsByUid', user.sub)) return true;
  return isAdmin(db, user, env);
}
async function authorizeWrite(path, op, value, user, db, env) {
  if (!user) return false;
  if (await isAdmin(db, user, env)) return true;
  if (selfPath(path, 'profiles', user.sub) && path.split('/').length === 2) return true;
  if (path === 'subforums' && op === 'push' && value && value.authorUid === user.sub) {
    const title = String(value.title || '').trim();
    const description = String(value.description || '').trim();
    const policy = await forumPolicy(db, value.categoryId, value.forum);
    return title.length >= 2 && title.length <= 70 && description.length <= 260 && policy.exists && policy.settings.allowSubforums !== false;
  }
  if (path === 'topics' && op === 'push' && value && value.authorUid === user.sub) {
    const policy = await forumPolicy(db, value.categoryId, value.forum);
    if (!policy.exists || policy.settings.allowTopics === false) return false;
    if (policy.settings.allowSubforums === false) return !value.subforumId;
    if (!value.subforumId) return false;
    const subforum = await readTree(db, 'subforums/' + value.subforumId) || BUILTIN_SUBFORUMS[value.subforumId];
    return !!subforum && subforum.categoryId === value.categoryId && subforum.forum === value.forum;
  }
  if (/^topics\/[^/]+\/replies$/.test(path) && op === 'push' && value && value.authorUid === user.sub) return true;
  return false;
}
function publicUser(user) { return { uid: user.uid, email: user.email, displayName: user.display_name || '' }; }
async function authRoute(request, url, env, origin) {
  const db = env.DB;
  const route = url.pathname;
  const body = request.method === 'POST' ? await request.json().catch(function () { return {}; }) : {};
  if (route === '/auth/register' && request.method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const displayName = String(body.displayName || '').trim().slice(0, 40);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) fail('auth/invalid-email');
    if (password.length < 8 || password.length > 128) fail('auth/weak-password');
    const uid = crypto.randomUUID();
    const salt = randomHex(16);
    const hash = await passwordHash(password, salt);
    try { await db.prepare('INSERT INTO auth_users(uid,email,display_name,password_salt,password_hash,created_at) VALUES(?,?,?,?,?,?)').bind(uid,email,displayName,salt,hash,Date.now()).run(); }
    catch (_) { fail('auth/email-already-in-use', 409); }
    const session = randomHex(32);
    await db.prepare('INSERT INTO auth_sessions(token_hash,uid,expires_at,created_at) VALUES(?,?,?,?)').bind(await digestHex(session),uid,Date.now()+SESSION_DAYS*86400000,Date.now()).run();
    return json({ token: session, user: { uid: uid, email: email, displayName: displayName }, admin: false }, 201, origin);
  }
  if (route === '/auth/login' && request.method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const clientIp = request.headers.get('cf-connecting-ip') || 'unknown';
    const bucket = await digestHex(email + '|' + clientIp);
    const attempts = await db.prepare('SELECT count,first_at FROM auth_login_attempts WHERE bucket=?').bind(bucket).first();
    if (attempts && Date.now() - attempts.first_at < 15 * 60 * 1000 && attempts.count >= 10) fail('auth/too-many-requests',429);
    if (!attempts || Date.now() - attempts.first_at >= 15 * 60 * 1000) await db.prepare('INSERT INTO auth_login_attempts(bucket,count,first_at) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=1,first_at=excluded.first_at').bind(bucket,Date.now()).run();
    else await db.prepare('UPDATE auth_login_attempts SET count=count+1 WHERE bucket=?').bind(bucket).run();
    const row = await db.prepare('SELECT uid,email,display_name,password_salt,password_hash FROM auth_users WHERE email=?').bind(email).first();
    const candidate = row ? await passwordHash(String(body.password || ''), row.password_salt) : await passwordHash(String(body.password || ''), '00000000000000000000000000000000');
    if (!row || candidate !== row.password_hash) fail('auth/invalid-credential', 401);
    await db.prepare('DELETE FROM auth_login_attempts WHERE bucket=?').bind(bucket).run();
    const session = randomHex(32);
    await db.prepare('INSERT INTO auth_sessions(token_hash,uid,expires_at,created_at) VALUES(?,?,?,?)').bind(await digestHex(session),row.uid,Date.now()+SESSION_DAYS*86400000,Date.now()).run();
    const user = { sub: row.uid, email: row.email };
    return json({ token: session, user: publicUser(row), admin: await isAdmin(db,user,env) }, 200, origin);
  }
  const user = await sessionUser(request, db);
  if (!user) fail('auth/unauthenticated', 401);
  if (route === '/auth/me' && request.method === 'GET') return json({ user: { uid: user.sub, email: user.email, displayName: user.displayName }, admin: await isAdmin(db,user,env) }, 200, origin);
  if (route === '/auth/profile' && request.method === 'POST') {
    const displayName = String(body.displayName || '').trim().slice(0,40);
    await db.prepare('UPDATE auth_users SET display_name=? WHERE uid=?').bind(displayName,user.sub).run();
    return json({ user: { uid: user.sub, email: user.email, displayName: displayName } },200,origin);
  }
  if (route === '/auth/logout' && request.method === 'POST') {
    const token = (request.headers.get('authorization') || '').slice(7);
    if (token) await db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').bind(await digestHex(token)).run();
    return json({ok:true},200,origin);
  }
  fail('not-found',404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const allowedOrigin = env.ALLOWED_ORIGIN || 'https://forum.upacreek.space';
    const origin = request.headers.get('origin') || allowedOrigin;
    if (request.headers.get('origin') && request.headers.get('origin') !== allowedOrigin) return json({error:'cors/origin-not-allowed'},403,allowedOrigin);
    if (request.method === 'OPTIONS') return new Response(null,{status:204,headers:{'access-control-allow-origin':allowedOrigin,'access-control-allow-methods':'GET, POST, PUT, OPTIONS','access-control-allow-headers':'authorization, content-type','access-control-max-age':'86400','vary':'Origin'}});
    try {
      await ensureSchema(env.DB);
      if (url.pathname.startsWith('/auth/')) return await authRoute(request,url,env,allowedOrigin);
      if (url.pathname !== '/db') return json({error:'not-found'},404,allowedOrigin);
      if (request.method !== 'GET' && request.method !== 'PUT') return json({error:'method-not-allowed'},405,allowedOrigin);
      const path = cleanPath(url.searchParams.get('path') || '');
      const user = await sessionUser(request,env.DB);
      if (request.method === 'GET') {
        if (!await authorizeRead(path,user,env.DB,env)) return json({error:'permission-denied',code:'database/permission-denied'},403,allowedOrigin);
        return json({value:await readTree(env.DB,path)},200,allowedOrigin);
      }
      const text = await request.text();
      if (text.length > 50000) fail('payload-too-large',413);
      const body = text ? JSON.parse(text) : {};
      if (!['set','update','push','remove'].includes(body.op)) fail('invalid-operation');
      if (!await authorizeWrite(path,body.op,body.value,user,env.DB,env)) return json({error:'permission-denied',code:'database/permission-denied'},403,allowedOrigin);
      if (body.op === 'remove' || (body.op === 'set' && body.value == null)) await writeTree(env.DB,path,null);
      else if (body.op === 'set') await writeTree(env.DB,path,body.value);
      else if (body.op === 'update') await writeTree(env.DB,path,deepMerge(await readTree(env.DB,path),body.value || {}));
      else { const key = crypto.randomUUID().replace(/-/g,'').slice(0,20); await writeTree(env.DB,path ? path+'/'+key : key,body.value); return json({key:key},200,allowedOrigin); }
      return json({ok:true},200,allowedOrigin);
    } catch (error) {
      const code = error && error.message || 'request-failed';
      return json({error:code,code:code},error.status || (code.startsWith('auth/') ? 401 : 400),allowedOrigin);
    }
  }
};

