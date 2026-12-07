/**
 * One adapter for every generic IM platform.
 *
 * The adapter owns the platform-agnostic edges — credential binding,
 * inbound normalization, outbound delivery — while the platform
 * differences live in a {@link GenericImSpec}.
 */
import type {
  ChannelBindInput,
  ChannelBindResult,
  ChannelOutboundMessageInput,
  ChannelOutboundResult,
  ChannelStatusInput,
  ChannelStatusResult,
  ChannelUnbindInput,
  ChannelUnbindResult,
  LocalChannelPlatformAdapter,
  PlatformInboundInput,
} from '../../adapter.js';
import { prepareChannelOutboundMessage } from '../../outbound-message.js';
import type { ChannelInboundEnvelope } from '../../envelope.js';
import type { LocalChannelContext } from '../../infra.js';

import type { GenericImPlatform, GenericImSpec } from './generic-im-platforms.js';
import { genericImClientId } from './generic-im-platforms.js';
import type { GenericImChannelStore } from './generic-im-store.js';

export interface GenericImPlatformAdapterOptions {
  readonly spec: GenericImSpec;
  readonly store: GenericImChannelStore;
  /** Default agent name when the caller does not name one. */
  readonly defaultAgentName?: string;
  /** Override the client name the registry keys on. */
  readonly clientName?: string;
  /** Injected for tests; defaults to the global fetch. */
  readonly fetchImpl?: typeof fetch;
}

function agentFromClientName(clientName: string, platform: string, fallback: string): string {
  const trimmed = clientName.trim();
  const prefix = platform + ':';
  if (!trimmed) return fallback;
  return trimmed.startsWith(prefix) ? trimmed.slice(prefix.length).trim() || fallback : trimmed;
}

export class GenericImPlatformAdapter implements LocalChannelPlatformAdapter {
  readonly platform: GenericImPlatform;
  readonly clientName: string;

  private readonly spec: GenericImSpec;
  private readonly store: GenericImChannelStore;
  private readonly defaultAgentName: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: GenericImPlatformAdapterOptions) {
    this.spec = options.spec;
    this.platform = options.spec.platform;
    this.store = options.store;
    this.defaultAgentName = options.defaultAgentName ?? 'mavis';
    this.clientName =
      options.clientName ?? genericImClientId(options.spec.platform, this.defaultAgentName);
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async bind(input: ChannelBindInput): Promise<ChannelBindResult> {
    const agentName = (input.agentName?.trim() || this.defaultAgentName).trim();
    const clientName = genericImClientId(this.spec.platform, agentName);
    const credentials: Record<string, string> = {};
    for (const field of this.spec.credentialFields) {
      const value = input.credentials?.[field.key];
      if (typeof value === 'string' && value.trim()) credentials[field.key] = value.trim();
    }
    const missing = this.spec.credentialFields
      .filter((field) => field.required && !credentials[field.key])
      .map((field) => field.key);
    if (missing.length > 0) {
      return {
        ok: false,
        clientName,
        error: 'missing credentials: ' + missing.join(', '),
        code: 'VALIDATION_ERROR',
      };
    }
    const verified = await this.spec.verify({ credentials, fetchImpl: this.fetchImpl });
    if (!verified.ok) {
      return {
        ok: false,
        clientName,
        error: verified.error ?? 'credential verification failed',
        code: verified.code ?? 'AUTH_FAILED',
      };
    }
    await this.store.bind({
      agentName,
      platform: this.spec.platform,
      clientId: clientName,
      credentials,
      connected: true,
      ...(verified.identity ? { identity: verified.identity } : {}),
      ...(verified.displayName ? { displayName: verified.displayName } : {}),
    });
    return { ok: true, clientName };
  }

  async unbind(input: ChannelUnbindInput): Promise<ChannelUnbindResult> {
    const agentName = agentFromClientName(
      input.clientName ?? '',
      this.spec.platform,
      this.defaultAgentName,
    );
    await this.store.unbind(this.spec.platform, agentName);
    return { ok: true };
  }

  async status(input?: ChannelStatusInput): Promise<ChannelStatusResult> {
    const agentName = input?.agentName?.trim() || this.defaultAgentName;
    const record = await this.store.get(this.spec.platform, agentName);
    const configured = Boolean(record);
    return {
      configured,
      connected: Boolean(record?.connected && record.enabled),
      clientName: record?.clientId ?? this.clientName,
      detail: {
        platform: this.spec.platform,
        label: this.spec.label,
        ...(record?.displayName ? { displayName: record.displayName } : {}),
        ...(record?.identity ? { identity: record.identity } : {}),
      },
    };
  }

  async normalizeInbound(input: PlatformInboundInput): Promise<ChannelInboundEnvelope> {
    const inbound = this.spec.parseInbound({ raw: input.raw, clientName: input.clientName });
    const ctx: LocalChannelContext = {
      platform: this.spec.platform,
      chatType: inbound.chatType,
      chatId: inbound.chatId,
      senderId: inbound.senderId,
      clientName: input.clientName,
      ...(inbound.threadId ? { threadId: inbound.threadId } : {}),
      ...(inbound.messageId ? { sourceMessageId: inbound.messageId } : {}),
      ...(inbound.hasMention === undefined ? {} : { hasMention: inbound.hasMention }),
    };
    return {
      ctx,
      text: inbound.text,
      attachmentRefs: [],
      ...(inbound.eventId ? { eventId: inbound.eventId } : {}),
      ...(inbound.messageId ? { messageId: inbound.messageId } : {}),
    };
  }

  async sendMessage(input: ChannelOutboundMessageInput): Promise<ChannelOutboundResult> {
    const outbound = prepareChannelOutboundMessage(input);
    const agentName = agentFromClientName(
      outbound.ctx.clientName ?? '',
      this.spec.platform,
      this.defaultAgentName,
    );
    const id = this.spec.platform + ':' + outbound.ctx.chatId + ':' + Date.now();
    const record = await this.store.get(this.spec.platform, agentName);
    if (!record || !record.enabled) {
      return { id, status: 'error', error: this.spec.label + ' binding is not configured' };
    }
    if (!outbound.ctx.chatId) {
      return { id, status: 'error', error: 'ctx.chatId is required' };
    }
    const body = (outbound.text ?? '').trim();
    if (!body) return { id, status: 'sent' };
    try {
      const result = await this.spec.sendText({
        credentials: record.credentials,
        chatId: outbound.ctx.chatId,
        text: body,
        fetchImpl: this.fetchImpl,
      });
      if (!result.ok) {
        return { id, status: 'error', error: result.error ?? 'delivery failed' };
      }
      return { id, status: 'sent' };
    } catch (error) {
      return { id, status: 'error', error: error instanceof Error ? error.message : String(error) };
    }
  }
}
