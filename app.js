import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';
import { getDatabase, ref, get, set, update, push, remove, onValue } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js';
import { updateProfile } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';
import { firebaseConfig } from './firebase-config.js';

const INITIAL_ADMIN = 'gmeilkom2@gmail.com';
const assignableRoles = ['Лидер FIB', 'FIB', 'Лидер EMC', 'EMC', 'Лидер CPD', 'CPD', 'Лидер CSD', 'CSD', 'Специальный Администратор', 'Администратор', 'Главный разработчик', 'Разработчик'];
const defaults = [
  { id: 'news', title: 'НОВОСТИ И ИНФОРМАЦИЯ', icon: '◉', forums: [['Обновления Upacreek', 'Новости проекта, патчноуты и планы команды.'], ['Правила проекта', 'Правила форума и игрового сообщества.'], ['События и конкурсы', 'Анонсы мероприятий и итоги конкурсов.']] },
  { id: 'community', title: 'СООБЩЕСТВО', icon: '✳', forums: [['Общий раздел', 'Знакомься, общайся и делись впечатлениями.'], ['Предложения по улучшению', 'Идеи, которые помогут сделать проект лучше.'], ['Вопросы и помощь', 'Задай вопрос игрокам и команде проекта.'], ['Поиск команды', 'Найди друзей и компанию для игры.']] },
  { id: 'game', title: 'ИГРОВЫЕ ОБРАЩЕНИЯ', icon: '⌁', forums: [['Жалобы на игроков', 'Сообщи о нарушении правил игроком.'], ['Жалобы на администрацию', 'Обращения по работе администрации проекта.'], ['Жалобы на лидеров', 'Обращения по работе лидеров организаций.'], ['Заявки и обращения', 'Игровые заявки и вопросы к команде.'], ['Обжалование наказания', 'Обсуди выданное игровое наказание.']] },
  { id: 'organizations', title: 'ОРГАНИЗАЦИИ', icon: '⚑', forums: [['FIB', 'Новости, набор и обсуждения организации FIB.'], ['EMC', 'Новости, набор и обсуждения организации EMC.'], ['CPD', 'Новости, набор и обсуждения организации CPD.'], ['CSD', 'Новости, набор и обсуждения организации CSD.'], ['Заявки на лидерство', 'Обсуждение набора и заявок на лидерские посты.']] },
  { id: 'offtopic', title: 'ОБЩЕНИЕ И ТВОРЧЕСТВО', icon: '✦', forums: [['Медиа и творчество', 'Скриншоты, видео, арты и истории игроков.'], ['Свободная тема', 'Общение на любые темы.']] }
];
let db = null;
let auth = null;
let user = null;
let isAdmin = false;
let categories = defaults.slice();
const openCategories = new Set();
let topics = {};
let currentForum = null;
let currentTopicId = null;
let profileData = {};
let assignedRole = '';
const $ = function (selector) { return document.querySelector(selector); };
const escapeHtml = function (value) {
  const chars = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) { return chars[ch]; });
};
function topicActivity(topic) {
  return Object.values(topic.replies || {}).reduce(function (latest, reply) { return Math.max(latest, reply.createdAt || 0); }, topic.updatedAt || topic.createdAt || 0);
}
function subsectionCountLabel(value) {
  const lastTwo = value % 100;
  const last = value % 10;
  const noun = last === 1 && lastTwo !== 11 ? 'подраздел' : last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? 'подраздела' : 'подразделов';
  return String(value) + ' ' + noun.toUpperCase();
}
function mergeCategories(saved) {
  const stored = saved || {};
  const merged = defaults.map(function (base) {
    const old = stored[base.id] || {};
    const oldForums = Array.isArray(old.forums) ? old.forums : [];
    const seen = new Set(oldForums.map(function (forum) { return forum[0]; }));
    return Object.assign({}, base, old, { forums: oldForums.concat(base.forums.filter(function (forum) { return !seen.has(forum[0]); })) });
  });
  Object.entries(stored).forEach(function (entry) {
    if (!defaults.some(function (base) { return base.id === entry[0]; })) merged.push(Object.assign({ id: entry[0] }, entry[1]));
  });
  return merged;
}
function toast(message) {
  const box = $('#toast');
  if (!box) return;
  box.textContent = message;
  box.classList.add('show');
  window.setTimeout(function () { box.classList.remove('show'); }, 3500);
}
function render() {
  const root = $('#categoryList');
  if (!root) return;
  root.innerHTML = '';
  let total = 0;
  categories.forEach(function (category) {
    const section = document.createElement('section');
    section.className = 'category';
    const heading = document.createElement('button');
    heading.className = 'category-title';
    heading.type = 'button';
    heading.setAttribute('aria-expanded', openCategories.has(category.id) ? 'true' : 'false');
    heading.setAttribute('aria-label', (openCategories.has(category.id) ? 'Свернуть раздел ' : 'Открыть раздел ') + category.title);
    const title = document.createElement('span');
    title.textContent = category.title;
    const count = document.createElement('small');
    count.textContent = subsectionCountLabel((category.forums || []).length);
    const chevron = document.createElement('span');
    chevron.className = 'category-chevron';
    chevron.textContent = '⌄';
    heading.append(title, count, chevron);
    heading.onclick = function () {
      if (openCategories.has(category.id)) openCategories.delete(category.id);
      else openCategories.add(category.id);
      render();
    };
    section.appendChild(heading);
    section.classList.toggle('open', openCategories.has(category.id));
    const body = document.createElement('div');
    body.className = 'category-body';
    (category.forums || []).forEach(function (forum) {
      const matchingEntries = Object.entries(topics).filter(function (entry) { return entry[1].categoryId === category.id && entry[1].forum === forum[0]; }).sort(function (a, b) { return topicActivity(b[1]) - topicActivity(a[1]); });
      const matching = matchingEntries.map(function (entry) { return entry[1]; });
      total += matching.length;
      const row = document.createElement('div');
      row.className = 'forum-row';
      let previews = '';
      matchingEntries.slice(0, 2).forEach(function (entry) {
        const topic = entry[1];
        const topicId = entry[0];
        previews += '<button class="topic-preview" data-topic-id="' + escapeHtml(topicId || '') + '">↳ <b>' + escapeHtml(topic.title) + '</b> · ' + escapeHtml(topic.authorName || 'Игрок') + '</button>';
      });
      const latest = matchingEntries[0];
      const replyCount = matching.reduce(function (sum, topic) { return sum + Object.keys(topic.replies || {}).length; }, 0);
      const latestReply = latest ? Object.values(latest[1].replies || {}).sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); })[0] : null;
      const latestAuthor = latestReply ? latestReply.authorName || 'Игрок' : latest ? latest[1].authorName || 'Игрок' : '';
      const latestMarkup = latest ? '<div class="forum-last"><span>ПОСЛЕДНЯЯ ТЕМА</span><b>' + escapeHtml(latest[1].title || 'Обсуждение') + '</b><small>' + escapeHtml(latestAuthor) + ' · ' + new Date(topicActivity(latest[1])).toLocaleDateString('ru-RU') + '</small></div>' : '<div class="forum-last forum-empty-last"><span>ПОСЛЕДНЯЯ ТЕМА</span><small>Пока нет обсуждений</small></div>';
      row.innerHTML = '<div class="forum-icon">' + escapeHtml(category.icon || '◉') + '</div>' +
        '<div class="forum-main"><button class="forum-open" data-category-id="' + escapeHtml(category.id) + '" data-forum-name="' + escapeHtml(forum[0]) + '"><h3>' + escapeHtml(forum[0]) + '</h3><p>' + escapeHtml(forum[1] || 'Общение и новости сообщества Upacreek RP.') + '</p></button>' + (previews ? '<div class="forum-previews">' + previews + '</div>' : '') + '</div>' +
        latestMarkup + '<div class="forum-count"><b>' + matching.length + '</b>тем<br>' + replyCount + ' ответов</div>';
      row.querySelector('.forum-open').onclick = function () { openForumDialog(category.id, forum[0]); };
      row.querySelectorAll('[data-topic-id]').forEach(function (button) {
        button.onclick = function (event) { event.stopPropagation(); openTopic(button.dataset.topicId); };
      });
      body.appendChild(row);
    });
    section.appendChild(body);
    root.appendChild(section);
  });
  if ($('#statTopics')) $('#statTopics').textContent = total.toLocaleString('ru-RU');
  if ($('#statMembers')) $('#statMembers').textContent = user ? '1+' : '—';
}
function openForumDialog(categoryId, forumName) {
  currentForum = { categoryId: categoryId, forum: forumName };
  const category = categories.find(function (item) { return item.id === categoryId; });
  $('#forumEyebrow').textContent = category ? category.title : 'РАЗДЕЛ ФОРУМА';
  $('#forumTitle').textContent = forumName;
  const list = $('#forumTopics');
  const rows = Object.entries(topics).filter(function (entry) { return entry[1].categoryId === categoryId && entry[1].forum === forumName; });
  list.innerHTML = rows.length ? rows.map(function (entry) {
    return '<button class="topic-card" data-open-topic="' + escapeHtml(entry[0]) + '"><b>' + escapeHtml(entry[1].title) + '</b><span>' + escapeHtml(entry[1].authorName || 'Игрок') + ' · ' + new Date(entry[1].createdAt || 0).toLocaleDateString('ru-RU') + '</span></button>';
  }).join('') : '<p class="empty-topics">Пока нет тем. Создай первую!</p>';
  list.querySelectorAll('[data-open-topic]').forEach(function (button) { button.onclick = function () { openTopic(button.dataset.openTopic); }; });
  $('#forumDialog').showModal();
}
function openTopic(topicId) {
  const topic = topics[topicId];
  if (!topic) { toast('Эта тема уже недоступна.'); return; }
  currentTopicId = topicId;
  $('#readTopicForum').textContent = topic.forum || 'ФОРУМ';
  $('#readTopicTitle').textContent = topic.title || 'Тема';
  $('#readTopicBody').textContent = topic.body || '';
  renderReplies(topic);
  if ($('#forumDialog').open) $('#forumDialog').close();
  $('#readTopicDialog').showModal();
}
function renderReplies(topic) {
  const replies = Object.entries(topic.replies || {}).sort(function (a, b) { return (a[1].createdAt || 0) - (b[1].createdAt || 0); });
  $('#topicReplies').innerHTML = replies.length ? replies.map(function (entry) {
    return '<article class="reply"><b>' + escapeHtml(entry[1].authorName || 'Игрок') + '</b><p>' + escapeHtml(entry[1].body || '') + '</p></article>';
  }).join('') : '<p class="empty-topics">Ответов пока нет.</p>';
  $('#replyForm').hidden = !user;
  if (!user) $('#topicReplies').insertAdjacentHTML('beforeend', '<p class="reply-signin">Чтобы ответить, войди через Google.</p>');
}
function updateAccount() {
  const area = $('#account');
  if (!area) return;
  if (!user) {
    area.innerHTML = '<button class="login" id="loginBtn">Войти / зарегистрироваться <span>↗</span></button>';
    $('#loginBtn').onclick = login;
    $('#adminEntry').hidden = true;
    return;
  }
  area.innerHTML = '<button class="login" id="profileBtn">' + escapeHtml(profileData.displayName || user.displayName || user.email) + '　↗</button>';
  $('#profileBtn').onclick = openProfile;
  $('#adminEntry').hidden = !isAdmin;
  $('#statMembers').textContent = '1+';
}
function openProfile() {
  if (!user) { login(); return; }
  $('#profileName').value = profileData.displayName || user.displayName || '';
  $('#profileBio').value = profileData.bio || '';
  $('#profileRole').textContent = 'Роль: ' + (assignedRole || 'Игрок');
  $('#profileDialog').showModal();
}
$('#profileClose').onclick = function () { $('#profileDialog').close(); };
$('#profileForm').onsubmit = async function (event) {
  event.preventDefault();
  if (!user || !db) { toast('Войди через Google, чтобы сохранить профиль.'); return; }
  const displayName = $('#profileName').value.trim();
  const bio = $('#profileBio').value.trim();
  try {
    await updateProfile(user, { displayName: displayName });
    await update(ref(db, 'profiles/' + user.uid), { email: user.email || '', displayName: displayName, bio: bio, lastSeenAt: Date.now() });
    profileData = Object.assign({}, profileData, { email: user.email || '', displayName: displayName, bio: bio });
    updateAccount();
    $('#profileDialog').close();
    toast('Профиль сохранён.');
  } catch (error) { toast('Не удалось сохранить профиль (' + (error.code || 'ошибка') + ').'); }
};
$('#logoutBtn').onclick = function () { signOut(auth); };
async function login() {
  if (!auth) { toast('Сервис входа сейчас недоступен. Попробуйте обновить страницу.'); return; }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    await signInWithPopup(auth, provider);
  } catch (error) {
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/web-storage-unsupported'].includes(error.code)) {
      try { await signInWithRedirect(auth, provider); return; } catch (redirectError) { error = redirectError; }
    }
    const messages = {
      'auth/popup-closed-by-user': 'Окно входа закрыто. Нажмите кнопку и повторите вход.',
      'auth/unauthorized-domain': 'Домен форума не разрешён в Firebase Authentication.',
      'auth/operation-not-allowed': 'В Firebase выключен вход через Google.',
      'auth/network-request-failed': 'Не удалось подключиться к Firebase. Проверьте интернет.'
    };
    toast(messages[error.code] || 'Не удалось войти через Google (' + (error.code || 'ошибка') + ').');
  }
}
function openTopicDialog() {
  if (!user) { toast('Первый вход через Google создаёт аккаунт.'); login(); return; }
  const select = $('#topicCategory');
  select.innerHTML = '';
  categories.forEach(function (category) {
    (category.forums || []).forEach(function (forum) {
      const option = document.createElement('option');
      option.value = category.id + '|' + forum[0];
      option.textContent = category.title + ' — ' + forum[0];
      select.appendChild(option);
    });
  });
  $('#topicDialog').showModal();
}
$('#newTopicBtn').onclick = openTopicDialog;
const sideJoinButton = $('#sideJoin');
if (sideJoinButton) sideJoinButton.onclick = login;
$('#forumClose').onclick = function () { $('#forumDialog').close(); };
$('#forumNewTopic').onclick = function () {
  $('#forumDialog').close();
  openTopicDialog();
  if (currentForum) $('#topicCategory').value = currentForum.categoryId + '|' + currentForum.forum;
};
$('#readTopicClose').onclick = function () { $('#readTopicDialog').close(); };
$('#replyForm').onsubmit = async function (event) {
  event.preventDefault();
  if (!db || !user || !currentTopicId) { toast('Войди через Google, чтобы ответить.'); return; }
  const body = $('#replyBody').value.trim();
  if (!body) return;
  try {
    await push(ref(db, 'topics/' + currentTopicId + '/replies'), { body: body, authorName: profileData.displayName || user.displayName || user.email, authorUid: user.uid, createdAt: Date.now() });
    $('#replyBody').value = '';
    toast('Ответ опубликован.');
  } catch (error) { toast('Не удалось отправить ответ (' + (error.code || 'ошибка') + ').'); }
};
$('#loginBtn').onclick = login;
$('#topicForm').onsubmit = async function (event) {
  event.preventDefault();
  if (!db || !user) { toast('Войдите через Google, чтобы опубликовать тему.'); return; }
  const parts = $('#topicCategory').value.split('|');
  const topic = { categoryId: parts[0], forum: parts.slice(1).join('|'), title: $('#topicTitle').value.trim(), body: $('#topicBody').value.trim(), authorName: profileData.displayName || user.displayName || user.email, authorUid: user.uid, createdAt: Date.now() };
  try {
    await push(ref(db, 'topics'), topic);
    event.target.reset();
    $('#topicDialog').close();
    toast('Тема опубликована.');
  } catch (error) { toast('Не удалось опубликовать тему (' + (error.code || 'ошибка') + ').'); }
};
$('#adminBtn').onclick = function () { $('#adminDialog').showModal(); showAdminTab('overview'); };
$('#adminClose').onclick = function () { $('#adminDialog').close(); };
document.querySelectorAll('.tab').forEach(function (button) { button.onclick = function () { showAdminTab(button.dataset.tab); }; });
function showAdminTab(tab) {
  document.querySelectorAll('.tab').forEach(function (button) { button.classList.toggle('active', button.dataset.tab === tab); });
  const panel = $('#adminPanel');
  panel.className = 'admin-content';
  if (!isAdmin) { panel.textContent = 'Войдите под аккаунтом администратора.'; return; }
  if (tab === 'overview') {
    panel.innerHTML = '<p>Добро пожаловать, ' + escapeHtml(user.displayName || user.email) + '.</p>' +
      '<div class="admin-item"><span>Категорий форума</span><b>' + categories.length + '</b></div>' +
      '<div class="admin-item"><span>Тем в базе данных</span><b>' + Object.keys(topics).length + '</b></div>' +
      '<p>Управляйте разделами, темами и доступом во вкладках выше.</p>';
    return;
  }
  if (tab === 'admins') {
    panel.textContent = 'Загружаю список аккаунтов…';
    Promise.all([get(ref(db, 'adminsByUid')), get(ref(db, 'profiles'))]).then(function (results) {
      const adminMap = results[0].val() || {};
      const profileMap = results[1].val() || {};
      const rows = Object.entries(profileMap);
      let adminRows = '';
      Object.keys(adminMap).forEach(function (uid) {
        adminRows += '<div class="admin-item"><span>' + escapeHtml((profileMap[uid] && profileMap[uid].email) || uid) + '</span><button data-remove-admin="' + escapeHtml(uid) + '">Убрать доступ</button></div>';
      });
      panel.innerHTML = '<p>Выдать права можно аккаунту, который уже входил на форум через Google.</p>' +
        '<div class="admin-item"><span>' + INITIAL_ADMIN + '</span><b>главный администратор</b></div>' +
        (adminRows || '<p>Дополнительных администраторов пока нет.</p>') +
        '<div class="admin-actions"><input id="adminEmail" type="email" placeholder="почта Google аккаунта"><button class="create-topic" id="grantAdmin">Выдать доступ</button></div>' +
        '<p>Зарегистрировано аккаунтов: ' + rows.length + '.</p>';
      $('#grantAdmin').onclick = async function () {
        const email = $('#adminEmail').value.trim().toLowerCase();
        const match = rows.find(function (entry) { return (entry[1].email || '').toLowerCase() === email; });
        if (!email.includes('@')) { toast('Введите корректную почту.'); return; }
        if (email === INITIAL_ADMIN) { toast('Это главный администратор.'); return; }
        if (!match) { toast('Пользователь должен сначала войти на форум через Google.'); return; }
        try { await set(ref(db, 'adminsByUid/' + match[0]), true); toast('Права администратора выданы.'); showAdminTab('admins'); }
        catch (error) { toast('Не удалось выдать права (' + (error.code || 'ошибка') + ').'); }
      };
      panel.querySelectorAll('[data-remove-admin]').forEach(function (button) {
        button.onclick = async function () {
          try { await remove(ref(db, 'adminsByUid/' + button.dataset.removeAdmin)); showAdminTab('admins'); }
          catch (error) { toast('Не удалось убрать права (' + (error.code || 'ошибка') + ').'); }
        };
      });
    }).catch(function (error) { panel.textContent = 'Не удалось загрузить администраторов (' + (error.code || 'ошибка доступа') + ').'; });
    return;
  }
  if (tab === 'roles') {
    panel.textContent = 'Загружаю роли…';
    Promise.all([get(ref(db, 'profiles')), get(ref(db, 'rolesByUid'))]).then(function (results) {
      const profileMap = results[0].val() || {};
      const roleMap = results[1].val() || {};
      const users = Object.entries(profileMap);
      const options = users.map(function (entry) {
        const name = entry[1].displayName || entry[1].email || entry[0];
        return '<option value="' + escapeHtml(entry[0]) + '">' + escapeHtml(name) + '</option>';
      }).join('');
      const roleOptions = assignableRoles.map(function (role) { return '<option value="' + escapeHtml(role) + '">' + escapeHtml(role) + '</option>'; }).join('');
      const roleRows = Object.entries(roleMap).map(function (entry) {
        const account = profileMap[entry[0]] || {};
        return '<div class="admin-item"><span>' + escapeHtml(account.displayName || account.email || entry[0]) + '<small>' + escapeHtml(account.email || '') + '</small></span><b>' + escapeHtml(entry[1]) + '</b><button data-removerole="' + escapeHtml(entry[0]) + '">Снять роль</button></div>';
      }).join('');
      panel.innerHTML = '<p>Роли назначаются аккаунтам, которые уже входили на форум через Google.</p>' +
        (users.length ? '<div class="admin-actions"><select id="roleUser">' + options + '</select><select id="roleChoice">' + roleOptions + '</select><button class="create-topic" id="grantRole">Выдать роль</button></div>' : '<p>Сначала попроси пользователя войти на форум.</p>') +
        (roleRows || '<p>Назначенных ролей пока нет.</p>');
      if ($('#grantRole')) $('#grantRole').onclick = async function () {
        const uid = $('#roleUser').value;
        const role = $('#roleChoice').value;
        try { await set(ref(db, 'rolesByUid/' + uid), role); toast('Роль «' + role + '» выдана.'); showAdminTab('roles'); }
        catch (error) { toast('Не удалось выдать роль (' + (error.code || 'ошибка') + ').'); }
      };
      panel.querySelectorAll('[data-removerole]').forEach(function (button) {
        button.onclick = async function () {
          try { await remove(ref(db, 'rolesByUid/' + button.dataset.removerole)); toast('Роль снята.'); showAdminTab('roles'); }
          catch (error) { toast('Не удалось снять роль (' + (error.code || 'ошибка') + ').'); }
        };
      });
    }).catch(function (error) { panel.textContent = 'Не удалось загрузить роли (' + (error.code || 'ошибка доступа') + ').'; });
    return;
  }
  let categoryRows = '';
  categories.forEach(function (category) {
    categoryRows += '<div class="admin-item"><span>' + escapeHtml(category.title) + '</span><button data-delcat="' + escapeHtml(category.id) + '">Удалить</button></div>';
  });
  let topicRows = '';
  Object.entries(topics).forEach(function (entry) {
    topicRows += '<div class="admin-item"><span>' + escapeHtml(entry[1].title) + '</span><button data-deltopic="' + escapeHtml(entry[0]) + '">Удалить</button></div>';
  });
  panel.innerHTML = '<p>Управление разделами и обсуждениями.</p><div class="admin-actions"><input id="catTitle" placeholder="Название нового раздела"><button class="create-topic" id="addCategory">Добавить раздел</button></div>' + categoryRows + '<h3>Последние темы</h3>' + (topicRows || '<p>Тем пока нет.</p>');
  $('#addCategory').onclick = async function () {
    const title = $('#catTitle').value.trim();
    if (!title) return;
    try { await push(ref(db, 'categories'), { title: title, icon: '✦', forums: [['Общий раздел', 'Обсуждение и новости.']] }); toast('Раздел добавлен.'); }
    catch (error) { toast('Ошибка сохранения (' + (error.code || 'ошибка') + ').'); }
  };
  panel.querySelectorAll('[data-delcat]').forEach(function (button) {
    button.onclick = async function () {
      if (!confirm('Удалить раздел?')) return;
      try { await remove(ref(db, 'categories/' + button.dataset.delcat)); }
      catch (error) { toast('Не удалось удалить раздел (' + (error.code || 'ошибка') + ').'); }
    };
  });
  panel.querySelectorAll('[data-deltopic]').forEach(function (button) {
    button.onclick = async function () {
      if (!confirm('Удалить тему?')) return;
      try { await remove(ref(db, 'topics/' + button.dataset.deltopic)); }
      catch (error) { toast('Не удалось удалить тему (' + (error.code || 'ошибка') + ').'); }
    };
  });
}
function startFirebase() {
  if (!firebaseConfig || !firebaseConfig.apiKey) { toast('Firebase не настроен.'); return; }
  try {
    const app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getDatabase(app);
    getRedirectResult(auth).catch(function (error) { toast('Не удалось завершить вход (' + (error.code || 'ошибка') + ').'); });
    onValue(ref(db, 'categories'), function (snapshot) {
      categories = mergeCategories(snapshot.exists() ? snapshot.val() : null);
      render();
    }, function (error) { toast('Не удалось загрузить разделы (' + (error.code || 'ошибка') + ').'); });
    onValue(ref(db, 'topics'), function (snapshot) { topics = snapshot.val() || {}; render(); }, function (error) { toast('Не удалось загрузить темы (' + (error.code || 'ошибка') + ').'); });
    onAuthStateChanged(auth, async function (nextUser) {
      user = nextUser;
      isAdmin = !!user && (user.email || '').toLowerCase() === INITIAL_ADMIN;
      if (user) {
        try {
          const savedProfile = await get(ref(db, 'profiles/' + user.uid));
          profileData = savedProfile.val() || {};
          await update(ref(db, 'profiles/' + user.uid), { email: user.email || '', displayName: profileData.displayName || user.displayName || '', lastSeenAt: Date.now() });
          if (profileData.displayName) user.displayName = profileData.displayName;
          if (!isAdmin) isAdmin = (await get(ref(db, 'adminsByUid/' + user.uid))).val() === true;
          const roleSnapshot = await get(ref(db, 'rolesByUid/' + user.uid));
          assignedRole = roleSnapshot.val() || '';
          if (isAdmin) {
            const existing = await get(ref(db, 'categories'));
            if (!existing.exists()) await set(ref(db, 'categories'), Object.fromEntries(defaults.map(function (category) { return [category.id, { title: category.title, icon: category.icon, forums: category.forums }]; })));
          }
        } catch (error) { console.error('Firebase profile/admin check:', error.code); }
      } else { profileData = {}; assignedRole = ''; }
      if (user) {
        onValue(ref(db, 'rolesByUid/' + user.uid), function (snapshot) { assignedRole = snapshot.val() || ''; if ($('#profileDialog').open) $('#profileRole').textContent = 'Роль: ' + (assignedRole || 'Игрок'); }, function (error) { console.error('Firebase role check:', error.code); });
      }
      updateAccount();
      render();
    });
  } catch (error) { console.error(error); toast('Не удалось запустить Firebase. Проверьте настройки проекта.'); }
}
$('#menuBtn').onclick = function () { document.querySelector('.topbar nav').classList.toggle('menu-open'); };
render();
startFirebase();

