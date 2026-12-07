/**
 * Conversation index for the web interface.
 *
 * The CLI owns the agent sessions; this module keeps the small index the page
 * needs to show a task list like the desktop client does: one entry per
 * conversation with its title, when it was last used and the transcript the
 * page already displayed.
 *
 * The index lives in the account's own private directory, so clearing the
 * account data also clears the task list.
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { userRoot } from './storage.mjs';

const MAX_CONVERSATIONS = 40;
const MAX_MESSAGES = 400;
const MAX_TEXT = 20_000;
const MAX_TITLE = 60;
const writes = new Map();

function indexPath(userId) {
  return path.join(userRoot(userId), 'conversations.json');
}

function normalizeMessage(value) {
  if (!value || typeof value !== 'object') return undefined;
  return {
    role: value.role === 'assistant' ? 'assistant' : 'user',
    text: String(value.text ?? '').slice(0, MAX_TEXT),
    reasoning: Number(value.reasoning ?? 0) || 0,
    tools: Number(value.tools ?? 0) || 0,
    shell: Number(value.shell ?? 0) || 0,
  };
}

function normalizeConversation(value) {
  if (!value || typeof value !== 'object') return undefined;
  const id = String(value.id ?? '');
  if (!id) return undefined;
  return {
    id,
    workspace: typeof value.workspace === 'string' ? value.workspace : '',
    title: String(value.title ?? '').slice(0, MAX_TITLE),
    createdAt: Number(value.createdAt ?? 0) || 0,
    updatedAt: Number(value.updatedAt ?? 0) || 0,
    messages: Array.isArray(value.messages)
      ? value.messages.map(normalizeMessage).filter(Boolean).slice(-MAX_MESSAGES)
      : [],
  };
}

async function readAll(userId) {
  try {
    const raw = await fs.readFile(indexPath(userId), 'utf8');
    const parsed = JSON.parse(raw);
    const items = Array.isArray(parsed?.conversations) ? parsed.conversations : [];
    return items.map(normalizeConversation).filter(Boolean);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function writeAll(userId, conversations) {
  await fs.mkdir(userRoot(userId), { recursive: true, mode: 0o700 });
  const target = indexPath(userId);
  const temporary = target + '.' + randomUUID();
  try {
    await fs.writeFile(temporary, JSON.stringify({ conversations }, null, 2) + '\n', {
      mode: 0o600,
      flag: 'wx',
    });
    await fs.rename(temporary, target);
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

function editIndex(userId, edit) {
  const pending = writes.get(userId) ?? Promise.resolve();
  const next = pending.catch(() => {}).then(async () => {
    const items = await readAll(userId);
    const result = edit(items);
    if (result) await writeAll(userId, items);
    return result;
  });
  writes.set(userId, next);
  const cleanup = () => {
    if (writes.get(userId) === next) writes.delete(userId);
  };
  next.then(cleanup, cleanup);
  return next;
}

export function renameConversation(userId, id, title) {
  return editIndex(userId, (items) => {
    const item = items.find((item) => item.id === id);
    if (!item) return undefined;
    item.title = title.slice(0, MAX_TITLE);
    return item;
  });
}

/** Every conversation of this account, newest first. */
export async function listConversations(userId) {
  const items = await readAll(userId);
  return items.sort((left, right) => right.updatedAt - left.updatedAt);
}

/**
 * Append one finished turn to the index.
 *
 * The title is the first prompt of the conversation, which is what the desktop
 * client shows in its task list as well.
 */
export async function recordTurn(userId, turn) {
  const sessionId = String(turn?.sessionId ?? '');
  if (!sessionId) return undefined;

  const prompt = String(turn?.prompt ?? '');
  return editIndex(userId, (items) => {
    let conversation = items.find((item) => item.id === sessionId);
    const now = Date.now();

    if (!conversation) {
      conversation = {
        id: sessionId,
      workspace: turn.workspace ?? '',
        title: prompt.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE) || 'New task',
        createdAt: now,
        updatedAt: now,
        messages: [],
      };
      items.push(conversation);
    }

    conversation.messages.push(
      { role: 'user', text: prompt, reasoning: 0, tools: 0, shell: 0 },
      {
        role: 'assistant',
        text: String(turn?.text ?? ''),
        reasoning: Number(turn?.reasoning ?? 0) || 0,
        tools: Number(turn?.tools ?? 0) || 0,
        shell: Number(turn?.shell ?? 0) || 0,
      },
    );
    conversation.messages = conversation.messages.slice(-MAX_MESSAGES);
    conversation.updatedAt = now;

    items.sort((left, right) => right.updatedAt - left.updatedAt).splice(MAX_CONVERSATIONS);
    return conversation;
  });
}
