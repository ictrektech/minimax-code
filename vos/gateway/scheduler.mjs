/**
 * V-Scheduler access.
 *
 * The model catalog is read from the gateway's management API, which filters
 * visibility by the calling identity, so the list a user sees is the list of
 * models that account has added. Inference runs against the OpenAI-compatible
 * path of the same gateway.
 */
import { config } from './config.mjs';
import { logger } from './log.mjs';

export class SchedulerError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'SchedulerError';
    this.status = status;
  }
}

function normalizeModel(entry) {
  const id = entry?.qualified ?? entry?.id ?? entry?.model;
  if (!id) return undefined;
  return {
    id: String(id),
    name: String(entry?.name ?? id),
    upstreamId: entry?.upstream_id ?? null,
    capabilities: entry?.capabilities ?? null,
    endpoints: entry?.endpoints ?? null,
  };
}

export async function listModels(token) {
  const url = config.schedulerBaseUrl.replace(/\/+$/, '') + '/api/v1/models';
  let response;
  try {
    response = await fetch(url, {
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    throw new SchedulerError(
      'Cannot reach V-Scheduler: ' + String(error?.message ?? error),
      502,
    );
  }
  if (!response.ok) {
    throw new SchedulerError('V-Scheduler returned ' + response.status, 502);
  }
  const body = await response.json().catch(() => undefined);
  const entries = Array.isArray(body?.models)
    ? body.models
    : Array.isArray(body?.data)
      ? body.data
      : [];
  const models = [];
  const seen = new Set();
  for (const entry of entries) {
    const model = normalizeModel(entry);
    if (!model || seen.has(model.id)) continue;
    seen.add(model.id);
    models.push(model);
  }
  if (models.length === 0) {
    logger.warn('V-Scheduler returned an empty catalog', { count: entries.length });
  }
  return models;
}

/** The OpenAI-compatible base URL the CLI talks to. */
export function inferenceBaseUrl() {
  return config.schedulerBaseUrl.replace(/\/+$/, '') + '/v1';
}
