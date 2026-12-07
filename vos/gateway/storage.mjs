/**
 * Per-user storage.
 *
 * Everything a user produces lives under one directory in the app's private
 * storage:
 *
 *   data/users/<slug>/.minimax/    sessions, configuration, runtime state
 *   data/users/<slug>/workspace/   the working directory the agent writes to
 *
 * The slug combines a readable prefix with a hash of the account id, so the
 * path is safe to build from an untrusted id and two accounts can never share
 * a directory.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

import { config } from './config.mjs';

export function userSlug(userId) {
  const raw = String(userId ?? '');
  const readable = raw.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^_+|_+$/g, '').slice(0, 48);
  const hash = createHash('sha256').update(raw).digest('hex').slice(0, 16);
  return readable ? readable + '-' + hash : 'user-' + hash;
}

export function userRoot(userId) {
  return path.join(config.dataRoot, 'users', userSlug(userId));
}

/** MiniMax Code's own data directory (sessions, config, runtime state). */
export function dataDir(userId) {
  return path.join(userRoot(userId), '.minimax');
}

/** The working directory the agent runs in. */
export function workspaceDir(userId) {
  return path.join(userRoot(userId), 'workspace');
}

/** Scratch space for the per-turn provider configuration. */
export function tempDir(userId) {
  return path.join(userRoot(userId), 'tmp');
}

export async function ensureUserDirs(userId) {
  for (const dir of [dataDir(userId), workspaceDir(userId), tempDir(userId)]) {
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  }
  return userRoot(userId);
}

async function directorySize(target) {
  let total = 0;
  let entries;
  try {
    entries = await fs.readdir(target, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const full = path.join(target, entry.name);
    if (entry.isDirectory()) {
      total += await directorySize(full);
    } else if (entry.isFile()) {
      const stat = await fs.stat(full).catch(() => undefined);
      if (stat) total += stat.size;
    }
  }
  return total;
}

export async function usage(userId) {
  const root = userRoot(userId);
  const [runtime, workspace] = await Promise.all([
    directorySize(dataDir(userId)),
    directorySize(workspaceDir(userId)),
  ]);
  return { runtimeBytes: runtime, workspaceBytes: workspace, totalBytes: runtime + workspace };
}

/**
 * Remove everything this account produced. Other accounts and the application
 * itself are untouched: only the account's own directory is removed.
 */
export async function clearUserData(userId) {
  const root = userRoot(userId);
  await fs.rm(root, { recursive: true, force: true });
  await ensureUserDirs(userId);
  return { cleared: true };
}
