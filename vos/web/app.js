/**
 * MiniMax Code on VOS — web interface.
 *
 * The page never asks for a MiniMax account. It borrows the VOS session the
 * platform already has: the VOS shell injects window.vos_platform, whose
 * OAuth2 proxy runs the PKCE flow on the page's behalf and hands back an
 * access token for this app. The gateway verifies that token and uses it as
 * the V-Scheduler credential, so the models a user sees are the ones that
 * account added.
 *
 * The layout follows the desktop client: a side panel with the task list and
 * the available skills, a thread that folds the agent reasoning and the tool
 * calls into one activity row per turn, a composer with the permission mode
 * and the attachments, and a status bar with the turn metrics. Answers are
 * rendered as Markdown, the way the desktop client renders them.
 */

import { renderMarkdown } from './markdown.js';

const CLIENT_ID = 'com.ictrek.minimax-code';
const REDIRECT_URI = 'https://app.vos-platform.internal/callback';
const TOKEN_STORAGE_KEY = 'minimax-code.vos-token';

const STRINGS = {
  zh: {
    boot: '正在连接 VOS 账号…',
    bootRetry: '重试',
    noBridge:
      '未检测到 VOS 平台接口。请从 VOS 应用中心打开本应用；独立浏览器环境无法获取 VOS 账号。',
    noModels: '当前 VOS 账户在 V-Scheduler 中还没有已添加的模型。请先在 V-Scheduler 添加模型后刷新。',
    modelsFailed: '无法读取 V-Scheduler 的模型列表。',
    placeholder: '给 MiniMax Code 发送消息…',
    settings: '设置',
    language: '界面语言',
    permissions: '工具权限',
    data: '数据',
    clearData: '清理我的数据',
    clearHint: '只删除当前账号的会话、工作区与产物，不影响其他用户。',
    usage: '占用空间',
    localeFollow: '跟随 VOS',
    localeZh: '简体中文',
    localeEn: 'English',
    permissionSmart: '智能',
    permissionFull: '完全放行',
    permissionOff: '全部禁用',
    permissionSmartHint: '由代理自行判断，危险操作仍需确认。',
    permissionFullHint: '所有工具调用都允许执行。',
    permissionOffHint: '不执行任何工具调用，只进行纯文本对话。',
    you: '你',
    assistant: 'MiniMax Code',
    cleared: '数据已清理',
    sendFailed: '发送失败',
    emptyModel: '请先选择一个模型',
    apiDoc: 'API 文档',
    settingsTitle: '设置',
    localeTitle: '界面语言',
    permissionTitle: '工具权限',
    dataTitle: '数据',
    apiDocHint:
      '所有请求都需要 Authorization: Bearer <VOS access token>，令牌来自 VOS 账号。',
    newTask: '新建任务',
    newTaskTitle: '新任务',
    tasksTitle: '最近任务',
    tasksEmpty: '还没有任务。发一条消息就会出现在这里。',
    skillsLabel: '插件 · 技能',
    skillsTitle: '插件 · 技能',
    skillsHint: '以下是本次部署随运行时提供的技能，智能体可以直接调用。',
    skillsEmpty: '运行时没有提供技能。',
    attach: '添加附件',
    attachFailed: '附件上传失败',
    attachTooLarge: '附件超过 10 MB',
    thinking: '思考',
    times: '次',
    executed: '执行',
    commands: '条命令',
    tools: '个工具',
    send: '发送',
    stop: '停止',
    disclaimer: '内容由 AI 生成，重要信息请自行核查',
    ttft: '首字',
    perSecond: '字/秒',
    cacheHit: '缓存命中',
    sidebar: '侧栏',
    close: '关闭',
  },
  en: {
    boot: 'Connecting to the VOS account…',
    bootRetry: 'Retry',
    noBridge:
      'No VOS platform interface was detected. Open this app from the VOS app center; a standalone browser cannot obtain a VOS account.',
    noModels:
      'This VOS account has no models in V-Scheduler yet. Add one in V-Scheduler and refresh.',
    modelsFailed: 'Could not read the model list from V-Scheduler.',
    placeholder: 'Message MiniMax Code…',
    settings: 'Settings',
    language: 'Language',
    permissions: 'Tool permissions',
    data: 'Data',
    clearData: 'Clear my data',
    clearHint: 'Removes only this account’s sessions, workspace and artifacts.',
    usage: 'Space used',
    localeFollow: 'Follow VOS',
    localeZh: '简体中文',
    localeEn: 'English',
    permissionSmart: 'Smart',
    permissionFull: 'Allow everything',
    permissionOff: 'Disable all',
    permissionSmartHint: 'The agent decides; risky operations still ask for confirmation.',
    permissionFullHint: 'Every tool call is permitted.',
    permissionOffHint: 'No tool call runs; the app only does plain-text conversation.',
    you: 'You',
    assistant: 'MiniMax Code',
    cleared: 'Data cleared',
    sendFailed: 'Send failed',
    emptyModel: 'Pick a model first',
    apiDoc: 'API documentation',
    settingsTitle: 'Settings',
    localeTitle: 'Language',
    permissionTitle: 'Tool permissions',
    dataTitle: 'Data',
    apiDocHint:
      'Every request needs Authorization: Bearer <VOS access token>, the token of the VOS account.',
    newTask: 'New task',
    newTaskTitle: 'New task',
    tasksTitle: 'Recent tasks',
    tasksEmpty: 'No tasks yet. Send a message and it shows up here.',
    skillsLabel: 'Plugins · Skills',
    skillsTitle: 'Plugins · Skills',
    skillsHint:
      'These skills ship with the runtime of this deployment; the agent can call them directly.',
    skillsEmpty: 'This runtime ships no skills.',
    attach: 'Add attachment',
    attachFailed: 'The attachment could not be stored',
    attachTooLarge: 'The attachment is larger than 10 MB',
    thinking: 'Thought',
    times: 'times',
    executed: 'Ran',
    commands: 'commands',
    tools: 'tools',
    send: 'Send',
    stop: 'Stop',
    disclaimer: 'AI-generated content; verify important information',
    ttft: 'TTFT',
    perSecond: 'tok/s',
    cacheHit: 'cache hit',
    sidebar: 'Sidebar',
    close: 'Close',
  },
};

/**
 * The endpoints this application exposes, with one line of help each.
 *
 * The list is the in-app API documentation entry: it names every route the
 * gateway serves, so a reader does not have to guess what the app answers.
 */
const API_DOC = [
  { method: 'GET', path: '/__mc/health', zh: '存活探针，不校验身份', en: 'Liveness probe; no identity check' },
  { method: 'GET', path: '/__mc/api/v1/me', zh: '当前账号、设置与生效语言', en: 'Current account, settings and effective language' },
  { method: 'GET', path: '/__mc/api/v1/models', zh: '当前 VOS 账户在 V-Scheduler 中可对话的模型', en: 'Chat-capable models this VOS account added in V-Scheduler' },
  { method: 'GET', path: '/__mc/api/v1/settings', zh: '读取界面语言与工具权限', en: 'Read the interface language and the tool permissions' },
  { method: 'POST', path: '/__mc/api/v1/settings', zh: '保存界面语言或工具权限', en: 'Save the interface language or the tool permissions' },
  { method: 'GET', path: '/__mc/api/v1/data', zh: '当前账号的存储占用', en: 'Storage used by this account' },
  { method: 'POST', path: '/__mc/api/v1/data/clear', zh: '清理当前账号的会话、工作区与产物', en: 'Remove this account sessions, workspace and artifacts' },
  { method: 'GET', path: '/__mc/api/v1/conversations', zh: '当前账号的任务列表与对话记录', en: 'The task list and transcripts of this account' },
  { method: 'GET', path: '/__mc/api/v1/skills', zh: '运行时随包提供的技能列表', en: 'The skills the runtime ships with' },
  { method: 'POST', path: '/__mc/api/v1/files', zh: '把附件存入当前账号的工作区', en: 'Store an attachment in the workspace of this account' },
  { method: 'POST', path: '/__mc/api/v1/chat', zh: '一轮对话，SSE 流式返回', en: 'One chat turn, streamed as server-sent events' },
];

const state = {
  bridge: null,
  token: null,
  refreshToken: null,
  expiresAt: 0,
  account: null,
  models: [],
  modelId: null,
  settings: { locale: 'follow-vos', permissionMode: 'smart' },
  locale: 'zh',
  platformLocale: null,
  sessionId: null,
  busy: false,
  conversations: [],
  skills: [],
  attachments: [],
  abort: null,
  metrics: null,
};

const dom = {
  boot: document.getElementById('boot'),
  bootText: document.getElementById('boot-text'),
  bootDetail: document.getElementById('boot-detail'),
  bootRetry: document.getElementById('boot-retry'),
  app: document.getElementById('app'),
  sidebar: document.getElementById('sidebar'),
  newTask: document.getElementById('new-task'),
  newTaskLabel: document.getElementById('new-task-label'),
  navSkills: document.getElementById('nav-skills'),
  navSkillsLabel: document.getElementById('nav-skills-label'),
  skillsCount: document.getElementById('skills-count'),
  tasksTitle: document.getElementById('tasks-title'),
  taskList: document.getElementById('task-list'),
  tasksEmpty: document.getElementById('tasks-empty'),
  accountName: document.getElementById('account-name'),
  accountAvatar: document.getElementById('account-avatar'),
  navToggle: document.getElementById('nav-toggle'),
  threadTitle: document.getElementById('thread-title'),
  model: document.getElementById('model'),
  thread: document.getElementById('thread'),
  composer: document.getElementById('composer'),
  prompt: document.getElementById('prompt'),
  send: document.getElementById('send'),
  attach: document.getElementById('attach'),
  attachments: document.getElementById('attachments'),
  permToggle: document.getElementById('perm-toggle'),
  permLabel: document.getElementById('perm-label'),
  permMenu: document.getElementById('perm-menu'),
  fileInput: document.getElementById('file-input'),
  statusMetrics: document.getElementById('status-metrics'),
  statusDisclaimer: document.getElementById('status-disclaimer'),
  settings: document.getElementById('settings'),
  openSettings: document.getElementById('open-settings'),
  closeSettings: document.getElementById('close-settings'),
  localeChoices: document.getElementById('locale-choices'),
  permissionChoices: document.getElementById('permission-choices'),
  usage: document.getElementById('usage'),
  clearData: document.getElementById('clear-data'),
  apiDoc: document.getElementById('api-doc'),
  skills: document.getElementById('skills'),
  closeSkills: document.getElementById('close-skills'),
  skillsTitle: document.getElementById('skills-title'),
  skillsHint: document.getElementById('skills-hint'),
  skillList: document.getElementById('skill-list'),
  toast: document.getElementById('toast'),
};

function t(key) {
  const table = STRINGS[state.locale] ?? STRINGS.zh;
  return table[key] ?? STRINGS.zh[key] ?? key;
}

function applyLocale(locale) {
  state.locale = STRINGS[locale] ? locale : 'zh';
  document.documentElement.lang = state.locale === 'zh' ? 'zh-CN' : 'en';
  dom.bootText.textContent = t('boot');
  dom.prompt.placeholder = t('placeholder');
  dom.openSettings.setAttribute('aria-label', t('settings'));
  dom.closeSettings.setAttribute('aria-label', t('close'));
  dom.closeSkills.setAttribute('aria-label', t('close'));
  dom.navToggle.setAttribute('aria-label', t('sidebar'));
  dom.attach.setAttribute('aria-label', t('attach'));
  dom.permToggle.setAttribute('aria-label', t('permissions'));
  dom.send.setAttribute('aria-label', t('send'));
  dom.newTaskLabel.textContent = t('newTask');
  dom.navSkillsLabel.textContent = t('skillsLabel');
  dom.tasksTitle.textContent = t('tasksTitle');
  dom.tasksEmpty.textContent = t('tasksEmpty');
  dom.skillsTitle.textContent = t('skillsTitle');
  dom.skillsHint.textContent = t('skillsHint');
  dom.statusDisclaimer.textContent = t('disclaimer');
  dom.threadTitle.textContent = t('newTaskTitle');
  renderChoices();
  renderModelOptions();
  renderApiDoc();
  renderStaticText();
  renderPermissionLabel();
  renderTaskList();
  renderSkillList();
}

let toastTimer;
function toast(message) {
  dom.toast.textContent = message;
  dom.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    dom.toast.hidden = true;
  }, 2600);
}

/* ------------------------------------------------------------------ */
/* VOS bridge                                                          */
/* ------------------------------------------------------------------ */

async function waitForBridge(timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (window.vos_platform) return window.vos_platform;
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  return null;
}

function randomString(bytes = 32) {
  const array = new Uint8Array(bytes);
  crypto.getRandomValues(array);
  let binary = '';
  for (const byte of array) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function pkce() {
  const verifier = randomString(32);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  let binary = '';
  for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
  return { verifier, challenge: btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') };
}

async function readPlatformLocale(bridge) {
  try {
    if (typeof bridge?.getLocale === 'function') {
      const value = await bridge.getLocale();
      const tag = value?.locale ?? value?.languageCode;
      if (tag) return String(tag);
    }
  } catch {
    /* fall through to the state snapshot */
  }
  try {
    if (typeof bridge?.getState === 'function') {
      const value = await bridge.getState();
      if (value?.locale) return String(value.locale);
    }
  } catch {
    /* the platform does not have to expose a locale */
  }
  return null;
}

function watchPlatformLocale(bridge) {
  const bus = bridge?.broadcast;
  if (!bus || typeof bus.on !== 'function') return;
  const apply = async () => {
    const locale = await readPlatformLocale(bridge);
    if (locale && locale !== state.platformLocale) {
      state.platformLocale = locale;
      await refreshMe();
    }
  };
  for (const event of ['app.locale.changed', 'locale-change']) {
    try {
      bus.on(event, () => {
        void apply();
      });
    } catch {
      /* an unsupported event name is not an error */
    }
  }
}

function storeToken(token) {
  state.token = token.access_token;
  state.refreshToken = token.refresh_token ?? null;
  state.expiresAt = Date.now() + Number(token.expires_in ?? 3600) * 1000;
  try {
    sessionStorage.setItem(
      TOKEN_STORAGE_KEY,
      JSON.stringify({
        access_token: state.token,
        refresh_token: state.refreshToken,
        expires_at: state.expiresAt,
      }),
    );
  } catch {
    /* private mode: the token simply lives in memory */
  }
}

function loadStoredToken() {
  try {
    const raw = sessionStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (!parsed?.access_token) return false;
    state.token = parsed.access_token;
    state.refreshToken = parsed.refresh_token ?? null;
    state.expiresAt = Number(parsed.expires_at ?? 0);
    return true;
  } catch {
    return false;
  }
}

async function requestToken(bridge) {
  const oauth2 = bridge?.api?.v1000?.oauth2;
  if (!oauth2 || typeof oauth2.authorize !== 'function' || typeof oauth2.token !== 'function') {
    throw new Error('bridge_oauth2_unavailable');
  }

  if (state.refreshToken && oauth2.token) {
    try {
      const refreshed = await oauth2.token({
        grant_type: 'refresh_token',
        refresh_token: state.refreshToken,
        client_id: CLIENT_ID,
      });
      if (refreshed?.access_token) {
        storeToken(refreshed);
        return state.token;
      }
    } catch {
      /* fall through to a fresh authorization */
    }
  }

  const { verifier, challenge } = await pkce();
  const stateValue = randomString(16);
  const nonce = randomString(16);
  const authorized = await oauth2.authorize({
    client_id: CLIENT_ID,
    response_type: 'code',
    scope: 'openid profile email',
    state: stateValue,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    nonce,
    redirect_uri: REDIRECT_URI,
  });
  if (!authorized?.code) throw new Error('authorize_failed');
  if (authorized.state && authorized.state !== stateValue) throw new Error('state_mismatch');

  const token = await oauth2.token({
    grant_type: 'authorization_code',
    code: authorized.code,
    client_id: CLIENT_ID,
    code_verifier: verifier,
  });
  if (!token?.access_token) throw new Error('token_failed');
  storeToken(token);
  return state.token;
}

async function ensureToken() {
  if (state.token && state.expiresAt - Date.now() > 60_000) return state.token;
  return requestToken(state.bridge);
}

/* ------------------------------------------------------------------ */
/* API                                                                 */
/* ------------------------------------------------------------------ */

async function api(path, options = {}, retried = false) {
  const token = await ensureToken();
  const response = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + token,
      'X-VOS-Locale': state.platformLocale ?? '',
      ...(options.headers ?? {}),
    },
  });
  if (response.status === 401 && !retried) {
    state.token = null;
    state.refreshToken = null;
    state.expiresAt = 0;
    await requestToken(state.bridge);
    return api(path, options, true);
  }
  const text = await response.text();
  let payload;
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    payload = { error: text };
  }
  if (!response.ok) {
    const error = new Error(payload?.error ?? ('HTTP ' + response.status));
    error.status = response.status;
    error.payload = payload;
    throw error;
  }
  return payload;
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

function scrollToEnd() {
  dom.thread.scrollTop = dom.thread.scrollHeight;
}

function renderModelOptions() {
  const previous = state.modelId;
  dom.model.innerHTML = '';
  for (const model of state.models) {
    const option = document.createElement('option');
    option.value = model.id;
    option.textContent = model.name;
    dom.model.append(option);
  }
  if (state.models.length === 0) {
    dom.model.disabled = true;
    return;
  }
  dom.model.disabled = false;
  const stillThere = state.models.some((model) => model.id === previous);
  state.modelId = stillThere ? previous : state.models[0].id;
  dom.model.value = state.modelId;
}

function renderPermissionLabel() {
  const labels = {
    smart: t('permissionSmart'),
    full: t('permissionFull'),
    off: t('permissionOff'),
  };
  dom.permLabel.textContent = labels[state.settings.permissionMode] ?? labels.smart;
}

function renderChoices() {
  const localeLabels = {
    'follow-vos': t('localeFollow'),
    zh: t('localeZh'),
    en: t('localeEn'),
  };
  dom.localeChoices.innerHTML = '';
  for (const value of ['follow-vos', 'zh', 'en']) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'choice';
    button.textContent = localeLabels[value];
    button.setAttribute('aria-pressed', String(state.settings.locale === value));
    button.addEventListener('click', () => updateSetting({ locale: value }));
    dom.localeChoices.append(button);
  }

  const permissionLabels = {
    smart: t('permissionSmart'),
    full: t('permissionFull'),
    off: t('permissionOff'),
  };
  const permissionHints = {
    smart: t('permissionSmartHint'),
    full: t('permissionFullHint'),
    off: t('permissionOffHint'),
  };
  dom.permissionChoices.innerHTML = '';
  for (const value of ['smart', 'full', 'off']) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'choice';
    button.textContent = permissionLabels[value];
    button.title = permissionHints[value];
    button.setAttribute('aria-pressed', String(state.settings.permissionMode === value));
    button.addEventListener('click', () => updateSetting({ permissionMode: value }));
    dom.permissionChoices.append(button);
  }
}

function renderApiDoc() {
  dom.apiDoc.innerHTML = '';
  const hint = document.createElement('p');
  hint.className = 'api-hint';
  hint.textContent = t('apiDocHint');
  dom.apiDoc.append(hint);
  for (const entry of API_DOC) {
    const row = document.createElement('div');
    row.className = 'api-row';
    const method = document.createElement('span');
    method.className = 'api-method ' + entry.method.toLowerCase();
    method.textContent = entry.method;
    const path = document.createElement('code');
    path.className = 'api-path';
    path.textContent = entry.path;
    const desc = document.createElement('span');
    desc.className = 'api-desc';
    desc.textContent = state.locale === 'en' ? entry.en : entry.zh;
    row.append(method, path, desc);
    dom.apiDoc.append(row);
  }
}

/**
 * Write the interface language into the text the page carries in markup.
 *
 * The settings drawer holds a few headings and one button that exist in the
 * HTML rather than in a template, so they are set here instead of in the
 * markup.
 */
function renderStaticText() {
  const texts = {
    'settings-title': t('settingsTitle'),
    'locale-title': t('localeTitle'),
    'permission-title': t('permissionTitle'),
    'data-title': t('dataTitle'),
    'api-doc-title': t('apiDoc'),
  };
  for (const [id, value] of Object.entries(texts)) {
    const node = document.getElementById(id);
    if (node) node.textContent = value;
  }
  dom.clearData.textContent = t('clearData');
  const hint = document.getElementById('clear-hint');
  if (hint) hint.textContent = t('clearHint');
}

function renderTaskList() {
  dom.taskList.innerHTML = '';
  dom.tasksEmpty.hidden = state.conversations.length > 0;
  for (const conversation of state.conversations) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'task';
    if (conversation.id === state.sessionId) button.classList.add('active');
    const title = document.createElement('span');
    title.className = 'task-title';
    title.textContent = conversation.title || t('newTaskTitle');
    button.append(title);
    button.addEventListener('click', () => openConversation(conversation));
    item.append(button);
    dom.taskList.append(item);
  }
}

function renderSkillList() {
  dom.skillList.innerHTML = '';
  dom.skillsCount.textContent = state.skills.length ? String(state.skills.length) : '';
  if (state.skills.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'skill-empty';
    empty.textContent = t('skillsEmpty');
    dom.skillList.append(empty);
    return;
  }
  for (const skill of state.skills) {
    const item = document.createElement('li');
    item.className = 'skill';
    const name = document.createElement('span');
    name.className = 'skill-name';
    name.textContent = skill.title || skill.name;
    if (skill.title && skill.title !== skill.name) {
      const slug = document.createElement('span');
      slug.className = 'skill-slug';
      slug.textContent = skill.name;
      item.append(name, slug);
    } else {
      item.append(name);
    }
    if (skill.description) {
      const desc = document.createElement('p');
      desc.className = 'skill-desc';
      desc.textContent = skill.description;
      item.append(desc);
    }
    dom.skillList.append(item);
  }
}

function renderAttachments() {
  dom.attachments.innerHTML = '';
  for (const attachment of state.attachments) {
    const chip = document.createElement('span');
    chip.className = 'attachment';
    chip.textContent = attachment.name;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'attachment-remove';
    remove.textContent = '×';
    remove.addEventListener('click', () => {
      state.attachments = state.attachments.filter((item) => item !== attachment);
      renderAttachments();
    });
    chip.append(remove);
    dom.attachments.append(chip);
  }
}

function renderMetrics(metrics) {
  state.metrics = metrics ?? null;
  if (!metrics) {
    dom.statusMetrics.textContent = '';
    return;
  }
  const parts = [];
  if (metrics.ttftMs !== undefined) parts.push(t('ttft') + ' ' + (metrics.ttftMs / 1000).toFixed(1) + 's');
  if (metrics.tokensPerSecond) parts.push(Math.round(metrics.tokensPerSecond) + ' ' + t('perSecond'));
  if (metrics.totalTokens) parts.push(metrics.totalTokens.toLocaleString() + ' tok');
  if (metrics.cacheHitRate !== undefined) {
    parts.push(t('cacheHit') + ' ' + Math.round(metrics.cacheHitRate * 100) + '%');
  }
  dom.statusMetrics.textContent = parts.join(' · ');
}

/* ------------------------------------------------------------------ */
/* Thread                                                              */
/* ------------------------------------------------------------------ */

function addUserMessage(text) {
  const wrapper = document.createElement('div');
  wrapper.className = 'msg user';
  const label = document.createElement('div');
  label.className = 'msg-role';
  label.textContent = t('you');
  const body = document.createElement('div');
  body.className = 'msg-body';
  body.textContent = text;
  wrapper.append(label, body);
  dom.thread.append(wrapper);
  scrollToEnd();
  return body;
}

function addNote(text) {
  const note = document.createElement('div');
  note.className = 'msg hint-line';
  note.textContent = text;
  dom.thread.append(note);
  scrollToEnd();
  return note;
}

/** The summary line the desktop client shows above an answer. */
function activityLabel(reasoning, tools, shellOnly = true) {
  const parts = [];
  if (reasoning > 0) parts.push(t('thinking') + ' ' + reasoning + ' ' + t('times'));
  if (tools > 0) {
    parts.push(t('executed') + ' ' + tools + ' ' + (shellOnly ? t('commands') : t('tools')));
  }
  return parts.join(', ');
}

function createActivity() {
  const activity = document.createElement('div');
  activity.className = 'activity';

  const head = document.createElement('button');
  head.type = 'button';
  head.className = 'activity-head';
  head.hidden = true;
  const glyph = document.createElement('span');
  glyph.className = 'activity-glyph';
  glyph.textContent = '◷';
  const label = document.createElement('span');
  label.className = 'activity-label';
  const chevron = document.createElement('span');
  chevron.className = 'activity-chevron';
  chevron.textContent = '›';
  head.append(glyph, label, chevron);

  const body = document.createElement('div');
  body.className = 'activity-body';
  body.hidden = true;

  head.addEventListener('click', () => {
    body.hidden = !body.hidden;
    activity.classList.toggle('open', !body.hidden);
  });

  activity.append(head, body);
  return { activity, head, body, label };
}

/**
 * Render the answer as Markdown.
 *
 * The desktop client shows a formatted answer, so the answer body holds
 * rendered Markdown rather than the raw source.
 */
function renderAnswer(turn) {
  turn.answer.innerHTML = renderMarkdown(turn.text);
}

/**
 * Paint the answer while it streams.
 *
 * A streaming answer arrives in many small pieces and every piece would need
 * the whole text parsed again, so the painting is throttled. The last piece
 * is painted by the turn that closes the answer.
 */
function paintAnswer(turn) {
  if (turn.paintTimer) return;
  turn.paintTimer = setTimeout(() => {
    turn.paintTimer = null;
    renderAnswer(turn);
  }, 80);
}

/** One turn: the folded activity row and the answer below it. */
function createTurn() {
  const turn = document.createElement('div');
  turn.className = 'turn';
  const activity = createActivity();
  const answer = document.createElement('div');
  answer.className = 'answer';
  turn.append(activity.activity, answer);
  dom.thread.append(turn);
  scrollToEnd();
  return {
    root: turn,
    activity,
    answer,
    reasoning: new Map(),
    tools: new Map(),
    text: '',
    startedAt: Date.now(),
    firstTokenAt: undefined,
  };
}

function updateActivity(turn) {
  const reasoningItems = [...turn.reasoning.values()];
  const toolItems = [...turn.tools.values()];
  const shellOnly = toolItems.every((tool) => /bash|shell|command/i.test(tool.name ?? ''));
  const label = activityLabel(reasoningItems.length, toolItems.length, shellOnly);
  if (!label) {
    turn.activity.head.hidden = true;
    return;
  }
  turn.activity.head.hidden = false;
  turn.activity.label.textContent = label;

  turn.activity.body.innerHTML = '';
  for (const item of reasoningItems) {
    if (!item.text) continue;
    const block = document.createElement('pre');
    block.className = 'reasoning';
    block.textContent = item.text;
    turn.activity.body.append(block);
  }
  for (const item of toolItems) {
    const row = document.createElement('div');
    row.className = 'tool-row';
    const name = document.createElement('span');
    name.className = 'tool-name';
    name.textContent = item.name ?? 'tool';
    row.append(name);
    const detail = item.detail;
    if (detail) {
      const code = document.createElement('code');
      code.className = 'tool-detail';
      code.textContent = detail;
      row.append(code);
    }
    turn.activity.body.append(row);
  }
}

function applyEvent(turn, event) {
  const item = event?.item;
  if (!item?.id) return;
  if (item.type === 'reasoning') {
    const entry = turn.reasoning.get(item.id) ?? { text: '' };
    if (typeof item.contentDelta === 'string') entry.text += item.contentDelta;
    if (typeof item.content === 'string') entry.text = item.content;
    turn.reasoning.set(item.id, entry);
    updateActivity(turn);
    return;
  }
  if (item.type === 'tool_call') {
    const call = item.toolCall ?? {};
    const entry = turn.tools.get(item.id) ?? { name: call.name ?? '', detail: '' };
    if (call.name) entry.name = call.name;
    const input = call.input ?? {};
    if (typeof input === 'object' && input) {
      const detail = input.command ?? input.description ?? input.path ?? input.query;
      if (detail) entry.detail = String(detail);
    }
    turn.tools.set(item.id, entry);
    updateActivity(turn);
    return;
  }
  if (item.type === 'agent_message') {
    if (typeof item.contentDelta === 'string') {
      turn.text += item.contentDelta;
      paintAnswer(turn);
      if (turn.firstTokenAt === undefined) turn.firstTokenAt = Date.now();
      scrollToEnd();
    }
  }
}

function finishTurn(turn, event) {
  /* The last piece of the answer is painted here, not by the throttle. */
  if (turn.paintTimer) {
    clearTimeout(turn.paintTimer);
    turn.paintTimer = null;
  }
  renderAnswer(turn);
  const usage = event?.usage ?? {};
  const durationMs = Number(event?.durationMs ?? 0) || Date.now() - turn.startedAt;
  const outputTokens = Number(usage.outputTokens ?? 0) || 0;
  const inputTokens = Number(usage.inputTokens ?? 0) || 0;
  const cacheRead = Number(usage.cacheReadTokens ?? 0) || 0;
  const total = Number(usage.totalTokens ?? 0) || inputTokens + outputTokens + cacheRead;
  const ttftMs = turn.firstTokenAt ? turn.firstTokenAt - turn.startedAt : undefined;
  renderMetrics({
    ttftMs,
    tokensPerSecond: durationMs > 0 ? (outputTokens / durationMs) * 1000 : 0,
    totalTokens: total,
    cacheHitRate: inputTokens + cacheRead > 0 ? cacheRead / (inputTokens + cacheRead) : undefined,
  });
}

/** Replay a stored conversation into the thread. */
function renderConversation(conversation) {
  dom.thread.innerHTML = '';
  for (const message of conversation.messages ?? []) {
    if (message.role === 'user') {
      addUserMessage(message.text);
      continue;
    }
    const turn = createTurn();
    turn.text = message.text ?? '';
    renderAnswer(turn);
    const label = activityLabel(
      message.reasoning ?? 0,
      message.tools ?? 0,
      (message.tools ?? 0) === (message.shell ?? 0),
    );
    if (label) {
      turn.activity.head.hidden = false;
      turn.activity.label.textContent = label;
    }
  }
  scrollToEnd();
}

function openConversation(conversation) {
  state.sessionId = conversation.id;
  dom.threadTitle.textContent = conversation.title || t('newTaskTitle');
  renderConversation(conversation);
  renderTaskList();
  closeSidebar();
}

function startNewTask() {
  state.sessionId = null;
  state.attachments = [];
  renderAttachments();
  dom.thread.innerHTML = '';
  dom.threadTitle.textContent = t('newTaskTitle');
  renderTaskList();
  dom.prompt.focus();
}

async function refreshConversations() {
  try {
    const payload = await api('/__mc/api/v1/conversations');
    state.conversations = Array.isArray(payload?.conversations) ? payload.conversations : [];
  } catch {
    state.conversations = [];
  }
  renderTaskList();
}

/* ------------------------------------------------------------------ */
/* Chat                                                                */
/* ------------------------------------------------------------------ */

async function sendTurn() {
  const prompt = dom.prompt.value.trim();
  if (!prompt || state.busy) return;
  if (state.models.length === 0) {
    toast(t('noModels'));
    return;
  }

  state.busy = true;
  state.abort = new AbortController();
  dom.prompt.value = '';
  autoGrow();
  setComposerState(true);

  addUserMessage(prompt);
  const turn = createTurn();

  const files = state.attachments.map((item) => item.path);
  state.attachments = [];
  renderAttachments();

  try {
    const token = await ensureToken();
    const response = await fetch('/__mc/api/v1/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + token,
        'X-VOS-Locale': state.platformLocale ?? '',
      },
      body: JSON.stringify({
        prompt,
        modelId: state.modelId,
        sessionId: state.sessionId ?? undefined,
        files: files.length ? files : undefined,
      }),
      signal: state.abort.signal,
    });

    if (!response.ok || !response.body) {
      let detail = 'HTTP ' + response.status;
      try {
        const payload = await response.json();
        detail = payload?.error ?? detail;
      } catch {
        /* keep the status text */
      }
      throw new Error(detail);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index;
      while ((index = buffer.indexOf('\n\n')) >= 0) {
        const raw = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        const line = raw.split('\n').find((entry) => entry.startsWith('data: '));
        if (!line) continue;
        let event;
        try {
          event = JSON.parse(line.slice(6));
        } catch {
          continue;
        }
        if (event?.type === 'item.started' || event?.type === 'item.updated' || event?.type === 'item.completed') {
          applyEvent(turn, event);
          continue;
        }
        if (event?.type === 'turn.completed') {
          finishTurn(turn, event);
          continue;
        }
        if (event?.type === 'gateway.done') {
          if (event.sessionId) state.sessionId = event.sessionId;
          continue;
        }
        if (event?.type === 'gateway.error') {
          addNote(t('sendFailed') + ': ' + (event.code ?? ''));
        }
      }
    }
  } catch (error) {
    if (error?.name === 'AbortError') {
      addNote(t('stop'));
    } else {
      addNote(t('sendFailed') + ': ' + String(error?.message ?? error));
    }
  } finally {
    state.busy = false;
    state.abort = null;
    setComposerState(false);
    await refreshConversations();
  }
}

function setComposerState(busy) {
  dom.send.textContent = busy ? '■' : '↑';
  dom.send.classList.toggle('stop', busy);
  dom.send.setAttribute('aria-label', busy ? t('stop') : t('send'));
  dom.prompt.disabled = busy;
}

/* ------------------------------------------------------------------ */
/* Attachments                                                         */
/* ------------------------------------------------------------------ */

function readAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : '');
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function uploadAttachments(files) {
  for (const file of files) {
    if (file.size > 10 * 1024 * 1024) {
      toast(t('attachTooLarge'));
      continue;
    }
    try {
      const contentBase64 = await readAsBase64(file);
      const stored = await api('/__mc/api/v1/files', {
        method: 'POST',
        body: JSON.stringify({ name: file.name, contentBase64 }),
      });
      if (stored?.path) state.attachments.push({ name: stored.name ?? file.name, path: stored.path });
    } catch {
      toast(t('attachFailed'));
    }
  }
  renderAttachments();
}

/* ------------------------------------------------------------------ */
/* Layout helpers                                                      */
/* ------------------------------------------------------------------ */

function autoGrow() {
  dom.prompt.style.height = 'auto';
  dom.prompt.style.height = Math.min(dom.prompt.scrollHeight, 220) + 'px';
}

function openSidebar() {
  dom.sidebar.classList.add('open');
}

function closeSidebar() {
  dom.sidebar.classList.remove('open');
}

function openPermissionMenu() {
  const labels = {
    smart: t('permissionSmart'),
    full: t('permissionFull'),
    off: t('permissionOff'),
  };
  const hints = {
    smart: t('permissionSmartHint'),
    full: t('permissionFullHint'),
    off: t('permissionOffHint'),
  };
  dom.permMenu.innerHTML = '';
  for (const value of ['smart', 'full', 'off']) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'menu-item' + (state.settings.permissionMode === value ? ' active' : '');
    const name = document.createElement('span');
    name.textContent = labels[value];
    const hint = document.createElement('span');
    hint.className = 'menu-hint';
    hint.textContent = hints[value];
    button.append(name, hint);
    button.addEventListener('click', async () => {
      dom.permMenu.hidden = true;
      await updateSetting({ permissionMode: value });
    });
    dom.permMenu.append(button);
  }
  const rect = dom.permToggle.getBoundingClientRect();
  dom.permMenu.style.left = rect.left + 'px';
  dom.permMenu.style.bottom = window.innerHeight - rect.top + 8 + 'px';
  dom.permMenu.hidden = false;
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

async function updateSetting(patch) {
  const payload = await api('/__mc/api/v1/settings', {
    method: 'POST',
    body: JSON.stringify(patch),
  });
  state.settings = payload?.settings ?? state.settings;
  renderChoices();
  renderPermissionLabel();
  if (patch.locale !== undefined) {
    const locale = payload?.locale ?? patch.locale;
    applyLocale(state.settings.locale === 'follow-vos' ? locale : state.settings.locale);
  }
}

async function refreshUsage() {
  try {
    const payload = await api('/__mc/api/v1/data');
    const bytes = Number(payload?.totalBytes ?? 0);
    dom.usage.textContent = t('usage') + ' ' + formatBytes(bytes);
  } catch {
    dom.usage.textContent = '—';
  }
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return value.toFixed(unit === 0 ? 0 : 1) + ' ' + units[unit];
}

async function refreshMe() {
  const payload = await api('/__mc/api/v1/me');
  state.account = payload?.account ?? null;
  state.settings = payload?.settings ?? state.settings;
  state.platformLocale = payload?.locale ?? state.platformLocale;
  const locale = state.settings.locale === 'follow-vos' ? payload?.locale ?? 'zh' : state.settings.locale;
  applyLocale(locale);
  if (state.account?.name) {
    dom.accountName.textContent = state.account.name;
    dom.accountAvatar.textContent = state.account.name.slice(0, 1).toUpperCase();
  }
  return payload;
}

async function refreshModels() {
  const payload = await api('/__mc/api/v1/models');
  state.models = Array.isArray(payload?.models) ? payload.models : [];
  renderModelOptions();
  if (state.models.length === 0) {
    addNote(t('noModels'));
  }
}

async function refreshSkills() {
  try {
    const payload = await api('/__mc/api/v1/skills');
    state.skills = Array.isArray(payload?.skills) ? payload.skills : [];
  } catch {
    state.skills = [];
  }
  renderSkillList();
}

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

async function boot() {
  dom.boot.hidden = false;
  dom.app.hidden = true;
  dom.bootRetry.hidden = true;

  const bridge = await waitForBridge();
  if (!bridge) {
    dom.bootText.textContent = t('noBridge');
    dom.bootRetry.hidden = false;
    return;
  }
  state.bridge = bridge;

  try {
    if (!loadStoredToken()) await requestToken(bridge);
    await refreshMe();
    await Promise.all([refreshModels(), refreshSkills(), refreshConversations()]);
    await refreshUsage();
    watchPlatformLocale(bridge);
    dom.boot.hidden = true;
    dom.app.hidden = false;
    dom.prompt.focus();
  } catch (error) {
    dom.bootText.textContent = t('sendFailed') + ': ' + String(error?.message ?? error);
    dom.bootRetry.hidden = false;
  }
}

dom.composer.addEventListener('submit', (event) => {
  event.preventDefault();
  void sendTurn();
});

dom.prompt.addEventListener('input', autoGrow);
dom.prompt.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    void sendTurn();
  }
});

dom.send.addEventListener('click', (event) => {
  if (state.busy) {
    state.abort?.abort();
    event.preventDefault();
  }
});

dom.newTask.addEventListener('click', startNewTask);
dom.navToggle.addEventListener('click', () => {
  if (dom.sidebar.classList.contains('open')) closeSidebar();
  else openSidebar();
});

dom.navSkills.addEventListener('click', () => {
  dom.skills.hidden = !dom.skills.hidden;
  closeSidebar();
});

dom.closeSkills.addEventListener('click', () => {
  dom.skills.hidden = true;
});

dom.openSettings.addEventListener('click', () => {
  dom.settings.hidden = !dom.settings.hidden;
  void refreshUsage();
});

dom.closeSettings.addEventListener('click', () => {
  dom.settings.hidden = true;
});

dom.clearData.addEventListener('click', async () => {
  await api('/__mc/api/v1/data/clear', { method: 'POST', body: '{}' });
  toast(t('cleared'));
  state.sessionId = null;
  state.conversations = [];
  dom.thread.innerHTML = '';
  renderTaskList();
  await refreshUsage();
});

dom.model.addEventListener('change', () => {
  state.modelId = dom.model.value;
});

dom.attach.addEventListener('click', () => dom.fileInput.click());
dom.fileInput.addEventListener('change', async () => {
  const files = [...(dom.fileInput.files ?? [])];
  dom.fileInput.value = '';
  await uploadAttachments(files);
});

dom.permToggle.addEventListener('click', (event) => {
  event.stopPropagation();
  if (dom.permMenu.hidden) openPermissionMenu();
  else dom.permMenu.hidden = true;
});

document.addEventListener('click', (event) => {
  if (dom.permMenu.hidden) return;
  if (!dom.permMenu.contains(event.target)) dom.permMenu.hidden = true;
});

dom.bootRetry.addEventListener('click', () => {
  void boot();
});

void boot();
