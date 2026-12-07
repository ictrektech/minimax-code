/**
 * Generic IM platform specifications.
 *
 * Six platforms share one adapter implementation: the differences between
 * them are the credential set, how an inbound callback is decoded, and how
 * an outbound message is delivered. Keeping those three things declarative
 * means a platform is added by writing a spec, not by writing another
 * adapter class.
 *
 * The platforms covered here are the ones the dsh-im plugin supports and the
 * MiniMax Code channel layer did not: DingTalk, WeCom, QQ, Slack, Discord and
 * WhatsApp.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export type GenericImPlatform =
  | 'dingtalk'
  | 'wecom'
  | 'qq'
  | 'slack'
  | 'discord'
  | 'whatsapp';

export interface GenericImCredentialField {
  /** Credential name as the caller supplies it. */
  readonly key: string;
  readonly required: boolean;
  /** Secret credentials are never echoed back by status or list calls. */
  readonly secret: boolean;
  readonly description: string;
}

/** A decoded inbound message, before it becomes a ChannelInboundEnvelope. */
export interface GenericImInbound {
  readonly chatType: string;
  readonly chatId: string;
  readonly senderId: string;
  readonly senderName?: string;
  readonly text: string;
  readonly eventId?: string;
  readonly messageId?: string;
  readonly threadId?: string;
  readonly hasMention?: boolean;
}

export interface GenericImVerifyResult {
  readonly ok: boolean;
  /** Stable platform identity of the bot, when the platform exposes one. */
  readonly identity?: string;
  readonly displayName?: string;
  readonly error?: string;
  readonly code?: string;
}

export interface GenericImSendResult {
  readonly ok: boolean;
  readonly messageId?: string;
  readonly error?: string;
}

export interface GenericImSpec {
  readonly platform: GenericImPlatform;
  readonly label: string;
  readonly credentialFields: readonly GenericImCredentialField[];
  /** Check the credentials during bind. Must not send a user-visible message. */
  verify(input: {
    readonly credentials: Readonly<Record<string, string>>;
    readonly fetchImpl: typeof fetch;
  }): Promise<GenericImVerifyResult>;
  /** Decode a platform callback payload into a normalized inbound message. */
  parseInbound(input: {
    readonly raw: unknown;
    readonly clientName: string;
  }): GenericImInbound;
  /** Deliver one text message. */
  sendText(input: {
    readonly credentials: Readonly<Record<string, string>>;
    readonly chatId: string;
    readonly text: string;
    readonly fetchImpl: typeof fetch;
  }): Promise<GenericImSendResult>;
  /**
   * Optional inbound authenticity check. Returning false rejects the
   * callback. Platforms whose callback is already authenticated by the
   * transport (a signed URL, a token in the path) do not implement it.
   */
  verifyInbound?(input: {
    readonly credentials: Readonly<Record<string, string>>;
    readonly rawBody: string;
    readonly headers: Readonly<Record<string, string>>;
  }): boolean;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function firstString(source: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function hmacSha256(secret: string, payload: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

function safeEqualHex(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  try {
    return timingSafeEqual(Buffer.from(left, 'utf8'), Buffer.from(right, 'utf8'));
  } catch {
    return false;
  }
}

/** Append a query parameter to a URL that may already carry one. */
function withQuery(url: string, name: string, value: string): string {
  return url + (url.includes('?') ? '&' : '?') + name + '=' + value;
}

/* ------------------------------------------------------------------ */
/* DingTalk                                                            */
/* ------------------------------------------------------------------ */

/** DingTalk signs the outgoing webhook with the secret configured on the robot. */
function dingtalkSign(timestamp: string, secret: string): string {
  return createHmac('sha256', secret).update(timestamp + '\n' + secret).digest('base64');
}

const DINGTALK: GenericImSpec = {
  platform: 'dingtalk',
  label: 'DingTalk',
  credentialFields: [
    {
      key: 'webhookUrl',
      required: true,
      secret: true,
      description: 'Robot webhook URL, including its access_token query parameter.',
    },
    {
      key: 'secret',
      required: false,
      secret: true,
      description: 'Signing secret of the robot, when additional signature is enabled.',
    },
  ],
  async verify({ credentials }) {
    const webhookUrl = (credentials.webhookUrl ?? '').trim();
    if (!webhookUrl.startsWith('https://')) {
      return { ok: false, error: 'webhookUrl must be an https URL', code: 'VALIDATION_ERROR' };
    }
    if (!webhookUrl.includes('access_token=')) {
      return {
        ok: false,
        error: 'webhookUrl must carry an access_token query parameter',
        code: 'VALIDATION_ERROR',
      };
    }
    return { ok: true, identity: webhookUrl.split('access_token=')[1] ?? webhookUrl };
  },
  parseInbound({ raw }) {
    const body = record(raw);
    const content = record(body.text);
    const conversationId = firstString(body, ['conversationId', 'conversation_id']);
    const senderId = firstString(body, ['senderId', 'sender_id', 'senderStaffId']);
    const messageId = firstString(body, ['msgId', 'msg_id']);
    return {
      chatType: conversationId ? 'group' : 'direct',
      chatId: conversationId || senderId,
      senderId: senderId || firstString(body, ['senderNick', 'sender_nick']),
      senderName: firstString(body, ['senderNick', 'sender_nick']) || undefined,
      text: text(content.content),
      eventId: messageId || undefined,
      messageId: messageId || undefined,
    };
  },
  async sendText({ credentials, text: body, fetchImpl }) {
    const webhookUrl = (credentials.webhookUrl ?? '').trim();
    const secret = (credentials.secret ?? '').trim();
    let url = webhookUrl;
    if (secret) {
      const timestamp = String(Date.now());
      url = withQuery(url, 'timestamp', timestamp);
      url = withQuery(url, 'sign', encodeURIComponent(dingtalkSign(timestamp, secret)));
    }
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ msgtype: 'text', text: { content: body } }),
    });
    const payload = record(await response.json().catch(() => ({})));
    if (!response.ok || payload.errcode !== undefined) {
      return {
        ok: false,
        error: text(payload.errmsg) || 'DingTalk returned HTTP ' + response.status,
      };
    }
    return { ok: true };
  },
};

/* ------------------------------------------------------------------ */
/* WeCom                                                               */
/* ------------------------------------------------------------------ */

const WECOM: GenericImSpec = {
  platform: 'wecom',
  label: 'WeCom',
  credentialFields: [
    {
      key: 'webhookUrl',
      required: true,
      secret: true,
      description: 'Group robot webhook URL, including its key query parameter.',
    },
  ],
  async verify({ credentials }) {
    const webhookUrl = (credentials.webhookUrl ?? '').trim();
    if (!webhookUrl.startsWith('https://')) {
      return { ok: false, error: 'webhookUrl must be an https URL', code: 'VALIDATION_ERROR' };
    }
    if (!webhookUrl.includes('key=')) {
      return {
        ok: false,
        error: 'webhookUrl must carry a key query parameter',
        code: 'VALIDATION_ERROR',
      };
    }
    return { ok: true, identity: webhookUrl.split('key=')[1] ?? webhookUrl };
  },
  parseInbound({ raw }) {
    const body = record(raw);
    const content = record(body.text);
    const chatId = firstString(body, ['ChatId', 'chatId']);
    const senderId = firstString(body, ['FromUserName', 'fromUserName']);
    const messageId = firstString(body, ['MsgId', 'msgId']);
    return {
      chatType: 'group',
      chatId: chatId || senderId,
      senderId,
      senderName: senderId || undefined,
      text: text(content.content),
      eventId: messageId || undefined,
      messageId: messageId || undefined,
    };
  },
  async sendText({ credentials, text: body, fetchImpl }) {
    const response = await fetchImpl((credentials.webhookUrl ?? '').trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ msgtype: 'text', text: { content: body } }),
    });
    const payload = record(await response.json().catch(() => ({})));
    if (!response.ok || payload.errcode !== 0) {
      return {
        ok: false,
        error: text(payload.errmsg) || 'WeCom returned HTTP ' + response.status,
      };
    }
    return { ok: true };
  },
};

/* ------------------------------------------------------------------ */
/* QQ                                                                  */
/* ------------------------------------------------------------------ */

const QQ: GenericImSpec = {
  platform: 'qq',
  label: 'QQ',
  credentialFields: [
    { key: 'appId', required: true, secret: false, description: 'QQ bot app id.' },
    {
      key: 'clientSecret',
      required: true,
      secret: true,
      description: 'QQ bot client secret.',
    },
  ],
  async verify({ credentials, fetchImpl }) {
    const appId = (credentials.appId ?? '').trim();
    const clientSecret = (credentials.clientSecret ?? '').trim();
    if (!appId || !clientSecret) {
      return { ok: false, error: 'appId and clientSecret are required', code: 'VALIDATION_ERROR' };
    }
    const response = await fetchImpl('https://bots.qq.com/app/getAppAccessToken', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appId, clientSecret }),
    });
    const payload = record(await response.json().catch(() => ({})));
    if (!response.ok || !text(payload.access_token)) {
      return {
        ok: false,
        error: text(payload.message) || 'QQ token endpoint returned HTTP ' + response.status,
        code: 'AUTH_FAILED',
      };
    }
    return { ok: true, identity: appId };
  },
  parseInbound({ raw }) {
    const body = record(raw);
    const data = record(body.d);
    const author = record(data.author);
    const senderId = firstString(author, ['member_openid', 'id', 'user_openid']);
    const groupId = firstString(data, ['group_openid', 'channel_id']);
    const content = firstString(data, ['content']);
    const messageId = firstString(data, ['id']);
    return {
      chatType: groupId ? 'group' : 'direct',
      chatId: groupId || senderId,
      senderId,
      senderName: firstString(author, ['username', 'nickname']) || undefined,
      text: content.replace(/^@[^\s]+\s*/, '').trim(),
      eventId: messageId || undefined,
      messageId: messageId || undefined,
    };
  },
  async sendText({ credentials, chatId, text: body, fetchImpl }) {
    const appId = (credentials.appId ?? '').trim();
    const clientSecret = (credentials.clientSecret ?? '').trim();
    const tokenResponse = await fetchImpl('https://bots.qq.com/app/getAppAccessToken', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appId, clientSecret }),
    });
    const tokenPayload = record(await tokenResponse.json().catch(() => ({})));
    const accessToken = text(tokenPayload.access_token);
    if (!accessToken) {
      return { ok: false, error: 'QQ access token request failed' };
    }
    const response = await fetchImpl(
      'https://api.sgroup.qq.com/v2/groups/' + encodeURIComponent(chatId) + '/messages',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'QQBot ' + appId + '.' + accessToken,
        },
        body: JSON.stringify({ content: body, msg_type: 0 }),
      },
    );
    if (!response.ok) {
      const payload = record(await response.json().catch(() => ({})));
      return {
        ok: false,
        error: text(payload.message) || 'QQ returned HTTP ' + response.status,
      };
    }
    const payload = record(await response.json().catch(() => ({})));
    return { ok: true, messageId: firstString(payload, ['id']) || undefined };
  },
};

/* ------------------------------------------------------------------ */
/* Slack                                                               */
/* ------------------------------------------------------------------ */

const SLACK: GenericImSpec = {
  platform: 'slack',
  label: 'Slack',
  credentialFields: [
    { key: 'botToken', required: true, secret: true, description: 'Bot user OAuth token (xoxb-).' },
    {
      key: 'signingSecret',
      required: false,
      secret: true,
      description: 'Signing secret of the app, used to verify event callbacks.',
    },
  ],
  async verify({ credentials, fetchImpl }) {
    const botToken = (credentials.botToken ?? '').trim();
    if (!botToken) {
      return { ok: false, error: 'botToken is required', code: 'VALIDATION_ERROR' };
    }
    const response = await fetchImpl('https://slack.com/api/auth.test', {
      headers: { Authorization: 'Bearer ' + botToken },
    });
    const payload = record(await response.json().catch(() => ({})));
    if (!response.ok || payload.ok !== true) {
      return {
        ok: false,
        error: text(payload.error) || 'Slack auth.test returned HTTP ' + response.status,
        code: 'AUTH_FAILED',
      };
    }
    return {
      ok: true,
      identity: firstString(payload, ['bot_id', 'user_id']) || undefined,
      displayName: firstString(payload, ['user']) || undefined,
    };
  },
  parseInbound({ raw }) {
    const body = record(raw);
    const event = record(body.event);
    const senderId = firstString(event, ['user', 'bot_id']);
    const channelId = firstString(event, ['channel']);
    const eventText = firstString(event, ['text']);
    return {
      chatType: firstString(event, ['channel_type']) === 'im' ? 'direct' : 'group',
      chatId: channelId || senderId,
      senderId,
      text: eventText,
      eventId: firstString(body, ['event_id']) || undefined,
      messageId: firstString(event, ['ts']) || undefined,
      threadId: firstString(event, ['thread_ts']) || undefined,
      hasMention: eventText.includes('<@'),
    };
  },
  async sendText({ credentials, chatId, text: body, fetchImpl }) {
    const response = await fetchImpl('https://slack.com/api/chat.postMessage', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        Authorization: 'Bearer ' + (credentials.botToken ?? '').trim(),
      },
      body: JSON.stringify({ channel: chatId, text: body }),
    });
    const payload = record(await response.json().catch(() => ({})));
    if (!response.ok || payload.ok !== true) {
      return {
        ok: false,
        error: text(payload.error) || 'Slack returned HTTP ' + response.status,
      };
    }
    return { ok: true, messageId: firstString(payload, ['ts']) || undefined };
  },
  verifyInbound({ credentials, rawBody, headers }) {
    const signingSecret = (credentials.signingSecret ?? '').trim();
    if (!signingSecret) return true;
    const signature = headers['x-slack-signature'] ?? '';
    const timestamp = headers['x-slack-request-timestamp'] ?? '';
    if (!signature || !timestamp) return false;
    const age = Math.abs(Date.now() / 1000 - Number(timestamp));
    if (!Number.isFinite(age) || age > 300) return false;
    const expected = 'v0=' + hmacSha256(signingSecret, 'v0:' + timestamp + ':' + rawBody);
    return safeEqualHex(expected, signature);
  },
};

/* ------------------------------------------------------------------ */
/* Discord                                                             */
/* ------------------------------------------------------------------ */

const DISCORD: GenericImSpec = {
  platform: 'discord',
  label: 'Discord',
  credentialFields: [
    { key: 'botToken', required: true, secret: true, description: 'Bot token of the Discord application.' },
    {
      key: 'applicationId',
      required: false,
      secret: false,
      description: 'Application id, used for slash-command interactions.',
    },
  ],
  async verify({ credentials, fetchImpl }) {
    const botToken = (credentials.botToken ?? '').trim();
    if (!botToken) {
      return { ok: false, error: 'botToken is required', code: 'VALIDATION_ERROR' };
    }
    const response = await fetchImpl('https://discord.com/api/v10/users/@me', {
      headers: { Authorization: 'Bot ' + botToken },
    });
    const payload = record(await response.json().catch(() => ({})));
    if (!response.ok || !firstString(payload, ['id'])) {
      return { ok: false, error: 'Discord returned HTTP ' + response.status, code: 'AUTH_FAILED' };
    }
    return {
      ok: true,
      identity: firstString(payload, ['id']) || undefined,
      displayName: firstString(payload, ['username']) || undefined,
    };
  },
  parseInbound({ raw }) {
    const body = record(raw);
    const data = record(body.data);
    const author = record(data.author);
    const member = record(body.member);
    const memberUser = record(member.user);
    const senderId =
      firstString(author, ['id']) || firstString(memberUser, ['id']) || firstString(data, ['author_id']);
    const chatId = firstString(data, ['channel_id']) || firstString(body, ['channel_id']);
    const command = firstString(data, ['name']);
    const options = Array.isArray(data.options) ? data.options : [];
    const optionText = options
      .map((option) => {
        const entry = record(option);
        const value = firstString(entry, ['value', 'name']);
        return value ? firstString(entry, ['name']) + ': ' + value : '';
      })
      .filter(Boolean)
      .join('\n');
    const content = firstString(data, ['content']);
    const messageId = firstString(data, ['id']);
    return {
      chatType: 'group',
      chatId: chatId || senderId,
      senderId,
      senderName:
        firstString(author, ['username']) || firstString(memberUser, ['username']) || undefined,
      text: content || [command, optionText].filter(Boolean).join('\n'),
      eventId: firstString(body, ['id']) || undefined,
      messageId: messageId || undefined,
    };
  },
  async sendText({ credentials, chatId, text: body, fetchImpl }) {
    const response = await fetchImpl(
      'https://discord.com/api/v10/channels/' + encodeURIComponent(chatId) + '/messages',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bot ' + (credentials.botToken ?? '').trim(),
        },
        body: JSON.stringify({ content: body }),
      },
    );
    if (!response.ok) {
      const payload = record(await response.json().catch(() => ({})));
      return {
        ok: false,
        error: text(payload.message) || 'Discord returned HTTP ' + response.status,
      };
    }
    const payload = record(await response.json().catch(() => ({})));
    return { ok: true, messageId: firstString(payload, ['id']) || undefined };
  },
};

/* ------------------------------------------------------------------ */
/* WhatsApp                                                            */
/* ------------------------------------------------------------------ */

const WHATSAPP: GenericImSpec = {
  platform: 'whatsapp',
  label: 'WhatsApp',
  credentialFields: [
    {
      key: 'phoneNumberId',
      required: true,
      secret: false,
      description: 'WhatsApp Cloud API phone number id.',
    },
    {
      key: 'accessToken',
      required: true,
      secret: true,
      description: 'WhatsApp Cloud API access token.',
    },
    {
      key: 'verifyToken',
      required: true,
      secret: true,
      description: 'Token configured on the WhatsApp callback, used to verify the subscription.',
    },
    {
      key: 'appSecret',
      required: false,
      secret: true,
      description: 'App secret, used to verify the X-Hub-Signature-256 header.',
    },
  ],
  async verify({ credentials, fetchImpl }) {
    const phoneNumberId = (credentials.phoneNumberId ?? '').trim();
    const accessToken = (credentials.accessToken ?? '').trim();
    if (!phoneNumberId || !accessToken) {
      return {
        ok: false,
        error: 'phoneNumberId and accessToken are required',
        code: 'VALIDATION_ERROR',
      };
    }
    const response = await fetchImpl(
      'https://graph.facebook.com/v18.0/' +
        encodeURIComponent(phoneNumberId) +
        '?fields=display_phone_number',
      { headers: { Authorization: 'Bearer ' + accessToken } },
    );
    const payload = record(await response.json().catch(() => ({})));
    if (!response.ok) {
      const error = record(payload.error);
      return {
        ok: false,
        error: text(error.message) || 'WhatsApp returned HTTP ' + response.status,
        code: 'AUTH_FAILED',
      };
    }
    return {
      ok: true,
      identity: phoneNumberId,
      displayName: firstString(payload, ['display_phone_number']) || undefined,
    };
  },
  parseInbound({ raw }) {
    const body = record(raw);
    const entries = Array.isArray(body.entry) ? body.entry : [];
    for (const entry of entries) {
      const rawChanges = record(entry).changes;
      const changes = Array.isArray(rawChanges) ? rawChanges : [];
      for (const change of changes) {
        const value = record(record(change).value);
        const messages = Array.isArray(value.messages) ? value.messages : [];
        for (const message of messages) {
          const entryMessage = record(message);
          const senderId = firstString(entryMessage, ['from']);
          const bodyText = record(entryMessage.text);
          const type = firstString(entryMessage, ['type']);
          if (type && type !== 'text') continue;
          const messageId = firstString(entryMessage, ['id']);
          return {
            chatType: 'direct',
            chatId: senderId,
            senderId,
            text: text(bodyText.body),
            eventId: messageId || undefined,
            messageId: messageId || undefined,
          };
        }
      }
    }
    return { chatType: 'direct', chatId: '', senderId: '', text: '' };
  },
  async sendText({ credentials, chatId, text: body, fetchImpl }) {
    const response = await fetchImpl(
      'https://graph.facebook.com/v18.0/' +
        encodeURIComponent((credentials.phoneNumberId ?? '').trim()) +
        '/messages',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + (credentials.accessToken ?? '').trim(),
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: chatId,
          type: 'text',
          text: { body },
        }),
      },
    );
    if (!response.ok) {
      const payload = record(await response.json().catch(() => ({})));
      const error = record(payload.error);
      return {
        ok: false,
        error: text(error.message) || 'WhatsApp returned HTTP ' + response.status,
      };
    }
    const payload = record(await response.json().catch(() => ({})));
    return { ok: true, messageId: firstString(payload, ['id']) || undefined };
  },
  verifyInbound({ credentials, rawBody, headers }) {
    const appSecret = (credentials.appSecret ?? '').trim();
    if (!appSecret) return true;
    const signature = headers['x-hub-signature-256'] ?? '';
    if (!signature) return false;
    const expected = 'sha256=' + hmacSha256(appSecret, rawBody);
    return safeEqualHex(expected, signature);
  },
};

/** Every generic platform, keyed by its identifier. */
export const GENERIC_IM_SPECS: Readonly<Record<GenericImPlatform, GenericImSpec>> = {
  dingtalk: DINGTALK,
  wecom: WECOM,
  qq: QQ,
  slack: SLACK,
  discord: DISCORD,
  whatsapp: WHATSAPP,
};

export const GENERIC_IM_PLATFORMS: readonly GenericImPlatform[] = Object.keys(
  GENERIC_IM_SPECS,
) as GenericImPlatform[];

export function genericImSpec(platform: string): GenericImSpec | undefined {
  return Object.prototype.hasOwnProperty.call(GENERIC_IM_SPECS, platform)
    ? GENERIC_IM_SPECS[platform as GenericImPlatform]
    : undefined;
}

/** Client name the registry keys on, for example dingtalk:mavis. */
export function genericImClientId(platform: GenericImPlatform, agentName: string): string {
  return platform + ':' + agentName;
}
