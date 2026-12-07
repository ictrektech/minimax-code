/**
 * The skills the runtime ships with.
 *
 * The desktop client lists its skills and plugins in a side panel; the VOS
 * page shows the same list so a user can see which skills the agent can use
 * on this device. The list is read from the runtime assets, so it always
 * matches the image that is running.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

import { config } from './config.mjs';

/** The directory the built runtime keeps its skills in. */
export function skillsRoot() {
  return path.join(path.dirname(config.cliPath), 'assets', 'skills');
}

function unquote(value) {
  return value.trim().replace(/^["']|["']$/g, '');
}

/**
 * Read one field of the YAML front matter.
 *
 * A description often uses a folded block scalar, so a block value is read
 * as well and joined into one line.
 */
function readField(front, key) {
  const lines = front.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const match = new RegExp('^' + key + ':\\s*(.*)$').exec(lines[index]);
    if (!match) continue;
    const head = match[1].trim();
    const isBlock = ['>', '>-', '|', '|-', '>+', '|+'].includes(head);
    if (head && !isBlock) {
      return unquote(head);
    }
    const parts = [];
    for (let next = index + 1; next < lines.length; next += 1) {
      const line = lines[next];
      if (!line.trim()) continue;
      if (!/^[ \t]/.test(line)) break;
      parts.push(line.trim());
    }
    return parts.join(' ');
  }
  return '';
}

/** Read the title and description from a SKILL.md front matter. */
async function readMeta(skillDir) {
  try {
    const raw = await fs.readFile(path.join(skillDir, 'SKILL.md'), 'utf8');
    const front = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!front) return { title: '', description: '' };
    return {
      title: readField(front[1], 'name'),
      description: readField(front[1], 'description'),
    };
  } catch {
    return { title: '', description: '' };
  }
}

export async function listSkills() {
  const root = skillsRoot();
  let entries;
  try {
    entries = await fs.readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const skills = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const meta = await readMeta(path.join(root, entry.name));
    skills.push({
      name: entry.name,
      title: meta.title || entry.name,
      description: meta.description,
    });
  }
  return skills.sort((left, right) => left.name.localeCompare(right.name));
}
