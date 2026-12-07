import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { workspaceDir } from './storage.mjs';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_ENTRIES = 1000;

export class WorkspaceError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.status = status;
  }
}

export function workspacePath(value = '') {
  if (typeof value !== 'string' || value.length > 1024) {
    throw new WorkspaceError('invalid_path');
  }
  if (!value) return '';
  const parts = value.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..' ||
    Buffer.byteLength(part) > 255 || /[\\\u0000-\u001f\u007f]/.test(part))) {
    throw new WorkspaceError('invalid_path');
  }
  return parts.join('/');
}

export async function inWorkspace(accountId, relativePath, use) {
  // Hold each directory open while traversing it. The runtime image is Linux,
  // so procfs lets us resolve every child relative to the verified parent fd.
  const handles = [];
  try {
    const parts = workspacePath(relativePath).split('/').filter(Boolean);
    let directory = workspaceDir(accountId);
    for (const part of ['', ...parts]) {
      const target = part ? path.join(directory, part) : directory;
      const handle = await fs.open(target, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
      handles.push(handle);
      directory = '/proc/self/fd/' + handle.fd;
    }
    return await use(directory);
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'ELOOP'].includes(error.code)) {
      throw new WorkspaceError('path_not_found', 404);
    }
    if (error.code === 'EEXIST') throw new WorkspaceError('file_exists', 409);
    throw error;
  } finally {
    await Promise.all(handles.reverse().map((handle) => handle.close()));
  }
}

function fileName(value) {
  const name = workspacePath(value);
  if (!name || name.includes('/')) throw new WorkspaceError('invalid_name');
  return name;
}

export async function listWorkspace(accountId, directory) {
  return inWorkspace(accountId, directory, async (target) => {
    const entries = await fs.readdir(target, { withFileTypes: true });
    const visible = entries
      .filter((entry) => entry.isDirectory() || entry.isFile())
      .sort((left, right) => Number(right.isDirectory()) - Number(left.isDirectory()) ||
        left.name.localeCompare(right.name));
    return {
      directory,
      entries: visible.slice(0, MAX_ENTRIES).map((entry) => ({
        name: entry.name,
        path: directory ? directory + '/' + entry.name : entry.name,
        kind: entry.isDirectory() ? 'directory' : 'file',
      })),
      truncated: visible.length > MAX_ENTRIES,
    };
  });
}

export async function createFolder(accountId, directory, value) {
  const name = fileName(value);
  await inWorkspace(accountId, directory, (target) => fs.mkdir(path.join(target, name), { mode: 0o700 }));
  return { path: directory ? directory + '/' + name : name };
}

export async function uploadFile(accountId, directory, body) {
  const name = fileName(body.name);
  const content = body.contentBase64;
  if (typeof content !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(content)) {
    throw new WorkspaceError('invalid_attachment');
  }
  const buffer = Buffer.from(content, 'base64');
  if (buffer.toString('base64') !== content || buffer.length > MAX_FILE_BYTES) {
    throw new WorkspaceError('invalid_attachment');
  }
  await inWorkspace(accountId, directory, (target) => fs.writeFile(path.join(target, name), buffer, {
    mode: 0o600,
    flag: 'wx',
  }));
  return { name, path: directory ? directory + '/' + name : name, size: buffer.length };
}

export async function openWorkspaceFile(accountId, value, use) {
  const relative = workspacePath(value);
  const name = fileName(relative.split('/').at(-1));
  const directory = relative.slice(0, Math.max(0, relative.length - name.length - 1));
  return inWorkspace(accountId, directory, async (target) => {
    const handle = await fs.open(path.join(target, name),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.nlink !== 1) throw new WorkspaceError('path_not_found', 404);
      return await use(handle, stat, name);
    } finally {
      await handle.close();
    }
  });
}
