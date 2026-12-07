import type { ChannelPlatform } from '../channels/route-api.js';

/**
 * Where a queued message originated from. Channel-sourced items carry the
 * originating IM platform so the dispatcher can:
 *   1. Skip non-channel dispatchers (api / cron).
 *   2. Locate the originating channel binding / context for delivery.
 *
 * Kept in sync with the upstream UI contract `daemonQueueSource`:
 *   api | cron | thread-goal | channel:<platform>
 *
 * The channel arm is derived from the platform union, so a new IM platform
 * does not need a second edit here.
 */
export type LocalQueuedMessageSource =
  | 'api'
  | 'cron'
  | 'thread-goal'
  | `channel:${ChannelPlatform}`;
