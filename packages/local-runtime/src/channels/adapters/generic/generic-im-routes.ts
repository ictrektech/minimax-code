/**
 * Route helper for the generic IM platforms.
 *
 * Handles the registry-routed /channel-bridge/<platform>/* endpoints and
 * the platform handshakes that have to answer the platform itself
 * (Slack URL verification, Discord PING, the WhatsApp subscription
 * challenge) before the callback can be treated as a message.
 */
import { json, notFound, readJsonBody } from '../../../api/http-helpers.js';

import type { LocalChannelPlatformAdapter } from '../../adapter.js';
import type { LocalChannelAdapterRegistry } from '../../adapter-registry.js';
import type { ChannelInboundDispatchInput } from '../telegram/telegram-adapter-shared.js';

import { genericImSpec, type GenericImPlatform } from './generic-im-platforms.js';
import type { GenericImChannelStore } from './generic-im-store.js';

function headerMap(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  headers.forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export async function dispatchGenericImRoute(input: {
  method: string;
  path: string;
  request: Request;
  registry: LocalChannelAdapterRegistry;
  store: GenericImChannelStore;
  dispatcher?: {
    dispatchInbound: (dispatch: ChannelInboundDispatchInput) => Promise<unknown>;
  };
  ensureAdapter?: (
    platform: GenericImPlatform,
    agentName: string,
  ) => Promise<LocalChannelPlatformAdapter | undefined>;
}): Promise<Response | undefined> {
  const parts = input.path.split('/').filter(Boolean);
  if (parts.length < 2) return undefined;
  const spec = genericImSpec(parts[0] ?? '');
  if (!spec) return undefined;
  const platform = spec.platform;
  const action = parts[1] ?? '';

  // The WhatsApp subscription handshake answers a GET with the challenge
  // the platform expects; it never reaches an adapter.
  if (platform === 'whatsapp' && input.method === 'GET' && action === 'webhook') {
    const url = new URL(input.request.url);
    const mode = url.searchParams.get('hub.mode') ?? '';
    const challenge = url.searchParams.get('hub.challenge') ?? '';
    const token = url.searchParams.get('hub.verify_token') ?? '';
    const record0 = await input.store.get(platform, 'mavis');
    const expected = record0?.credentials['verifyToken'] ?? '';
    if (mode !== 'subscribe' || !challenge) {
      return notFound('/channel-bridge/' + input.path);
    }
    if (!expected || token !== expected) {
      return json({ error: 'verify_token mismatch' }, { status: 403 });
    }
    return new Response(challenge, {
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  if (input.method === 'POST' && action === 'bind') {
    const body = await readJsonBody(input.request);
    const agentName =
      typeof body.agentName === 'string' && body.agentName.trim()
        ? body.agentName.trim()
        : 'mavis';
    const credentials =
      body.credentials && typeof body.credentials === 'object' && !Array.isArray(body.credentials)
        ? (body.credentials as Record<string, unknown>)
        : body;
    const adapter = await resolveAdapter(input, platform, agentName);
    if (!adapter) {
      return json({ error: 'adapter is not available for ' + platform }, { status: 503 });
    }
    const result = await adapter.bind({ agentName, credentials });
    return json(result, { status: result.ok ? 200 : 400 });
  }

  if (input.method === 'POST' && action === 'unbind') {
    const body = await readJsonBody(input.request);
    const agentName =
      typeof body.agentName === 'string' && body.agentName.trim()
        ? body.agentName.trim()
        : 'mavis';
    const adapter = await resolveAdapter(input, platform, agentName);
    if (!adapter) {
      return json({ error: 'adapter is not available for ' + platform }, { status: 503 });
    }
    const result = await adapter.unbind({ agentName, clientName: adapter.clientName });
    await input.store.unbind(platform, agentName);
    return json(result);
  }

  if (input.method === 'GET' && action === 'status') {
    const url = new URL(input.request.url);
    const agentName =
      url.searchParams.get('agent') ?? url.searchParams.get('agentName') ?? 'mavis';
    const adapter = await resolveAdapter(input, platform, agentName);
    if (!adapter) {
      return json({ error: 'adapter is not available for ' + platform }, { status: 503 });
    }
    return json(await adapter.status({ agentName }));
  }

  if (input.method === 'POST' && (action === 'inbound' || action === 'webhook')) {
    const rawBody = await input.request.text();
    let payload: unknown;
    try {
      payload = rawBody ? JSON.parse(rawBody) : {};
    } catch {
      return json({ error: 'callback body is not valid JSON' }, { status: 400 });
    }
    const body = record(payload);

    // Platform handshakes answer the platform, not the agent.
    if (platform === 'slack' && body['type'] === 'url_verification') {
      const challenge = typeof body['challenge'] === 'string' ? body['challenge'] : '';
      if (!challenge) return json({ error: 'challenge is required' }, { status: 400 });
      return json({ challenge });
    }
    if (platform === 'discord' && body['type'] === 1) {
      return json({ type: 1 });
    }

    const adapters = input.registry.list(platform);
    const adapter = adapters[0];
    if (!adapter) {
      return json({ error: 'no ' + platform + ' adapter is bound' }, { status: 503 });
    }

    const agentName = agentNameFromClientName(adapter.clientName, platform);
    const binding = await input.store.get(platform, agentName);
    if (binding && spec.verifyInbound) {
      const headers = headerMap(input.request.headers);
      if (!spec.verifyInbound({ credentials: binding.credentials, rawBody, headers })) {
        return json({ error: 'signature verification failed' }, { status: 401 });
      }
    }

    let envelope;
    try {
      envelope = await adapter.normalizeInbound({ clientName: adapter.clientName, raw: payload });
    } catch (error) {
      return json(
        { error: error instanceof Error ? error.message : String(error) },
        { status: 400 },
      );
    }
    if (!envelope.text.trim()) {
      return json({ ok: true, ignored: 'empty message' });
    }
    if (!input.dispatcher) {
      return json({ error: 'inbound dispatcher is not wired' }, { status: 503 });
    }
    await input.dispatcher.dispatchInbound({
      ctx: envelope.ctx,
      text: envelope.text,
      ...(envelope.eventId ? { eventId: envelope.eventId } : {}),
      raw: payload,
    });
    return json({ ok: true });
  }

  return undefined;
}

async function resolveAdapter(
  input: {
    registry: LocalChannelAdapterRegistry;
    ensureAdapter?: (
      platform: GenericImPlatform,
      agentName: string,
    ) => Promise<LocalChannelPlatformAdapter | undefined>;
  },
  platform: GenericImPlatform,
  agentName: string,
): Promise<LocalChannelPlatformAdapter | undefined> {
  const registered = input.registry.list(platform)[0];
  if (registered) return registered;
  return input.ensureAdapter?.(platform, agentName);
}

function agentNameFromClientName(clientName: string, platform: string): string {
  const prefix = platform + ':';
  const trimmed = clientName.trim();
  return trimmed.startsWith(prefix) ? trimmed.slice(prefix.length).trim() : trimmed;
}
