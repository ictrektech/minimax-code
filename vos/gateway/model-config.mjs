/**
 * Provider configuration for the headless CLI.
 *
 * MiniMax Code reaches a model through a custom provider. The configuration
 * below points that provider at V-Scheduler and authenticates it with the
 * account's own VOS token, which is what makes the app work without a MiniMax
 * sign-in: the runtime sees a BYOK route, never a managed-login route.
 *
 * The file holds a bearer credential, so it is written with mode 0600 into
 * the account's private directory and removed as soon as the turn ends.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

import { inferenceBaseUrl } from './scheduler.mjs';
import { tempDir } from './storage.mjs';

export const PROVIDER_KEY = 'vos';

/** The model key the CLI expects: custom_provider:<key>/<modelId>. */
export function modelKey(modelId) {
  return 'custom_provider:' + PROVIDER_KEY + '/' + modelId;
}

export function buildProviderConfig({ token, models, defaultModelId }) {
  const entries = {};
  for (const model of models) {
    entries[model.id] = {
      id: model.id,
      name: model.name,
      enabled: true,
    };
  }
  const config = {
    custom_provider: {
      [PROVIDER_KEY]: {
        kind: 'custom',
        name: 'VOS Scheduler',
        enabled: true,
        api: 'openai-completions',
        models: entries,
        options: {
          baseURL: inferenceBaseUrl(),
          apiKey: token,
          authMode: 'api-key',
        },
      },
    },
  };
  if (defaultModelId) config.defaultModel = modelKey(defaultModelId);
  return config;
}

/**
 * Write the configuration for one turn. The CLI reads it at startup, so the
 * file only has to survive the process launch.
 */
export async function writeProviderConfig(userId, value) {
  const dir = tempDir(userId);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const target = path.join(dir, 'provider-' + randomUUID() + '.json');
  await fs.writeFile(target, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
  return target;
}

export async function removeProviderConfig(target) {
  if (!target) return;
  await fs.rm(target, { force: true }).catch(() => undefined);
}
