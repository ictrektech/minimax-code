/**
 * Per-platform response formatting hints for inbound context injection.
 *
 * These are injected into the model's system-level context so it knows
 * how to format responses for the target platform.
 */

import type { ChannelPlatform } from './channel-route.js';

export interface ResponseFormatHint {
  /** Markup language the platform supports. */
  text_markup: string;
  /** Formatting rules the model should follow. */
  rules: string[];
}

const FEISHU_FORMAT: ResponseFormatHint = {
  text_markup: 'markdown_subset',
  rules: [
    'Use plain text or basic markdown (bold, italic, code blocks, lists).',
    'Feishu does not render full HTML or advanced markdown tables.',
    'Keep messages concise — long messages are hard to read in chat.',
    'Use code blocks with language tags for code snippets.',
    'Avoid inline images or complex formatting.',
  ],
};

const TELEGRAM_FORMAT: ResponseFormatHint = {
  text_markup: 'telegram_markdown_v2',
  rules: [
    'Use Telegram MarkdownV2 formatting.',
    'Escape special characters: _ * [ ] ( ) ~ ` > # + - = | { } . !',
    'Use ``` for code blocks (no language tag support in some clients).',
    'Keep messages under 4096 characters (Telegram limit).',
    'Avoid nested formatting (bold inside italic, etc.).',
  ],
};

/** Plain-text platforms: no markup, keep messages short. */
const PLAIN_FORMAT: ResponseFormatHint = {
  text_markup: 'plain_text',
  rules: [
    'The platform renders plain text only.',
    'Do not use markdown formatting, tables or images.',
    'Keep messages concise — long messages are hard to read in chat.',
  ],
};

/** Slack renders mrkdwn: bold, italics, links and code blocks. */
const SLACK_FORMAT: ResponseFormatHint = {
  text_markup: 'slack_mrkdwn',
  rules: [
    'Use Slack mrkdwn: *bold*, _italic_, `code`, <https://example.com|links>.',
    'Mention a user with <@U123> and a channel with <#C123>.',
    'Keep messages under 4000 characters.',
  ],
};

/** Discord renders a limited markdown subset. */
const DISCORD_FORMAT: ResponseFormatHint = {
  text_markup: 'discord_markdown',
  rules: [
    'Use Discord markdown: **bold**, *italic*, `code`, > quote.',
    'Discord does not render tables or arbitrary HTML.',
    'Keep messages under 2000 characters.',
  ],
};

const FORMAT_HINTS: Partial<Record<ChannelPlatform, ResponseFormatHint>> = {
  feishu: FEISHU_FORMAT,
  telegram: TELEGRAM_FORMAT,
  slack: SLACK_FORMAT,
  discord: DISCORD_FORMAT,
  dingtalk: PLAIN_FORMAT,
  wecom: PLAIN_FORMAT,
  qq: PLAIN_FORMAT,
  whatsapp: PLAIN_FORMAT,
};

/**
 * Get response format hints for a platform.
 * Returns undefined for platforms without specific formatting needs (e.g. 'api').
 */
export function getResponseFormatHint(platform: ChannelPlatform): ResponseFormatHint | undefined {
  return FORMAT_HINTS[platform];
}
