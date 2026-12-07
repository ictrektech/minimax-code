/**
 * Per-user settings.
 *
 * Each VOS account owns one file under its private directory. The settings are
 * small, human-readable and never contain a credential.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

import { LOCALES } from './locale.mjs';
import { userRoot } from './storage.mjs';

export const PERMISSION_MODES = ['smart', 'full', 'off'];

export const DEFAULT_SETTINGS = {
  locale: 'follow-vos',
  permissionMode: 'smart',
};

function settingsPath(userId) {
  return path.join(userRoot(userId), 'settings.json');
}

export async function readSettings(userId) {
  try {
    const raw = await fs.readFile(settingsPath(userId), 'utf8');
    const parsed = JSON.parse(raw);
    return normalize(parsed);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function normalize(value) {
  const source = value && typeof value === 'object' ? value : {};
  return {
    locale: LOCALES.includes(source.locale) ? source.locale : DEFAULT_SETTINGS.locale,
    permissionMode: PERMISSION_MODES.includes(source.permissionMode)
      ? source.permissionMode
      : DEFAULT_SETTINGS.permissionMode,
  };
}

export async function writeSettings(userId, patch) {
  const current = await readSettings(userId);
  const next = normalize({ ...current, ...patch });
  await fs.mkdir(userRoot(userId), { recursive: true, mode: 0o700 });
  await fs.writeFile(settingsPath(userId), JSON.stringify(next, null, 2) + '\n', {
    mode: 0o600,
  });
  return next;
}
