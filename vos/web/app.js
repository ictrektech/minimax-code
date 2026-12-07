/**
 * MiniMax Code on VOS — web interface.
 *
 * The page never asks for a MiniMax account. It borrows the VOS session the
 * platform already has: the VOS shell injects window.vos_platform, whose
 * OAuth2 proxy runs the PKCE flow on the page's behalf and hands back an
 * access token for this app. The gateway verifies that token and uses it as
 * the V-Scheduler credential, so the models a user sees are the ones that
 * account added.
 */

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
    reasoning: '推理过程',
    tool: '工具调用',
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
    reasoning: 'Reasoning',
    tool: 'Tool call',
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
  { method: 'GET', path: '/__mc/api/v1/settings', zh: '读取界面语言与工具权限', en: 'Read the interface language and tool permissions' },
  { method: 'POST', path: '/__mc/api/v1/settings', zh: '保存界面语言或工具权限', en: 'Save the interface language or tool permissions' },
  { method: 'GET', path: '/__mc/api/v1/data', zh: '当前账号的存储占用', en: 'Storage used by this account' },
  { method: 'POST', path: '/__mc/api/v1/data/clear', zh: '清理当前账号的会话、工作区与产物', en: 'Remove this account sessions, workspace and artifacts' },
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
};

const dom = {
  boot: document.getElementById('boot'),
  bootText: document.getElementById('boot-text'),
  bootDetail: document.getElementById('boot-detail'),
  bootRetry: document.getElementById('boot-retry'),
  model: document.getElementById('model'),
  thread: document.getElementById('thread'),
  composer: document.getElementById('composer'),
  prompt: document.getElementById('prompt'),
  send: document.getElementById('send'),
  settings: document.getElementById('settings'),
  openSettings: document.getElementById('open-settings'),
  closeSettings: document.getElementById('close-settings'),
  localeChoices: document.getElementById('locale-choices'),
  permissionChoices: document.getElementById('permission-choices'),
  usage: document.getElementById('usage'),
  clearData: document.getElementById('clear-data'),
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
  renderChoices();
  renderModelOptions();
  renderApiDoc();
  renderStaticText();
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

function addMessage(role, text, extraClass) {
  const wrapper = document.createElement('div');
  wrapper.className = 'msg ' + role + (extraClass ? ' ' + extraClass : '');
  const label = document.createElement('div');
  label.className = 'msg-role';
  label.textContent = role === 'user' ? t('you') : t('assistant');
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

/**
 * Write the interface language into the text the page carries in markup.
 *
 * The settings drawer holds a few headings and one button that exist in the
 * HTML rather than in a template, so they are set here instead of in the
 * markup.
 */
function renderStaticText() {
  const text = {
    'settings-title': t('settingsTitle'),
    'locale-title': t('localeTitle'),
    'permission-title': t('permissionTitle'),
    'data-title': t('dataTitle'),
    'api-doc-title': t('apiDoc'),
  };
  for (const [id, value] of Object.entries(text)) {
    const node = document.getElementById(id);
    if (node) node.textContent = value;
  }
  if (dom.clearData) dom.clearData.textContent = t('clearData');
  const hint = document.getElementById('clear-hint');
  if (hint) hint.textContent = t('clearHint');
}

/** Draw the in-app API documentation entry. */
function renderApiDoc() {
  const container = document.getElementById('api-doc');
  if (!container) return;
  container.innerHTML = '';
  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.textContent = t('apiDocHint');
  container.append(hint);
  for (const entry of API_DOC) {
    const row = document.createElement('div');
    row.className = 'api-row';
    const method = document.createElement('span');
    method.className = 'api-method ' + entry.method.toLowerCase();
    method.textContent = entry.method;
    const path = document.createElement('code');
    path.textContent = entry.path;
    const description = document.createElement('span');
    description.className = 'api-desc';
    description.textContent = state.locale === 'en' ? entry.en : entry.zh;
    row.append(method, path, description);
    container.append(row);
  }
}

async function updateSetting(patch) {
  try {
    const payload = await api('/__mc/api/v1/settings', {
      method: 'POST',
      body: JSON.stringify(patch),
    });
    state.settings = payload.settings ?? state.settings;
    applyLocale(payload.locale ?? state.locale);
    toast(state.settings.locale === 'follow-vos' ? t('localeFollow') : state.settings.locale);
  } catch (error) {
    toast(String(error?.message ?? error));
  }
}

function formatBytes(bytes) {
  const value = Number(bytes ?? 0);
  if (value < 1024) return value + ' B';
  if (value < 1024 * 1024) return (value / 1024).toFixed(1) + ' KB';
  if (value < 1024 * 1024 * 1024) return (value / 1024 / 1024).toFixed(1) + ' MB';
  return (value / 1024 / 1024 / 1024).toFixed(2) + ' GB';
}

async function refreshUsage() {
  try {
    const payload = await api('/__mc/api/v1/data');
    dom.usage.textContent =
      t('usage') + ': ' + formatBytes(payload.totalBytes) +
      ' (' + formatBytes(payload.workspaceBytes) + ' / ' + formatBytes(payload.runtimeBytes) + ')';
  } catch {
    dom.usage.textContent = '—';
  }
}

/* ------------------------------------------------------------------ */
/* Chat                                                                */
/* ------------------------------------------------------------------ */

const itemNodes = new Map();

function itemNode(item) {
  const existing = itemNodes.get(item.id);
  if (existing) return existing;
  const wrapper = document.createElement('div');
  wrapper.className = 'msg';
  const body = document.createElement('div');
  if (item.type === 'tool_call') {
    wrapper.className = 'msg tool';
    const name = document.createElement('div');
    name.className = 'tool-name';
    name.textContent = t('tool') + ': ' + (item.toolCall?.name ?? item.id);
    const detail = document.createElement('div');
    detail.className = 'tool-detail';
    body.append(name, detail);
    wrapper.append(body);
  } else if (item.type === 'reasoning') {
    wrapper.className = 'msg reasoning';
    body.className = 'msg-body';
    wrapper.append(body);
  } else {
    body.className = 'msg-body';
    wrapper.append(body);
  }
  dom.thread.append(wrapper);
  itemNodes.set(item.id, { wrapper, body });
  scrollToEnd();
  return itemNodes.get(item.id);
}

function applyItem(item) {
  const node = itemNode(item);
  if (item.type === 'tool_call') {
    const detail = node.body.querySelector('.tool-detail');
    const call = item.toolCall ?? {};
    const parts = [];
    if (call.input) parts.push(typeof call.input === 'string' ? call.input : JSON.stringify(call.input));
    if (call.output) parts.push(typeof call.output === 'string' ? call.output : JSON.stringify(call.output));
    if (call.status !== undefined) parts.push('status: ' + call.status);
    detail.textContent = parts.join('\n');
  } else {
    const text = item.content ?? '';
    node.body.textContent = text;
  }
  scrollToEnd();
}

function applyEvent(event) {
  if (!event || typeof event !== 'object') return;
  switch (event.type) {
    case 'item.started':
    case 'item.updated':
    case 'item.completed': {
      const item = event.item ?? {};
      if (item.id) applyItem(item);
      break;
    }
    case 'session.started':
    case 'session.resumed':
      if (event.sessionId) state.sessionId = event.sessionId;
      break;
    case 'turn.failed':
      addNote(t('sendFailed') + (event.error ? ': ' + event.error : ''), 'error');
      break;
    case 'gateway.error':
      addNote(t('sendFailed') + ': ' + (event.message ?? event.code ?? ''), 'error');
      break;
    case 'gateway.done':
      if (event.sessionId) state.sessionId = event.sessionId;
      break;
    default:
      break;
  }
}

async function send(prompt) {
  if (state.busy) return;
  if (!state.modelId) {
    toast(t('emptyModel'));
    return;
  }
  state.busy = true;
  dom.send.disabled = true;
  itemNodes.clear();
  addMessage('user', prompt);

  const answer = addMessage('assistant', '');
  const body = document.createElement('div');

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
      }),
    });
    if (!response.ok || !response.body) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload?.error ?? ('HTTP ' + response.status));
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index;
      while ((index = buffer.indexOf('\n\n')) >= 0) {
        const chunk = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        for (const line of chunk.split('\n')) {
          if (!line.startsWith('data: ')) continue;
          try {
            applyEvent(JSON.parse(line.slice(6)));
          } catch {
            /* a partial frame is ignored */
          }
        }
      }
    }

    const text = answer.textContent?.trim();
    if (!text) {
      answer.textContent = '';
      answer.closest('.msg')?.remove();
    }
  } catch (error) {
    answer.closest('.msg')?.remove();
    addMessage('assistant', t('sendFailed') + ': ' + String(error?.message ?? error), 'error');
  } finally {
    state.busy = false;
    dom.send.disabled = false;
    dom.prompt.focus();
  }
}

/* ------------------------------------------------------------------ */
/* Bootstrap                                                           */
/* ------------------------------------------------------------------ */

async function refreshMe() {
  const payload = await api('/__mc/api/v1/me');
  state.account = payload.account ?? null;
  state.settings = payload.settings ?? state.settings;
  applyLocale(payload.locale ?? state.locale);
  return payload;
}

async function refreshModels() {
  try {
    const payload = await api('/__mc/api/v1/models');
    state.models = Array.isArray(payload.models) ? payload.models : [];
    renderModelOptions();
    if (state.models.length === 0) addNote(t('noModels'));
  } catch (error) {
    state.models = [];
    renderModelOptions();
    addNote(t('modelsFailed') + ' (' + String(error?.message ?? error) + ')');
  }
}

async function boot() {
  dom.boot.hidden = false;
  dom.bootDetail.textContent = '';
  dom.bootRetry.hidden = true;

  state.bridge = await waitForBridge();
  if (!state.bridge) {
    dom.bootText.textContent = t('noBridge');
    dom.bootRetry.hidden = false;
    dom.bootRetry.addEventListener('click', () => void boot(), { once: true });
    return;
  }

  try {
    state.platformLocale = await readPlatformLocale(state.bridge);
    if (!loadStoredToken()) await requestToken(state.bridge);
    await refreshMe();
    await refreshModels();
    watchPlatformLocale(state.bridge);
    dom.boot.hidden = true;
    await refreshUsage();
  } catch (error) {
    dom.bootText.textContent = t('sendFailed');
    dom.bootDetail.textContent = String(error?.message ?? error);
    dom.bootRetry.hidden = false;
    dom.bootRetry.addEventListener('click', () => void boot(), { once: true });
  }
}

dom.composer.addEventListener('submit', (event) => {
  event.preventDefault();
  const prompt = dom.prompt.value.trim();
  if (!prompt) return;
  dom.prompt.value = '';
  dom.prompt.style.height = 'auto';
  void send(prompt);
});

dom.prompt.addEventListener('input', () => {
  dom.prompt.style.height = 'auto';
  dom.prompt.style.height = Math.min(dom.prompt.scrollHeight, window.innerHeight * 0.4) + 'px';
});

dom.prompt.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    dom.composer.requestSubmit();
  }
});

dom.model.addEventListener('change', () => {
  state.modelId = dom.model.value;
});

dom.openSettings.addEventListener('click', () => {
  dom.settings.hidden = false;
  void refreshUsage();
});
dom.closeSettings.addEventListener('click', () => {
  dom.settings.hidden = true;
});

dom.clearData.addEventListener('click', async () => {
  try {
    await api('/__mc/api/v1/data/clear', { method: 'POST' });
    state.sessionId = null;
    dom.thread.innerHTML = '';
    itemNodes.clear();
    await refreshUsage();
    toast(t('cleared'));
  } catch (error) {
    toast(String(error?.message ?? error));
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') dom.settings.hidden = true;
});

void boot();
