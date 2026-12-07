import type { LocalChannelContext } from '../channels/infra.js';
import type { LocalMessageChannelContext } from '../messages/input.js';

export function channelContextFromMessageContext(
  ctx: LocalMessageChannelContext,
): LocalChannelContext {
  return {
    platform: parseChannelPlatform(ctx.platform),
    chatType: ctx.chatType,
    chatId: ctx.chatId,
    senderId: ctx.senderId,
    clientName: ctx.clientName,
    ...(ctx.threadId ? { threadId: ctx.threadId } : {}),
    ...(ctx.sourceMessageId ? { sourceMessageId: ctx.sourceMessageId } : {}),
    ...(ctx.contextToken ? { contextToken: ctx.contextToken } : {}),
  };
}

const SUPPORTED_CHANNEL_PLATFORMS = new Set<string>([
  'feishu',
  'telegram',
  'wechat',
  'dingtalk',
  'wecom',
  'qq',
  'slack',
  'discord',
  'whatsapp',
]);

function parseChannelPlatform(platform: string): LocalChannelContext['platform'] {
  if (SUPPORTED_CHANNEL_PLATFORMS.has(platform)) {
    return platform as LocalChannelContext['platform'];
  }
  throw new Error(`Unsupported questionnaire channel platform: ${platform}`);
}
