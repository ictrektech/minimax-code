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
  { method: 'PATCH', path: '/__mc/api/v1/conversations', zh: '重命名任务', en: 'Rename a task' },
  { method: 'GET', path: '/__mc/api/v1/files', zh: '浏览工作区目录', en: 'List workspace files' },
  { method: 'GET', path: '/__mc/api/v1/files/download', zh: '下载或预览文件', en: 'Download or preview a file' },
  { method: 'POST', path: '/__mc/api/v1/folders', zh: '新建文件夹', en: 'Create a folder' },
  { method: 'GET', path: '/__mc/api/v1/runs', zh: '查看或重连后台对话', en: 'List or reconnect to background turns' },
  { method: 'DELETE', path: '/__mc/api/v1/runs', zh: '请求停止后台对话', en: 'Request stop for a background turn' },
  { method: 'GET', path: '/__mc/api/v1/bunny', zh: '查看 Bunny 计划与执行状态', en: 'List Bunny plans and progress' },
  { method: 'POST', path: '/__mc/api/v1/bunny', zh: '生成、确认或停止 Bunny 任务组', en: 'Plan, approve or stop a Bunny batch' },
  { method: 'GET', path: '/__mc/api/v1/skills', zh: '运行时随包提供的技能列表', en: 'The skills the runtime ships with' },
  { method: 'POST', path: '/__mc/api/v1/files', zh: '把附件存入当前账号的工作区', en: 'Store an attachment in the workspace of this account' },
  { method: 'POST', path: '/__mc/api/v1/chat', zh: '一轮对话，SSE 流式返回', en: 'One chat turn, streamed as server-sent events' },
];

const WORKSPACE_TEXT = {
  zh: {
    bunnyTitle: 'Bunny 工作台', bunnyObjective: '要完成什么？', bunnyPlan: '生成计划',
    bunnyApproving: '正在启动任务…', bunnyPlanning: '正在拆分任务…', bunnyApprove: '确认并行执行',
    bunnyStop: '停止这组任务', bunnyStopping: '正在停止…', bunnyFiles: '查看交付物',
    bunnyOpenTask: '打开任务', bunnyTaskTitle: '子任务名称', bunnyTaskPrompt: '执行指令',
    bunnyReview: '汇总交付物', bunnyReviewing: '正在汇总子任务结果…',
    bunny_review_failed: '汇总失败，可重新尝试。', invalid_plan: '请填写每个子任务的名称和指令。', bunny_plan_failed: '模型未返回可执行的计划。请改写目标后重试。',
    bunny_busy: '已有一组任务正在执行。', bunny_not_draft: '这组任务已经启动。',
    bunny_not_running: '这组任务已停止或完成。', bunny_draft: '待确认', bunny_queued: '待执行',
    bunny_running: '执行中', bunny_completed: '已完成', bunny_failed: '有任务失败',
    bunny_stopped: '已停止', bunny_interrupted: '运行中断', bunny_empty: '暂无 Bunny 任务。',
    detachRun: '转入后台', runningTasks: '后台运行中',
    run_busy: '此任务正在运行，或当前运行中的任务已达上限。',
    replayTruncated: '本次回放省略了部分实时事件。完成后可在任务历史中查看结果。',
    workbenchDocs: '工作台与 Bunny 使用说明和 API',
    docsFailed: '无法加载文档，请关闭后重试。',
    runtimeSkills: '内置技能', modelLabel: '模型', workspace: '项目工作区', rootFolder: '资料空间', searchTasks: '搜索任务',
    noMatchingTasks: '没有匹配的任务。', renameTask: '重命名', workspaceFiles: '工作区文件',
    welcomeTitle: '开始一个新任务', welcomeHint: '描述你想完成的工作，也可以先从资料空间选择文件。',
    browseFiles: '浏览文件', closeFiles: '关闭文件面板', uploadFiles: '上传文件',
    newFolder: '新建文件夹', refreshFiles: '刷新', useFolder: '在此开始新任务',
    folderName: '文件夹名称', emptyFolder: '这个文件夹是空的。', readingFiles: '正在读取文件…',
    limitedFiles: '仅显示前 1,000 项。', attachFile: '加入消息', downloadFile: '下载', previewFile: '预览', previewTooLarge: '文件过大，请下载后查看。',
    file_exists: '同名文件已存在，请更换名称。', path_not_found: '文件或文件夹已不存在。',
    invalid_name: '文件名无效。', workspace_mismatch: '这个任务属于另一个工作区。',
    clearConfirm: '确认清除当前账号的任务和工作区文件？此操作无法撤销。',
  },
  en: {
    bunnyTitle: 'Bunny workbench', bunnyObjective: 'What should Bunny accomplish?', bunnyPlan: 'Create plan',
    bunnyApproving: 'Starting tasks…', bunnyPlanning: 'Planning tasks…', bunnyApprove: 'Approve and run in parallel',
    bunnyStop: 'Stop this batch', bunnyStopping: 'Stopping…', bunnyFiles: 'View deliverables',
    bunnyOpenTask: 'Open task', bunnyTaskTitle: 'Task title', bunnyTaskPrompt: 'Task instructions',
    bunnyReview: 'Summarize results', bunnyReviewing: 'Reviewing task results…',
    bunny_review_failed: 'The review failed. Try again.', invalid_plan: 'Enter a title and instructions for every task.', bunny_plan_failed: 'The model did not return a usable plan. Revise the objective and try again.',
    bunny_busy: 'A batch is already running.', bunny_not_draft: 'This batch has already started.',
    bunny_not_running: 'This batch has already stopped or finished.', bunny_draft: 'Awaiting approval',
    bunny_queued: 'Queued', bunny_running: 'Running', bunny_completed: 'Completed', bunny_failed: 'Failed',
    bunny_stopped: 'Stopped', bunny_interrupted: 'Interrupted', bunny_empty: 'No Bunny tasks yet.',
    detachRun: 'Leave running', runningTasks: 'Running in background',
    run_busy: 'This task is already running or the in-progress task limit has been reached.',
    replayTruncated: 'Some live events were omitted from this replay. Check the task history for the final result.',
    workbenchDocs: 'Workbench and Bunny guide and API',
    docsFailed: 'Unable to load documentation. Close and retry.',
    runtimeSkills: 'Built-in skills', modelLabel: 'Model', workspace: 'Project workspace', rootFolder: 'Space', searchTasks: 'Search tasks',
    noMatchingTasks: 'No matching tasks.', renameTask: 'Rename', workspaceFiles: 'Workspace files',
    welcomeTitle: 'Start a new task', welcomeHint: 'Describe what you want to do, or choose files from your Space.',
    browseFiles: 'Browse files', closeFiles: 'Close files panel', uploadFiles: 'Upload',
    newFolder: 'New folder', refreshFiles: 'Refresh', useFolder: 'Start a task here',
    folderName: 'Folder name', emptyFolder: 'This folder is empty.', readingFiles: 'Loading files…',
    limitedFiles: 'Showing the first 1,000 entries.', attachFile: 'Attach to message', downloadFile: 'Download', previewFile: 'Preview', previewTooLarge: 'Download this file to view it. It is too large to preview.',
    file_exists: 'This name already exists. Choose a different name.', path_not_found: 'This file or folder no longer exists.',
    invalid_name: 'The file name is invalid.', workspace_mismatch: 'This task belongs to another workspace.',
    clearConfirm: 'Clear this account’s tasks and workspace files? This cannot be undone.',
  },
};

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
  workspace: '',
  directory: '',
  folderChoices: [],
  fileRequest: 0,
  uploadOnly: false,
  uploading: false,
  busy: false,
  conversations: [],
  skills: [],
  attachments: [],
  abort: null,
  runId: null,
  activeRuns: [],
  activePoll: null,
  detaching: false,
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
  return table[key] ?? WORKSPACE_TEXT[state.locale]?.[key] ?? STRINGS.zh[key] ?? key;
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
  dom.navSkillsLabel.textContent = t('runtimeSkills');
  dom.tasksTitle.textContent = t('tasksTitle');
  dom.tasksEmpty.textContent = t('tasksEmpty');
  dom.skillsTitle.textContent = t('skillsTitle');
  dom.skillsHint.textContent = t('skillsHint');
  dom.statusDisclaimer.textContent = t('disclaimer');
  dom.model.setAttribute('aria-label', t('modelLabel'));
  renderWorkspace();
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
  dom.apiDoc.append(hint, fileButton(t('workbenchDocs'), () => void openWorkbenchDocs()));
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

function element(id) {
  return document.getElementById(id);
}

function renderWorkspace() {
  for (const label of document.querySelectorAll('[data-text]')) label.textContent = t(label.dataset.text);
  for (const input of document.querySelectorAll('[data-placeholder]')) {
    input.placeholder = t(input.dataset.placeholder);
    input.setAttribute('aria-label', input.placeholder);
  }
  for (const button of document.querySelectorAll('[data-label]')) {
    button.setAttribute('aria-label', t(button.dataset.label));
  }
  const select = element('workspace-select');
  const usedFolders = state.conversations.map((item) => item.workspace ?? '');
  const folders = new Set(['', ...state.folderChoices, ...usedFolders, state.workspace]);
  select.replaceChildren(...[...folders].map((folder) => new Option(folder || t('rootFolder'), folder)));
  select.value = state.workspace;
  select.disabled = state.busy || state.uploading;

  const current = state.conversations.find((item) => item.id === state.sessionId);
  const title = current?.title ?? t('newTaskTitle');
  dom.threadTitle.textContent = title;
  element('rename-task').hidden = !current;
  element('welcome').hidden = state.busy || Boolean(state.sessionId) || dom.thread.childElementCount > 0;
}

function fileUrl(pathname, key, value) {
  return '/__mc/api/v1/' + pathname + '?' + new URLSearchParams({ [key]: value });
}

function fileButton(title, onClick, className = 'chip') {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = title;
  button.className = className;
  button.addEventListener('click', onClick);
  return button;
}

async function refreshFolders() {
  const { entries } = await api(fileUrl('files', 'directory', ''));
  state.folderChoices = entries.filter((entry) => entry.kind === 'directory').map((entry) => entry.path);
  renderWorkspace();
}

function attachWorkspaceFile(file) {
  if (state.busy || state.attachments.some((item) => item.path === file.path)) return;
  state.attachments.push({ name: file.name, path: file.path });
  renderAttachments();
  if (matchMedia('(max-width: 1000px)').matches) closeFiles();
  dom.prompt.focus();
}

async function openWorkbenchDocs() {
  const content = element('workbench-doc-content');
  content.textContent = '';
  element('workbench-doc').showModal();
  try {
    const response = await fetch(new URL('./workbench.' + state.locale + '.md', import.meta.url));
    if (!response.ok) throw new Error('docsFailed');
    content.innerHTML = renderMarkdown(await response.text());
  } catch {
    content.textContent = t('docsFailed');
  }
}

async function fetchWorkspaceFile(file, retried = false) {
  const token = await ensureToken();
  const response = await fetch(fileUrl('files/download', 'path', file.path), {
    headers: { Authorization: 'Bearer ' + token },
  });
  if (response.status === 401 && !retried) {
    await requestToken(state.bridge);
    return fetchWorkspaceFile(file, true);
  }
  if (!response.ok) throw new Error((await response.json()).error);
  return response;
}

async function downloadWorkspaceFile(file) {
  try {
    const response = await fetchWorkspaceFile(file);
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (error) {
    toast(t(error.message));
  }
}

const PREVIEW_SIZE = 1024 * 1024;
const PREVIEW_EXTENSIONS = /\.(md|txt|log|csv|json|ya?ml|xml|html?|css|js|ts|py|sh)$/i;
let previewRequest = 0;

async function previewWorkspaceFile(file) {
  const sequence = ++previewRequest;
  const content = element('preview-content');
  element('preview-title').textContent = file.name;
  content.textContent = t('readingFiles');
  element('file-preview').showModal();
  try {
    const response = await fetchWorkspaceFile(file);
    const size = Number(response.headers.get('Content-Length'));
    if (size > PREVIEW_SIZE) {
      await response.body?.cancel();
      if (sequence === previewRequest) content.textContent = t('previewTooLarge');
      return;
    }
    const text = await response.text();
    if (sequence !== previewRequest) return;
    if (text.length > PREVIEW_SIZE) {
      content.textContent = t('previewTooLarge');
      return;
    }
    const result = document.createElement(/\.md$/i.test(file.name) ? 'div' : 'pre');
    if (result.tagName === 'DIV') {
      result.className = 'markdown';
      result.innerHTML = renderMarkdown(text);
    } else {
      result.textContent = text;
    }
    content.replaceChildren(result);
  } catch (error) {
    if (sequence === previewRequest) content.textContent = t(error.message);
  }
}

async function refreshFiles(directory = state.directory) {
  state.directory = directory;
  const request = ++state.fileRequest;
  const status = element('file-status');
  const list = element('file-list');
  const crumbs = element('file-path');
  list.replaceChildren();
  status.textContent = t('readingFiles');
  const parts = directory ? directory.split('/') : [];
  crumbs.replaceChildren(fileButton(t('rootFolder'), () => void refreshFiles(''), 'crumb'));
  for (const [index, part] of parts.entries()) {
    const target = parts.slice(0, index + 1).join('/');
    crumbs.append(fileButton(part, () => void refreshFiles(target), 'crumb'));
  }
  element('use-folder').hidden = directory === state.workspace || state.busy;
  try {
    const { entries, truncated } = await api(fileUrl('files', 'directory', directory));
    if (request !== state.fileRequest) return;
    status.textContent = truncated ? t('limitedFiles') : entries.length ? '' : t('emptyFolder');
    for (const entry of entries) {
      const row = document.createElement('li');
      if (entry.kind === 'directory') {
        row.append(fileButton('▸ ' + entry.name, () => void refreshFiles(entry.path), 'file-name'));
      } else {
        const name = document.createElement('span');
        name.className = 'file-name';
        name.textContent = entry.name;
        name.title = entry.name;
        row.append(name);
        if (PREVIEW_EXTENSIONS.test(entry.name)) {
          row.append(fileButton(t('previewFile'), () => void previewWorkspaceFile(entry)));
        }
        row.append(fileButton(t('attachFile'), () => attachWorkspaceFile(entry)),
          fileButton(t('downloadFile'), () => void downloadWorkspaceFile(entry)));
      }
      list.append(row);
    }
  } catch (error) {
    if (request === state.fileRequest) status.textContent = t(error.message);
  }
}

function openFiles(directory = state.workspace) {
  dom.app.classList.add('files-open');
  element('workspace-files').hidden = false;
  element('toggle-files').setAttribute('aria-expanded', 'true');
  void refreshFiles(directory);
}

function closeFiles() {
  dom.app.classList.remove('files-open');
  element('workspace-files').hidden = true;
  element('toggle-files').setAttribute('aria-expanded', 'false');
}

let bunnyTimer;
let bunnyBusy = false;
const bunnyEdits = new Map();

function editBunnyTask(details, task) {
  const title = document.createElement('input');
  title.value = task.title;
  title.maxLength = 120;
  title.setAttribute('aria-label', t('bunnyTaskTitle'));
  title.addEventListener('input', () => { task.title = title.value; });
  const prompt = document.createElement('textarea');
  prompt.value = task.prompt;
  prompt.rows = 4;
  prompt.maxLength = 4000;
  prompt.setAttribute('aria-label', t('bunnyTaskPrompt'));
  prompt.addEventListener('input', () => { task.prompt = prompt.value; });
  details.append(title, prompt);
}


function renderBunnyJobs(jobs) {
  const board = element('bunny-jobs');
  // Keep the currently open task details open during polling.
  const expanded = new Set([...board.querySelectorAll('details[open]')].map((node) => node.dataset.key));
  board.replaceChildren();
  if (!jobs.length) {
    board.textContent = t('bunny_empty');
    return;
  }
  for (const job of jobs) {
    if (job.status === 'draft' && !bunnyEdits.has(job.id)) {
      bunnyEdits.set(job.id, job.tasks.map(({ title, prompt }) => ({ title, prompt })));
    }
    const article = document.createElement('article');
    const heading = document.createElement('h3');
    heading.textContent = job.objective;
    const status = document.createElement('p');
    status.className = 'bunny-job-status';
    status.textContent = t('bunny_' + job.status);
    article.append(heading, status);
    if (job.review) {
      const review = document.createElement('div');
      review.className = 'bunny-review';
      review.innerHTML = renderMarkdown(job.review);
      article.append(review);
    }
    for (const [index, task] of job.tasks.entries()) {
      const details = document.createElement('details');
      details.dataset.key = job.id + ':' + index;
      details.open = expanded.has(details.dataset.key);
      const summary = document.createElement('summary');
      summary.textContent = task.title + ' · ' + t('bunny_' + task.status);
      details.append(summary);
      const editable = bunnyEdits.get(job.id)?.[index];
      if (job.status === 'draft' && editable) {
        editBunnyTask(details, editable);
      } else {
        const prompt = document.createElement('p');
        prompt.textContent = task.prompt;
        details.append(prompt);
      }
      if (task.result) {
        const result = document.createElement('div');
        result.className = 'markdown';
        result.innerHTML = renderMarkdown(task.result);
        details.append(result);
      }
      if (task.workspace) {
        details.append(fileButton(t('bunnyFiles'), () => {
          element('bunny-board').close();
          openFiles(task.workspace);
        }));
      }
      if (task.sessionId) {
        details.append(fileButton(t('bunnyOpenTask'), async () => {
          if (state.busy) return;
          await refreshConversations();
          const conversation = state.conversations.find((item) => item.id === task.sessionId);
          if (conversation) {
            element('bunny-board').close();
            openConversation(conversation);
          }
        }));
      }
      article.append(details);
    }
    if (job.status === 'draft') {
      article.append(fileButton(t('bunnyApprove'), () => void bunnyAction('approve', {
        id: job.id, modelId: job.modelId, tasks: bunnyEdits.get(job.id),
      })));
    } else if (job.status === 'running') {
      article.append(fileButton(t('bunnyStop'), () => void bunnyAction('stop', { id: job.id })));
    } else if (!job.review && job.tasks.some((task) => task.result)) {
      article.append(fileButton(t('bunnyReview'), () => void bunnyAction('review', {
        id: job.id, modelId: job.modelId,
      })));
    }
    if (job.status !== 'draft') bunnyEdits.delete(job.id);
    board.append(article);
  }
}

async function refreshBunny() {
  clearTimeout(bunnyTimer);
  if (!element('bunny-board').open) return;
  try {
    const { jobs } = await api('/__mc/api/v1/bunny');
    if (!element('bunny-board').open) return;
    const editing = document.activeElement?.matches('#bunny-jobs input, #bunny-jobs textarea');
    if (!editing) renderBunnyJobs(jobs);
    if (editing || jobs.some((job) => job.status === 'running')) bunnyTimer = setTimeout(refreshBunny, 2000);
  } catch (error) {
    element('bunny-status').textContent = t(error.message);
  }
}

async function bunnyAction(action, data) {
  if (bunnyBusy) return;
  if (action === 'plan' && !state.modelId) {
    element('bunny-status').textContent = t('noModels');
    return;
  }
  bunnyBusy = true;
  const status = element('bunny-status');
  status.textContent = t({ plan: 'bunnyPlanning', approve: 'bunnyApproving', stop: 'bunnyStopping', review: 'bunnyReviewing' }[action]);
  try {
    await api('/__mc/api/v1/bunny', { method: 'POST', body: JSON.stringify({ action, ...data }) });
    if (action === 'plan') element('bunny-objective').value = '';
    status.textContent = '';
    await refreshBunny();
  } catch (error) {
    status.textContent = t(error.message);
  } finally {
    bunnyBusy = false;
  }
}

async function renameTask() {
  const current = state.conversations.find((item) => item.id === state.sessionId);
  if (!current) return;
  const title = window.prompt(t('renameTask'), current.title)?.trim();
  if (!title || title === current.title) return;
  try {
    await api('/__mc/api/v1/conversations', { method: 'PATCH', body: JSON.stringify({ id: current.id, title }) });
    await refreshConversations();
  } catch (error) {
    toast(t(error.message));
  }
}

function renderTaskList() {
  const running = element('active-task-list');
  running.replaceChildren();
  for (const run of state.activeRuns) {
    if (run.id === state.runId) continue;
    const item = document.createElement('li');
    const button = fileButton(run.prompt.replace(/\s+/g, ' ').slice(0, 60), () => void viewActiveRun(run), 'task active-run');
    button.disabled = state.busy || state.uploading;
    button.title = t('runningTasks');
    item.append(button);
    running.append(item);
  }
  dom.taskList.innerHTML = '';
  const search = element('task-search').value.trim().toLocaleLowerCase();
  const tasks = state.conversations.filter((item) => (item.workspace ?? '') === state.workspace &&
    item.title.toLocaleLowerCase().includes(search));
  dom.tasksEmpty.hidden = tasks.length > 0;
  dom.tasksEmpty.textContent = t(search ? 'noMatchingTasks' : 'tasksEmpty');
  for (const conversation of tasks) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.disabled = state.busy;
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
  if (state.busy || state.uploading) return;
  state.sessionId = conversation.id;
  state.workspace = conversation.workspace ?? '';
  state.attachments = [];
  dom.prompt.value = '';
  autoGrow();
  renderAttachments();
  renderConversation(conversation);
  renderWorkspace();
  renderTaskList();
  closeSidebar();
}

function startNewTask() {
  if (state.busy || state.uploading) return;
  state.sessionId = null;
  state.attachments = [];
  renderAttachments();
  dom.thread.innerHTML = '';
  dom.prompt.value = '';
  autoGrow();
  renderWorkspace();
  renderTaskList();
  closeSidebar();
  dom.prompt.focus();
}

async function refreshConversations() {
  try {
    const payload = await api('/__mc/api/v1/conversations');
    state.conversations = Array.isArray(payload?.conversations) ? payload.conversations : [];
  } catch (error) {
    toast(t(error.message));
  }
  renderWorkspace();
  renderTaskList();
}

/* ------------------------------------------------------------------ */
/* Chat                                                                */
/* ------------------------------------------------------------------ */

async function consumeTurn(response, turn) {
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

  state.runId = response.headers.get('X-MiniMax-Run-ID');
  element('detach-run').hidden = !state.runId;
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
        if (event.stopped) addNote(t('stop'));
        continue;
      }
      if (event?.type === 'gateway.replay_truncated') addNote(t('replayTruncated'));
      if (event?.type === 'gateway.error') addNote(t('sendFailed') + ': ' + t(event.code ?? ''));
    }
  }
}

async function refreshActiveRuns() {
  clearTimeout(state.activePoll);
  const { runs } = await api('/__mc/api/v1/runs');
  const completed = state.activeRuns.some((prior) => !runs.some((run) => run.id === prior.id));
  state.activeRuns = runs;
  renderTaskList();
  if (completed) await refreshConversations();
  if (runs.length) {
    state.activePoll = setTimeout(() => {
      void refreshActiveRuns().catch((error) => toast(t(error.message)));
    }, 3000);
  }
}

async function restoreActiveRun() {
  await refreshActiveRuns();
  const current = state.activeRuns.at(-1);
  if (current) await viewActiveRun(current);
}

async function finishRunView() {
  const detached = state.detaching;
  state.detaching = false;
  state.busy = false;
  state.abort = null;
  state.runId = null;
  element('detach-run').hidden = true;
  setComposerState(false);
  if (detached) startNewTask();
  await Promise.all([
    refreshActiveRuns().catch((error) => toast(t(error.message))),
    refreshConversations(),
  ]);
  if (!element('workspace-files').hidden) void refreshFiles();
}

async function viewActiveRun(current) {
  if (state.busy || state.uploading) return;
  state.workspace = current.workspace;
  const conversation = state.conversations.find((item) => item.id === current.sessionId);
  if (conversation) openConversation(conversation);
  else startNewTask();
  state.busy = true;
  state.runId = current.id;
  state.abort = new AbortController();
  setComposerState(true);
  addUserMessage(current.prompt);
  const turn = createTurn();
  try {
    const token = await ensureToken();
    const response = await fetch(fileUrl('runs', 'id', current.id), {
      headers: { Authorization: 'Bearer ' + token },
      signal: state.abort.signal,
    });
    await consumeTurn(response, turn);
  } catch (error) {
    if (!state.detaching) addNote(t('sendFailed') + ': ' + t(error.message));
  } finally {
    await finishRunView();
  }
}

async function sendTurn() {
  const prompt = dom.prompt.value.trim();
  if (!prompt || state.busy || state.uploading) return;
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
        workspace: state.workspace,
        background: true,
        files: files.length ? files : undefined,
      }),
      signal: state.abort.signal,
    });

    await consumeTurn(response, turn);
  } catch (error) {
    if (error?.name === 'AbortError') {
      if (!state.detaching) addNote(t('stop'));
    } else {
      addNote(t('sendFailed') + ': ' + String(error?.message ?? error));
    }
  } finally {
    await finishRunView();
  }
}

function setComposerState(busy) {
  dom.send.textContent = busy ? '■' : '↑';
  dom.send.classList.toggle('stop', busy);
  dom.send.setAttribute('aria-label', busy ? t('stop') : t('send'));
  dom.prompt.disabled = busy;
  dom.attach.disabled = busy;
  dom.newTask.disabled = busy || state.uploading;
  dom.send.disabled = state.uploading;
  renderWorkspace();
  renderTaskList();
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

async function uploadAttachments(files, directory, attach) {
  for (const file of files) {
    if (file.size > 10 * 1024 * 1024) {
      toast(t('attachTooLarge'));
      continue;
    }
    try {
      const contentBase64 = await readAsBase64(file);
      const stored = await api('/__mc/api/v1/files', {
        method: 'POST',
        body: JSON.stringify({ name: file.name, contentBase64, directory }),
      });
      if (attach && stored?.relativePath) attachWorkspaceFile({ name: stored.name, path: stored.relativePath });
    } catch (error) {
      toast(t(['file_exists', 'invalid_name'].includes(error.message) ? error.message : 'attachFailed'));
    }
  }
  renderAttachments();
}

/* ------------------------------------------------------------------ */
/* Layout helpers                                                      */
/* ------------------------------------------------------------------ */

function autoGrow() {
  dom.prompt.style.height = 'auto';
  const height = dom.prompt.scrollHeight;
  dom.prompt.style.height = Math.min(height, 220) + 'px';
  dom.prompt.style.overflowY = height > 220 ? 'auto' : 'hidden';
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
    await Promise.all([refreshModels(), refreshSkills(), refreshConversations(), refreshFolders()]);
    await refreshUsage();
    watchPlatformLocale(bridge);
    dom.boot.hidden = true;
    dom.app.hidden = false;
    dom.prompt.focus();
    void restoreActiveRun().catch((error) => toast(t(error.message)));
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

element('detach-run').addEventListener('click', () => {
  if (!state.runId || !state.abort) return;
  state.detaching = true;
  state.abort.abort();
});
dom.send.addEventListener('click', (event) => {
  if (state.busy) {
    event.preventDefault();
    if (!state.runId) state.abort?.abort();
    else void api(fileUrl('runs', 'id', state.runId), { method: 'DELETE' })
      .catch((error) => toast(t(error.message)));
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
  if (state.busy || state.uploading || !window.confirm(t('clearConfirm'))) return;
  await api('/__mc/api/v1/data/clear', { method: 'POST', body: '{}' });
  toast(t('cleared'));
  state.workspace = '';
  state.conversations = [];
  startNewTask();
  closeFiles();
  await refreshFolders();
  await refreshUsage();
});

dom.model.addEventListener('change', () => {
  state.modelId = dom.model.value;
});

function chooseFiles(uploadOnly) {
  state.uploadOnly = uploadOnly;
  dom.fileInput.click();
}

element('workbench-doc-close').addEventListener('click', () => element('workbench-doc').close());

element('preview-close').addEventListener('click', () => element('file-preview').close());
element('file-preview').addEventListener('close', () => {
  previewRequest += 1;
  element('preview-content').replaceChildren();
});

element('nav-bunny').addEventListener('click', () => {
  closeSidebar();
  const model = state.models.find((item) => item.id === state.modelId);
  element('bunny-context').textContent = [state.workspace || t('rootFolder'), model?.name].filter(Boolean).join(' · ');
  element('bunny-status').textContent = '';
  element('bunny-board').showModal();
  void refreshBunny();
});
element('bunny-close').addEventListener('click', () => element('bunny-board').close());
element('bunny-board').addEventListener('close', () => clearTimeout(bunnyTimer));
element('bunny-plan').addEventListener('submit', (event) => {
  event.preventDefault();
  void bunnyAction('plan', {
    objective: element('bunny-objective').value, modelId: state.modelId, workspace: state.workspace,
  });
});

element('task-search').addEventListener('input', renderTaskList);
element('workspace-select').addEventListener('change', (event) => {
  state.workspace = event.target.value;
  startNewTask();
  if (!element('workspace-files').hidden) openFiles();
});
element('rename-task').addEventListener('click', () => void renameTask());
element('browse-files').addEventListener('click', () => openFiles());
element('toggle-files').addEventListener('click', () => {
  if (element('workspace-files').hidden) openFiles();
  else closeFiles();
});
element('close-files').addEventListener('click', closeFiles);
element('refresh-files').addEventListener('click', () => void refreshFiles());
element('upload-files').addEventListener('click', () => chooseFiles(true));
element('use-folder').addEventListener('click', () => {
  if (state.busy || state.uploading) return;
  state.workspace = state.directory;
  startNewTask();
});
element('new-folder').addEventListener('click', async () => {
  const name = window.prompt(t('folderName'))?.trim();
  if (!name) return;
  try {
    const directory = state.directory;
    await api('/__mc/api/v1/folders', { method: 'POST', body: JSON.stringify({ name, directory }) });
    await refreshFolders();
    await refreshFiles(directory);
  } catch (error) {
    toast(t(error.message));
  }
});
dom.attach.addEventListener('click', () => chooseFiles(false));
dom.fileInput.addEventListener('change', async () => {
  const files = [...(dom.fileInput.files ?? [])];
  dom.fileInput.value = '';
  if (state.uploading || files.length === 0) return;
  const uploadOnly = state.uploadOnly;
  state.uploading = true;
  dom.send.disabled = true;
  dom.newTask.disabled = true;
  renderWorkspace();
  try {
    await uploadAttachments(files, uploadOnly ? state.directory : state.workspace, !uploadOnly);
    if (!element('workspace-files').hidden) await refreshFiles();
  } finally {
    state.uploading = false;
    dom.send.disabled = false;
    dom.newTask.disabled = state.busy;
    renderWorkspace();
  }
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
