import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, sendEmailVerification, signOut, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';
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
let topics = {};
let currentCategoryId = null;
let currentForum = null;
let currentTopicId = null;
let profileData = {};
let assignedRole = '';
let memberCount = null;
let authMode = 'login';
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
    const group = document.createElement('section');
    group.className = 'category-directory';
    const heading = document.createElement('button');
    heading.type = 'button';
    heading.className = 'directory-heading';
    heading.innerHTML = '<span class="directory-heading-icon">' + escapeHtml(category.icon || '◉') + '</span><span>' + escapeHtml(category.title) + '</span><small>' + escapeHtml(subsectionCountLabel((category.forums || []).length)) + '</small><span class="directory-heading-arrow">↗</span>';
    heading.onclick = function () { openSection(category.id); };
    group.appendChild(heading);
    const rows = document.createElement('div');
    rows.className = 'directory-rows';
    (category.forums || []).forEach(function (forum) {
      const entries = Object.entries(topics).filter(function (entry) { return entry[1].categoryId === category.id && entry[1].forum === forum[0]; }).sort(function (a, b) { return topicActivity(b[1]) - topicActivity(a[1]); });
      const replies = entries.reduce(function (sum, entry) { return sum + Object.keys(entry[1].replies || {}).length; }, 0);
      const latest = entries[0];
      total += entries.length;
      const latestReply = latest ? Object.values(latest[1].replies || {}).sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); })[0] : null;
      const latestName = latestReply ? latestReply.authorName : latest ? latest[1].authorName : '';
      const latestMarkup = latest
        ? '<div class="directory-latest"><b>' + escapeHtml(latest[1].title || 'Обсуждение') + '</b><small>' + escapeHtml(latestName || 'Игрок') + ' · ' + new Date(topicActivity(latest[1])).toLocaleDateString('ru-RU') + '</small></div>'
        : '<div class="directory-latest muted">Пока нет тем</div>';
      const row = document.createElement('div');
      row.className = 'directory-row';
      row.innerHTML = '<span class="directory-forum-icon">' + escapeHtml(category.icon || '◉') + '</span><button class="directory-forum-name" type="button"><b>' + escapeHtml(forum[0]) + '</b><small>' + escapeHtml(forum[1] || 'Общение и новости сообщества Upacreek RP.') + '</small></button><span class="directory-numbers"><b>' + entries.length + '</b><small>тем</small></span><span class="directory-numbers"><b>' + replies + '</b><small>ответов</small></span>' + latestMarkup;
      row.querySelector('.directory-forum-name').onclick = function () { openForumDialog(category.id, forum[0]); };
      rows.appendChild(row);
    });
    group.appendChild(rows);
    root.appendChild(group);
  });
  if ($('#statTopics')) $('#statTopics').textContent = total.toLocaleString('ru-RU');
  const memberLabel = memberCount == null ? '—' : memberCount.toLocaleString('ru-RU');
  if ($('#statMembers')) $('#statMembers').textContent = memberLabel;
  if ($('#sideStatForums')) $('#sideStatForums').textContent = categories.reduce(function (sum, category) { return sum + (category.forums || []).length; }, 0).toLocaleString('ru-RU');
  if ($('#sideStatTopics')) $('#sideStatTopics').textContent = total.toLocaleString('ru-RU');
  if ($('#sideStatMembers')) $('#sideStatMembers').textContent = memberLabel;
  renderRecentTopics();
}
function renderRecentTopics() {
  const root = $('#recentTopics');
  if (!root) return;
  const recent = Object.entries(topics).sort(function (a, b) { return topicActivity(b[1]) - topicActivity(a[1]); }).slice(0, 4);
  root.innerHTML = recent.length ? recent.map(function (entry) {
    const topic = entry[1];
    return '<button class="recent-topic" type="button" data-recent-topic="' + escapeHtml(entry[0]) + '"><b>' + escapeHtml(topic.title || 'Обсуждение') + '</b><small>' + escapeHtml(topic.authorName || 'Игрок') + ' · ' + new Date(topicActivity(topic)).toLocaleDateString('ru-RU') + '</small></button>';
  }).join('') : '<p class="empty-topics">Новые темы появятся здесь.</p>';
  root.querySelectorAll('[data-recent-topic]').forEach(function (button) { button.onclick = function () { openTopic(button.dataset.recentTopic); }; });
}
function openSection(categoryId) {
  const category = categories.find(function (item) { return item.id === categoryId; });
  if (!category) { toast('Этот раздел пока недоступен.'); return; }
  currentCategoryId = categoryId;
  $('#sectionEyebrow').textContent = 'UPACREEK / ' + category.title;
  $('#sectionTitle').textContent = category.title;
  const list = $('#sectionForums');
  list.innerHTML = (category.forums || []).map(function (forum) {
    const entries = Object.entries(topics).filter(function (entry) { return entry[1].categoryId === categoryId && entry[1].forum === forum[0]; }).sort(function (a, b) { return topicActivity(b[1]) - topicActivity(a[1]); });
    const latest = entries[0];
    const activity = latest ? '<span class="subforum-latest">Последняя тема: <b>' + escapeHtml(latest[1].title || 'Обсуждение') + '</b></span>' : '<span class="subforum-latest">Тем пока нет</span>';
    return '<button class="subforum-card" type="button" data-subforum="' + escapeHtml(forum[0]) + '"><span class="subforum-icon">' + escapeHtml(category.icon || '◉') + '</span><span class="subforum-copy"><b>' + escapeHtml(forum[0]) + '</b><small>' + escapeHtml(forum[1] || 'Обсуждения сообщества Upacreek RP.') + '</small>' + activity + '</span><span class="subforum-stat">' + entries.length + '<small>тем</small></span><span class="subforum-arrow">→</span></button>';
  }).join('') || '<p class="empty-topics">Подразделов пока нет.</p>';
  list.querySelectorAll('[data-subforum]').forEach(function (button) {
    button.onclick = function () { openForumDialog(categoryId, button.dataset.subforum); };
  });
  $('#sectionDialog').showModal();
}
function openForumDialog(categoryId, forumName) {
  currentForum = { categoryId: categoryId, forum: forumName };
  const category = categories.find(function (item) { return item.id === categoryId; });
  $('#forumEyebrow').textContent = category ? category.title : 'РАЗДЕЛ ФОРУМА';
  $('#forumTitle').textContent = forumName;
  const list = $('#forumTopics');
  const rows = Object.entries(topics).filter(function (entry) { return entry[1].categoryId === categoryId && entry[1].forum === forumName; });
  const pinned = rows.filter(function (entry) { return entry[1].pinned === true; });
  const normal = rows.filter(function (entry) { return entry[1].pinned !== true; });
  const renderTopicRows = function (entries) { return entries.map(function (entry) {
    const topic = entry[1];
    const replyCount = Object.keys(topic.replies || {}).length;
    const author = topic.authorName || 'Игрок';
    return '<button class="topic-card" data-open-topic="' + escapeHtml(entry[0]) + '"><span class="thread-avatar">' + escapeHtml(author.trim().slice(0, 1).toUpperCase()) + '</span><span class="thread-copy"><b>' + escapeHtml(topic.title || 'Обсуждение') + '</b><small>' + escapeHtml(author) + ' · ' + new Date(topic.createdAt || 0).toLocaleDateString('ru-RU') + '</small></span><span class="thread-replies">' + replyCount + '<small>ответов</small></span>' + (topic.pinned === true ? '<span class="thread-pin">ЗАКРЕПЛЕНО</span>' : '') + '</button>';
  }).join(''); };
  list.innerHTML = rows.length ? (pinned.length ? '<div class="thread-group-label">ЗАКРЕПЛЁННЫЕ ТЕМЫ</div>' + renderTopicRows(pinned) : '') + '<div class="thread-group-label">ТЕМЫ ПОДРАЗДЕЛА</div>' + renderTopicRows(normal) : '<p class="empty-topics">Пока нет тем. Создай первую тему в этом подразделе.</p>';
  list.querySelectorAll('[data-open-topic]').forEach(function (button) { button.onclick = function () { openTopic(button.dataset.openTopic); }; });
  if ($('#sectionDialog').open) $('#sectionDialog').close();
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
  if (!user) $('#topicReplies').insertAdjacentHTML('beforeend', '<p class="reply-signin">Чтобы ответить, войди или создай аккаунт.</p>');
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
  if (!user || !db) { toast('Войди, чтобы сохранить профиль.'); return; }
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
  openAuthDialog('login');
}
function openAuthDialog(mode) {
  authMode = mode || 'login';
  const registering = authMode === 'register';
  $('#authTitle').textContent = registering ? 'Создать аккаунт' : 'Вход на форум';
  $('#authNameLabel').hidden = !registering;
  $('#authName').required = registering;
  $('#authConfirmLabel').hidden = !registering;
  $('#authPasswordConfirm').required = registering;
  $('#authPassword').autocomplete = registering ? 'new-password' : 'current-password';
  $('#authSubmit').innerHTML = (registering ? 'Зарегистрироваться' : 'Войти') + ' <span>→</span>';
  $('#authModeToggle').textContent = registering ? 'Уже есть аккаунт? Войти' : 'Создать аккаунт';
  $('#authNote').textContent = '';
  $('#authDialog').showModal();
}
$('#authClose').onclick = function () { $('#authDialog').close(); };
$('#authModeToggle').onclick = function () { openAuthDialog(authMode === 'login' ? 'register' : 'login'); };
$('#googleLogin').onclick = async function () {
  if (!auth) { toast('Сервис входа сейчас недоступен. Попробуйте обновить страницу.'); return; }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    await signInWithPopup(auth, provider);
    $('#authDialog').close();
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
    $('#authNote').textContent = messages[error.code] || 'Не удалось войти через Google (' + (error.code || 'ошибка') + ').';
  }
};
$('#authForm').onsubmit = async function (event) {
  event.preventDefault();
  if (!auth) { $('#authNote').textContent = 'Сервис входа пока недоступен. Обнови страницу и попробуй ещё раз.'; return; }
  const email = $('#authEmail').value.trim().toLowerCase();
  const password = $('#authPassword').value;
  const registering = authMode === 'register';
  $('#authNote').textContent = '';
  try {
    if (registering) {
      const name = $('#authName').value.trim();
      if ($('#authPasswordConfirm').value !== password) { $('#authNote').textContent = 'Пароли не совпадают.'; return; }
      const credential = await createUserWithEmailAndPassword(auth, email, password);
      if (name) await updateProfile(credential.user, { displayName: name });
      let profileSaved = false;
      if (db) {
        try {
          await set(ref(db, 'profiles/' + credential.user.uid), { email: email, displayName: name || 'Игрок', bio: '', lastSeenAt: Date.now() });
          profileSaved = true;
        } catch (error) { console.error('Firebase profile creation:', error.code); }
      }
      await sendEmailVerification(credential.user).catch(function (error) { console.warn('Verification email could not be sent:', error.code); });
      $('#authDialog').close();
      toast(profileSaved ? 'Аккаунт создан. Проверь почту, чтобы подтвердить адрес.' : 'Аккаунт создан. База форума пока отключена, поэтому профиль появится после её восстановления.');
    } else {
      await signInWithEmailAndPassword(auth, email, password);
      $('#authDialog').close();
      toast('Ты вошёл на форум.');
    }
  } catch (error) {
    const messages = {
      'auth/email-already-in-use': 'Аккаунт с этой почтой уже есть. Войди или восстанови пароль.',
      'auth/invalid-email': 'Проверь адрес электронной почты.',
      'auth/weak-password': 'Пароль должен содержать не менее 6 символов.',
      'auth/invalid-credential': 'Почта или пароль указаны неверно.',
      'auth/user-not-found': 'Аккаунт не найден. Создай аккаунт или проверь почту.',
      'auth/wrong-password': 'Неверный пароль. Проверь его или восстанови.',
      'auth/too-many-requests': 'Слишком много попыток. Подожди немного и попробуй снова.',
      'auth/operation-not-allowed': 'В Firebase не включена регистрация по почте и паролю.',
      'auth/network-request-failed': 'Не удалось подключиться. Проверь интернет.'
    };
    $('#authNote').textContent = messages[error.code] || 'Не удалось выполнить вход (' + (error.code || 'ошибка') + ').';
  }
};
$('#resetPassword').onclick = async function () {
  if (!auth) return;
  const email = $('#authEmail').value.trim().toLowerCase();
  if (!email) { $('#authNote').textContent = 'Сначала введи адрес почты.'; return; }
  try { await sendPasswordResetEmail(auth, email); $('#authNote').textContent = 'Если аккаунт с такой почтой существует, письмо для сброса пароля уже отправлено.'; }
  catch (error) { $('#authNote').textContent = error.code === 'auth/invalid-email' ? 'Проверь адрес электронной почты.' : 'Не удалось отправить письмо (' + (error.code || 'ошибка') + ').'; }
};
function openTopicDialog() {
  if (!user) { toast('Войди или создай аккаунт, чтобы написать тему.'); login(); return; }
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
$('#sectionClose').onclick = function () { $('#sectionDialog').close(); };
$('#forumBack').onclick = function () {
  $('#forumDialog').close();
  if (currentForum) openSection(currentForum.categoryId);
};
$('#forumNewTopic').onclick = function () {
  $('#forumDialog').close();
  openTopicDialog();
  if (currentForum) $('#topicCategory').value = currentForum.categoryId + '|' + currentForum.forum;
};
$('#readTopicClose').onclick = function () { $('#readTopicDialog').close(); };
$('#replyForm').onsubmit = async function (event) {
  event.preventDefault();
  if (!db || !user || !currentTopicId) { toast('Войди на форум, чтобы ответить.'); return; }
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
  if (!db || !user) { toast('Войди, чтобы опубликовать тему.'); return; }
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
      panel.innerHTML = '<p>Выдать права можно аккаунту, который уже зарегистрировался и входил на форум.</p>' +
      '<div class="admin-item"><span>' + INITIAL_ADMIN + '</span><b>главный администратор</b></div>' +
        (adminRows || '<p>Дополнительных администраторов пока нет.</p>') +
        '<div class="admin-actions"><input id="adminEmail" type="email" placeholder="почта аккаунта"><button class="create-topic" id="grantAdmin">Выдать доступ</button></div>' +
        '<p>Зарегистрировано аккаунтов: ' + rows.length + '.</p>';
      $('#grantAdmin').onclick = async function () {
        const email = $('#adminEmail').value.trim().toLowerCase();
        const match = rows.find(function (entry) { return (entry[1].email || '').toLowerCase() === email; });
        if (!email.includes('@')) { toast('Введите корректную почту.'); return; }
        if (email === INITIAL_ADMIN) { toast('Это главный администратор.'); return; }
        if (!match) { toast('Пользователь должен сначала зарегистрироваться и войти на форум.'); return; }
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
      panel.innerHTML = '<p>Роли назначаются аккаунтам, которые уже зарегистрировались и входили на форум.</p>' +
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
    onValue(ref(db, 'stats/memberCount'), function (snapshot) { memberCount = snapshot.exists() ? Number(snapshot.val()) : null; render(); }, function (error) { console.error('Firebase member count:', error.code); });
    onAuthStateChanged(auth, async function (nextUser) {
      user = nextUser;
      isAdmin = !!user && user.emailVerified === true && (user.email || '').toLowerCase() === INITIAL_ADMIN;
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
            onValue(ref(db, 'profiles'), function (snapshot) {
              const count = Object.keys(snapshot.val() || {}).length;
              set(ref(db, 'stats/memberCount'), count).catch(function (error) { console.error('Firebase member count update:', error.code); });
            }, function (error) { console.error('Firebase profile count:', error.code); });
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

