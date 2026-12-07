/**
 * Credential store for the generic IM platforms.
 *
 * One file holds every binding of every generic platform. The record
 * shape is deliberately close to the platform-specific stores so the
 * primary-family reconciler can drive them the same way.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

import type { GenericImPlatform } from './generic-im-platforms.js';

export interface GenericImBindingRecord {
  readonly clientId: string;
  readonly agentName: string;
  readonly platform: GenericImPlatform;
  /** Platform credentials. Never echoed back by status or list calls. */
  readonly credentials: Readonly<Record<string, string>>;
  /** Stable platform identity of the bot, when the platform exposes one. */
  readonly identity?: string;
  readonly displayName?: string;
  readonly connected: boolean;
  readonly enabled: boolean;
  readonly createdAt: number;
  readonly updatedAt: number;
}

interface GenericImBindingFile {
  schemaVersion: number;
  bindings: Record<string, GenericImBindingRecord>;
}

const FILENAME = 'im-generic-bindings.json';
const SCHEMA_VERSION = 1;

export function genericImBindingKey(platform: string, agentName: string): string {
  return platform + ':' + agentName;
}

export class GenericImChannelStore {
  private loaded = false;
  private readonly bindings = new Map<string, GenericImBindingRecord>();

  constructor(
    private readonly dataDir: () => string,
    private readonly nowMs: () => number,
  ) {}

  private filePath(): string {
    return path.join(this.dataDir(), FILENAME);
  }

  private async load(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const raw = await fs.readFile(this.filePath(), 'utf8');
      const parsed = JSON.parse(raw) as GenericImBindingFile;
      for (const [key, record] of Object.entries(parsed.bindings ?? {})) {
        this.bindings.set(key, record);
      }
    } catch {
      // A missing or unreadable file means no bindings yet.
    }
  }

  private async persist(): Promise<void> {
    const payload: GenericImBindingFile = {
      schemaVersion: SCHEMA_VERSION,
      bindings: Object.fromEntries(this.bindings),
    };
    await fs.mkdir(this.dataDir(), { recursive: true });
    await fs.writeFile(this.filePath(), JSON.stringify(payload, null, 2) + '\n', {
      mode: 0o600,
    });
  }

  async get(platform: string, agentName: string): Promise<GenericImBindingRecord | undefined> {
    await this.load();
    return this.bindings.get(genericImBindingKey(platform, agentName));
  }

  async list(platform?: string): Promise<GenericImBindingRecord[]> {
    await this.load();
    const all = [...this.bindings.values()];
    return platform ? all.filter((record) => record.platform === platform) : all;
  }

  async bind(input: {
    agentName: string;
    platform: GenericImPlatform;
    clientId: string;
    credentials: Readonly<Record<string, string>>;
    connected: boolean;
    identity?: string;
    displayName?: string;
  }): Promise<GenericImBindingRecord> {
    await this.load();
    const key = genericImBindingKey(input.platform, input.agentName);
    const existing = this.bindings.get(key);
    const now = this.nowMs();
    const record: GenericImBindingRecord = {
      clientId: input.clientId,
      agentName: input.agentName,
      platform: input.platform,
      credentials: { ...input.credentials },
      ...(input.identity ? { identity: input.identity } : {}),
      ...(input.displayName ? { displayName: input.displayName } : {}),
      connected: input.connected,
      enabled: true,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    this.bindings.set(key, record);
    await this.persist();
    return record;
  }

  async setEnabled(
    platform: string,
    agentName: string,
    enabled: boolean,
  ): Promise<GenericImBindingRecord | undefined> {
    await this.load();
    const key = genericImBindingKey(platform, agentName);
    const existing = this.bindings.get(key);
    if (!existing) return undefined;
    const next: GenericImBindingRecord = { ...existing, enabled, updatedAt: this.nowMs() };
    this.bindings.set(key, next);
    await this.persist();
    return next;
  }

  /** Copy one record's whole credential group onto another agent. */
  async cloneBindingForAgent(input: {
    fromAgentName: string;
    toAgentName: string;
    platform: GenericImPlatform;
    enabled: boolean;
  }): Promise<GenericImBindingRecord | undefined> {
    await this.load();
    const source = this.bindings.get(genericImBindingKey(input.platform, input.fromAgentName));
    if (!source) return undefined;
    const now = this.nowMs();
    const clone: GenericImBindingRecord = {
      ...source,
      agentName: input.toAgentName,
      clientId: input.platform + ':' + input.toAgentName,
      enabled: input.enabled,
      createdAt: now,
      updatedAt: now,
    };
    this.bindings.set(genericImBindingKey(input.platform, input.toAgentName), clone);
    await this.persist();
    return clone;
  }

  async unbind(platform: string, agentName: string): Promise<boolean> {
    await this.load();
    const removed = this.bindings.delete(genericImBindingKey(platform, agentName));
    if (removed) await this.persist();
    return removed;
  }
}
