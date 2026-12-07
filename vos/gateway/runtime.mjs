/**
 * Headless runtime driver.
 *
 * The gateway does not embed the agent runtime. It runs the built MiniMax
 * Code CLI as a child process and forwards the CLI's own event stream to the
 * page. That keeps the integration on the CLI's public contract
 * (mcode exec --output-format stream-json), so an upstream change to the
 * internals does not reach into the VOS app.
 */
import path from 'node:path';
import { spawn } from 'node:child_process';

import { config } from './config.mjs';
import { logger } from './log.mjs';
import {
  buildProviderConfig,
  modelKey,
  removeProviderConfig,
  writeProviderConfig,
} from './model-config.mjs';
import { dataDir, ensureUserDirs, workspaceDir } from './storage.mjs';

/** Split a byte stream into complete JSON lines. */
function lineSplitter(onLine) {
  let buffer = '';
  return {
    push(chunk) {
      buffer += chunk;
      let index;
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (line) onLine(line);
      }
    },
    flush() {
      const rest = buffer.trim();
      buffer = '';
      if (rest) onLine(rest);
    },
  };
}

export class RuntimeError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'RuntimeError';
    this.code = code;
  }
}

export async function runTurn(options) {
  const {
    account,
    token,
    prompt,
    modelId,
    models,
    permissionMode,
    sessionId,
    files,
    workspace = '',
    onEvent,
    signal,
  } = options;

  if (!prompt || !String(prompt).trim()) {
    throw new RuntimeError('A prompt is required.', 'empty_prompt');
  }
  if (!modelId) throw new RuntimeError('A model must be selected.', 'no_model');

  await ensureUserDirs(account.id);

  const providerConfig = buildProviderConfig({
    token,
    models,
    defaultModelId: modelId,
  });
  const configPath = await writeProviderConfig(account.id, providerConfig);

  const cwd = path.join(workspaceDir(account.id), workspace);
  const args = [
    config.cliPath,
    'exec',
    '--output-format=stream-json',
    '--input=-',
    '--input-format=json',
    '--cwd=' + cwd,
    '--model=' + modelKey(modelId),
    '--permission=' + permissionMode,
    '--timeout=' + config.turnTimeoutMs + 'ms',
    '--config=' + configPath,
  ];
  if (sessionId) args.push('--session=' + sessionId);
  for (const file of files ?? []) args.push('--file=' + file);

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd,
      env: { ...process.env, MINIMAX_DATA_DIR: dataDir(account.id) },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let session = sessionId ?? null;
    let stderr = '';
    let failure = null;

    const stdout = lineSplitter((line) => {
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        logger.warn('CLI emitted a line that is not JSON', { length: line.length });
        return;
      }
      if (event?.type === 'session.started' || event?.type === 'session.resumed') {
        if (event.sessionId) session = event.sessionId;
      }
      onEvent(event);
    });

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => stdout.push(chunk));

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
      if (stderr.length > 64_000) stderr = stderr.slice(-64_000);
    });

    child.on('error', (error) => {
      failure = new RuntimeError(
        'Cannot start the MiniMax Code runtime: ' + String(error?.message ?? error),
        'runtime_start_failed',
      );
    });

    const stop = () => {
      if (!child.killed) child.kill('SIGTERM');
    };
    if (signal) {
      if (signal.aborted) stop();
      else signal.addEventListener('abort', stop, { once: true });
    }

    child.on('close', async (code) => {
      signal?.removeEventListener('abort', stop);
      stdout.flush();
      await removeProviderConfig(configPath);
      if (failure) {
        reject(failure);
        return;
      }
      resolve({ exitCode: code, sessionId: session, stderr });
    });

    try {
      child.stdin.end(JSON.stringify({ prompt: String(prompt) }));
    } catch (error) {
      child.kill('SIGTERM');
      reject(new RuntimeError(String(error?.message ?? error), 'runtime_input_failed'));
    }
  });
}
