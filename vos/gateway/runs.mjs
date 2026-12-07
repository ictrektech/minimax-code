import { randomUUID } from 'node:crypto';

import { WorkspaceError } from './workspace.mjs';

const runs = new Map();
const RETENTION_MS = 10 * 60 * 1000;
const REPLAY_BYTES = 2 * 1024 * 1024;
const MAX_ACTIVE = 4;

export function listRuns(accountId) {
  return [...runs.values()]
    .filter((run) => run.accountId === accountId && run.status === 'running')
    .map(({ id, prompt, sessionId, workspace }) => ({ id, prompt, sessionId, workspace }));
}

export function getRun(accountId, id) {
  const run = runs.get(id);
  if (!run || run.accountId !== accountId) throw new WorkspaceError('run_not_found', 404);
  return run;
}

export function startRun(accountId, details, execute) {
  const active = listRuns(accountId);
  if (active.length >= MAX_ACTIVE || (details.sessionId &&
    active.some((run) => run.sessionId === details.sessionId))) {
    throw new WorkspaceError('run_busy', 409);
  }
  const run = {
    ...details,
    id: randomUUID(),
    accountId,
    status: 'running',
    controller: new AbortController(),
    listeners: new Set(),
    events: [],
    replayBytes: 0,
    replayTruncated: false,
  };
  runs.set(run.id, run);
  const emit = (event) => {
    const frame = 'data: ' + JSON.stringify(event) + '\n\n';
    const size = Buffer.byteLength(frame);
    if (run.replayBytes + size <= REPLAY_BYTES || event.type.startsWith('gateway.')) {
      run.events.push(frame);
      run.replayBytes += size;
    } else {
      run.replayTruncated = true;
    }
    for (const listener of run.listeners) {
      if (listener.writableLength > REPLAY_BYTES) listener.end();
      else listener.write(frame);
    }
  };
  void Promise.resolve().then(() => execute(emit, run.controller.signal)).catch(() => {
    emit({ type: 'gateway.error', code: 'runtime_failed', message: 'The task could not complete.' });
  }).finally(() => {
    run.status = run.controller.signal.aborted ? 'stopped' : 'finished';
    for (const listener of run.listeners) listener.end();
    run.listeners.clear();
    setTimeout(() => runs.delete(run.id), RETENTION_MS).unref();
  });
  return run;
}

export function streamRun(run, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
    'X-MiniMax-Run-ID': run.id,
  });
  res.flushHeaders();
  if (run.replayTruncated) res.write('data: {"type":"gateway.replay_truncated"}\n\n');
  for (const frame of run.events) res.write(frame);
  if (run.status !== 'running') {
    res.end();
    return;
  }
  run.listeners.add(res);
  res.on('close', () => run.listeners.delete(res));
}
