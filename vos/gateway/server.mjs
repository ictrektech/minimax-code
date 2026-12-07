/**
 * The MiniMax Code VOS gateway.
 *
 * One process serves the whole application:
 *
 *   /__mc/health              liveness probe
 *   /__mc/api/v1/me           account, settings and effective language
 *   /__mc/api/v1/models       the models this VOS account added in V-Scheduler
 *   /__mc/api/v1/settings     interface language and tool permissions
 *   /__mc/api/v1/data         storage usage for this account
 *   /__mc/api/v1/data/clear   remove everything this account produced
 *   /__mc/api/v1/conversations  the task list of this account
 *   /__mc/api/v1/skills       the skills the runtime ships with
 *   /__mc/api/v1/files        store an attachment in the account workspace
 *   /__mc/api/v1/chat         one chat turn, streamed as server-sent events
 *   everything else           the web interface
 *
 * Every API request carries the VOS access token the page obtained from the
 * VOS shell. The gateway verifies it before doing anything else: the token is
 * both the account identity and the V-Scheduler credential, so a request that
 * cannot be verified can neither read nor spend anything.
 */
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

import { config } from './config.mjs';
import { approveBunnyJob, hasBunnyActivity, listBunnyJobs, planBunnyJob, reviewBunnyJob, stopBunnyJob } from './bunny.mjs';
import { listConversations, recordTurn, renameConversation } from './conversations.mjs';
import { logger } from './log.mjs';
import { resolveLocale } from './locale.mjs';
import { listModels, SchedulerError } from './scheduler.mjs';
import { DEFAULT_SETTINGS, readSettings, writeSettings } from './settings.mjs';
import { listSkills } from './skills.mjs';
import { clearUserData, ensureUserDirs, usage, workspaceDir } from './storage.mjs';
import { authenticate, bearerFrom } from './vos-auth.mjs';
import { runTurn, RuntimeError } from './runtime.mjs';
import { getRun, listRuns, startRun, streamRun } from './runs.mjs';
import {
  createFolder, inWorkspace, listWorkspace, MAX_FILE_BYTES, openWorkspaceFile,
  uploadFile, WorkspaceError, workspacePath,
} from './workspace.mjs';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readBody(req, limit = 1_000_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('request body too large');
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Error('request body is not valid JSON');
  }
}

/** Authenticate the request and return the account it belongs to. */
async function requireAccount(req, res) {
  const token = bearerFrom(req.headers);
  const result = await authenticate(token);
  if (!result.ok) {
    sendJson(res, result.status, { error: result.error });
    return undefined;
  }
  await ensureUserDirs(result.account.id);
  return { account: result.account, token };
}

function effectiveLocale(req, settings, account) {
  return resolveLocale(
    settings.locale,
    req.headers['x-vos-locale'] || account?.locale,
    req.headers['accept-language'],
    config.locale,
  );
}

async function serveStatic(req, res, pathname) {
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const target = path.resolve(config.webRoot, relative);
  if (target !== config.webRoot && !target.startsWith(config.webRoot + path.sep)) {
    sendJson(res, 400, { error: 'invalid_path' });
    return;
  }
  try {
    const body = await fs.readFile(target);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(target).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-cache',
    });
    res.end(body);
  } catch {
    // Unknown paths fall back to the shell so a deep link still opens.
    if (path.extname(target)) {
      sendJson(res, 404, { error: 'not_found' });
      return;
    }
    try {
      const body = await fs.readFile(path.join(config.webRoot, 'index.html'));
      res.writeHead(200, {
        'Content-Type': MIME['.html'],
        'Content-Length': body.length,
        'Cache-Control': 'no-cache',
      });
      res.end(body);
    } catch {
      sendJson(res, 404, { error: 'not_found' });
    }
  }
}

async function handleChat(req, res) {
  const auth = await requireAccount(req, res);
  if (!auth) return;
  const { account, token } = auth;

  let body;
  try {
    body = await readBody(req);
  } catch (error) {
    sendJson(res, 400, { error: String(error?.message ?? error) });
    return;
  }

  if (!body || typeof body.prompt !== 'string' || !body.prompt.trim()) {
    sendJson(res, 400, { error: 'empty_prompt' });
    return;
  }
  if (body.background !== undefined && typeof body.background !== 'boolean') {
    throw new WorkspaceError('invalid_request');
  }
  const sessionId = body.sessionId ?? undefined;
  let workspace = workspacePath(body.workspace);
  if (sessionId !== undefined) {
    const session = (await listConversations(account.id)).find((item) => item.id === sessionId);
    if (!session) throw new WorkspaceError('conversation_not_found', 404);
    if (body.workspace !== undefined && session.workspace !== workspace) {
      throw new WorkspaceError('workspace_mismatch', 409);
    }
    workspace = session.workspace;
  }
  await inWorkspace(account.id, workspace, () => {});
  const files = [];
  const root = workspaceDir(account.id);
  if (body.files !== undefined) {
    if (!Array.isArray(body.files) || body.files.length > 20 ||
      body.files.some((file) => typeof file !== 'string')) {
      throw new WorkspaceError('invalid_attachment');
    }
    for (const value of body.files) {
      const relative = workspacePath(value.startsWith(root + '/') ? value.slice(root.length + 1) : value);
      await openWorkspaceFile(account.id, relative, () => {});
      files.push(path.join(root, relative));
    }
  }
  const settings = await readSettings(account.id);
  let models;
  try {
    models = await listModels(token);
  } catch (error) {
    const status = error instanceof SchedulerError ? error.status : 502;
    sendJson(res, status, { error: 'scheduler_unavailable', detail: String(error?.message ?? error) });
    return;
  }
  if (models.length === 0) {
    sendJson(res, 409, { error: 'no_models' });
    return;
  }

  const requested = String(body.modelId ?? '');
  const selected = models.find((model) => model.id === requested) ?? models[0];
  const permissionMode = body.permissionMode ?? settings.permissionMode ?? DEFAULT_SETTINGS.permissionMode;
  if (!['smart', 'full', 'off'].includes(permissionMode)) {
    throw new WorkspaceError('invalid_permission_mode');
  }

  const work = (send, signal) => executeChat({
    account, token, prompt: body.prompt, modelId: selected.id, models, permissionMode,
    sessionId, workspace, files, signal, send,
  });
  if (body.background === true) {
    const run = startRun(account.id, { sessionId: sessionId ?? null, workspace, prompt: body.prompt }, work);
    streamRun(run, res);
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  const send = (event) => {
    if (res.writableEnded) return;
    res.write('data: ' + JSON.stringify(event) + '\n\n');
  };

  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableFinished) controller.abort();
  });

  try {
    await work(send, controller.signal);
  } finally {
    if (!res.writableEnded) res.end();
  }
}

async function executeChat({ account, token, prompt, modelId, models, permissionMode,
  sessionId, workspace, files, signal, send }) {
  // The page renders one activity row per turn, so the gateway counts the
  // reasoning items and the tool calls while it forwards the event stream.
  const reasoningIds = new Set();
  const toolIds = new Set();
  let shellTools = 0;
  let answer = '';

  const onEvent = (event) => {
    const item = event?.item;
    if (item?.id) {
      if (item.type === 'reasoning') reasoningIds.add(item.id);
      else if (item.type === 'tool_call') {
        if (!toolIds.has(item.id) && /bash|shell|command/i.test(String(item.toolCall?.name ?? ''))) shellTools += 1;
        toolIds.add(item.id);
      }
      else if (item.type === 'agent_message' && typeof item.contentDelta === 'string') {
        if (answer.length < 20_000) answer = (answer + item.contentDelta).slice(0, 20_000);
      }
    }
    send(event);
  };

  try {
    const result = await runTurn({
      account,
      token,
      prompt,
      modelId,
      models,
      permissionMode,
      sessionId,
      workspace,
      files,
      onEvent,
      signal,
    });

    if (result.sessionId) {
      await recordTurn(account.id, {
        sessionId: result.sessionId,
        workspace,
        prompt,
        text: answer,
        reasoning: reasoningIds.size,
        tools: toolIds.size,
        shell: shellTools,
      }).catch((error) => {
        logger.warn('Could not update the conversation index', {
          reason: String(error?.message ?? error),
        });
      });
    }
    send({ type: 'gateway.done', sessionId: result.sessionId, exitCode: result.exitCode,
      ...(signal.aborted ? { stopped: true } : {}),
    });
    if (result.exitCode !== 0 && result.stderr) {
      logger.warn('Turn exited with a non-zero code', {
        exitCode: result.exitCode,
        account: account.id,
      });
    }
  } catch (error) {
    const code = error instanceof RuntimeError ? error.code : 'runtime_failed';
    logger.error('Turn failed', { code, account: account.id });
    send({ type: 'gateway.error', code, message: String(error?.message ?? error) });
  }
}

async function handleApi(req, res, { pathname, searchParams }) {
  if (pathname === '/__mc/health') {
    sendJson(res, 200, { status: 'ok', version: process.env.MINIMAX_CODE_VERSION ?? 'dev' });
    return true;
  }

  if (pathname === '/__mc/api/v1/me') {
    const auth = await requireAccount(req, res);
    if (!auth) return true;
    const settings = await readSettings(auth.account.id);
    sendJson(res, 200, {
      account: { id: auth.account.id, name: auth.account.name, email: auth.account.email },
      settings,
      locale: effectiveLocale(req, settings, auth.account),
      availableLocales: ['follow-vos', 'zh', 'en'],
      permissionModes: ['smart', 'full', 'off'],
    });
    return true;
  }

  if (pathname === '/__mc/api/v1/models') {
    const auth = await requireAccount(req, res);
    if (!auth) return true;
    try {
      const models = await listModels(auth.token);
      sendJson(res, 200, { models });
    } catch (error) {
      const status = error instanceof SchedulerError ? error.status : 502;
      sendJson(res, status, {
        error: 'scheduler_unavailable',
        detail: String(error?.message ?? error),
      });
    }
    return true;
  }

  if (pathname === '/__mc/api/v1/settings') {
    const auth = await requireAccount(req, res);
    if (!auth) return true;
    if (req.method === 'GET') {
      const settings = await readSettings(auth.account.id);
      sendJson(res, 200, { settings, locale: effectiveLocale(req, settings, auth.account) });
      return true;
    }
    let body;
    try {
      body = await readBody(req);
    } catch (error) {
      sendJson(res, 400, { error: String(error?.message ?? error) });
      return true;
    }
    const patch = {};
    if (body.locale !== undefined) patch.locale = body.locale;
    if (body.permissionMode !== undefined) patch.permissionMode = body.permissionMode;
    const settings = await writeSettings(auth.account.id, patch);
    sendJson(res, 200, { settings, locale: effectiveLocale(req, settings, auth.account) });
    return true;
  }

  if (pathname === '/__mc/api/v1/data') {
    const auth = await requireAccount(req, res);
    if (!auth) return true;
    sendJson(res, 200, await usage(auth.account.id));
    return true;
  }

  if (pathname === '/__mc/api/v1/data/clear') {
    const auth = await requireAccount(req, res);
    if (!auth) return true;
    if (hasBunnyActivity(auth.account.id) || listRuns(auth.account.id).length) {
      throw new WorkspaceError('run_busy', 409);
    }
    sendJson(res, 200, await clearUserData(auth.account.id));
    return true;
  }

  if (pathname === '/__mc/api/v1/bunny') {
    const auth = await requireAccount(req, res);
    if (!auth) return true;
    if (req.method === 'GET') {
      sendJson(res, 200, { jobs: await listBunnyJobs(auth.account.id) });
      return true;
    }
    if (req.method !== 'POST') throw new WorkspaceError('method_not_allowed', 405);
    const body = await readBody(req, 24_000).catch(() => null);
    if (!body || !['plan', 'approve', 'stop', 'review'].includes(body.action)) {
      throw new WorkspaceError('invalid_request');
    }
    if (body.action === 'stop') {
      sendJson(res, 202, await stopBunnyJob(auth.account.id, body.id));
      return true;
    }
    const models = await listModels(auth.token).catch(() => {
      throw new WorkspaceError('scheduler_unavailable', 502);
    });
    const model = models.find((entry) => entry.id === body.modelId);
    if (!model) throw new WorkspaceError('no_model', 409);
    if (body.action === 'plan') {
      sendJson(res, 201, { job: await planBunnyJob({ ...auth, model, body }) });
    } else if (body.action === 'review') {
      sendJson(res, 200, { job: await reviewBunnyJob({ ...auth, model, id: body.id }) });
    } else {
      sendJson(res, 202, { job: await approveBunnyJob({ ...auth, model, id: body.id, tasks: body.tasks }) });
    }
    return true;
  }

  if (pathname === '/__mc/api/v1/conversations') {
    const auth = await requireAccount(req, res);
    if (!auth) return true;
    if (req.method === 'GET') {
      sendJson(res, 200, { conversations: await listConversations(auth.account.id) });
    } else if (req.method === 'PATCH') {
      const body = await readBody(req).catch(() => null);
      const title = typeof body?.title === 'string' ? body.title.trim() : '';
      if (!title || title.length > 60 || typeof body.id !== 'string') {
        throw new WorkspaceError('invalid_conversation');
      }
      const conversation = await renameConversation(auth.account.id, body.id, title);
      if (!conversation) throw new WorkspaceError('conversation_not_found', 404);
      sendJson(res, 200, { conversation });
    } else {
      throw new WorkspaceError('method_not_allowed', 405);
    }
    return true;
  }

  if (pathname === '/__mc/api/v1/skills') {
    const auth = await requireAccount(req, res);
    if (!auth) return true;
    sendJson(res, 200, { skills: await listSkills() });
    return true;
  }

  if (pathname === '/__mc/api/v1/files' || pathname === '/__mc/api/v1/files/download' ||
    pathname === '/__mc/api/v1/folders') {
    const auth = await requireAccount(req, res);
    if (!auth) return true;
    const { id } = auth.account;
    if (pathname.endsWith('/download') && req.method === 'GET') {
      await openWorkspaceFile(id, searchParams.get('path'), async (file, stat) => {
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': stat.size,
          'Content-Disposition': 'attachment',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        });
        await pipeline(file.createReadStream({ autoClose: false }), res);
      });
    } else if (pathname.endsWith('/files') && req.method === 'GET') {
      sendJson(res, 200, await listWorkspace(id, workspacePath(searchParams.get('directory') ?? '')));
    } else if (!pathname.endsWith('/download') && req.method === 'POST') {
      const body = await readBody(req, Math.ceil(MAX_FILE_BYTES / 3) * 4 + 8192).catch(() => null);
      if (!body || typeof body !== 'object') throw new WorkspaceError('invalid_request');
      const directory = workspacePath(body.directory);
      if (pathname.endsWith('/folders')) {
        sendJson(res, 201, await createFolder(id, directory, body.name));
      } else {
        const stored = await uploadFile(id, directory, body);
        // Legacy clients can still pass the original absolute path back to chat.
        sendJson(res, 200, { ...stored, relativePath: stored.path, path: path.join(workspaceDir(id), stored.path) });
      }
    } else {
      throw new WorkspaceError('method_not_allowed', 405);
    }
    return true;
  }

  if (pathname === '/__mc/api/v1/runs') {
    const auth = await requireAccount(req, res);
    if (!auth) return true;
    const id = searchParams.get('id');
    if (req.method === 'GET' && !id) {
      sendJson(res, 200, { runs: listRuns(auth.account.id) });
    } else if (req.method === 'GET') {
      streamRun(getRun(auth.account.id, id), res);
    } else if (req.method === 'DELETE' && id) {
      const run = getRun(auth.account.id, id);
      run.controller.abort();
      sendJson(res, 202, { stopping: run.status === 'running' });
    } else {
      throw new WorkspaceError('method_not_allowed', 405);
    }
    return true;
  }

  if (pathname === '/__mc/api/v1/chat') {
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'method_not_allowed' });
      return true;
    }
    await handleChat(req, res);
    return true;
  }

  return false;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const { pathname } = url;
  try {
    if (pathname.startsWith('/__mc/')) {
      const handled = await handleApi(req, res, url);
      if (!handled) sendJson(res, 404, { error: 'not_found' });
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { error: 'method_not_allowed' });
      return;
    }
    await serveStatic(req, res, pathname);
  } catch (error) {
    if (error instanceof WorkspaceError && !res.headersSent) {
      sendJson(res, error.status, { error: error.message });
      return;
    }
    logger.error('Unhandled request failure', {
      path: pathname,
      reason: String(error?.message ?? error),
    });
    if (!res.headersSent) sendJson(res, 500, { error: 'internal_error' });
    else if (!res.writableEnded) res.end();
  }
});

server.listen(config.port, config.host, () => {
  logger.info('MiniMax Code gateway listening', {
    port: config.port,
    dataRoot: config.dataRoot,
    scheduler: config.schedulerBaseUrl,
  });
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    logger.info('Shutting down', { signal });
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 10_000).unref();
  });
}
