/**
 * VOS identity.
 *
 * The page authenticates against the VOS shell and receives an access token.
 * The gateway verifies that token against the VOS OIDC userinfo endpoint and
 * derives the account it belongs to; the token itself is then used as the
 * V-Scheduler credential, so the model catalog and the inference calls carry
 * exactly the permissions the account has in V-Scheduler.
 *
 * A verified token is remembered for a short while so a chat that sends
 * several requests does not re-verify the same token each time.
 */
import { createHash } from 'node:crypto';

import { config } from './config.mjs';
import { logger } from './log.mjs';

const verified = new Map();

function fingerprint(token) {
  return createHash('sha256').update(token).digest('hex');
}

/** Read the bearer credential from an incoming request. */
export function bearerFrom(headers) {
  const raw = headers.authorization ?? headers.Authorization ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(String(raw).trim());
  return match ? match[1].trim() : '';
}

function accountFrom(claims) {
  const id = claims.sub ?? claims.user_id ?? claims.uid ?? claims.id ?? claims.openid;
  if (!id) return undefined;
  return {
    id: String(id),
    name:
      claims.name ??
      claims.preferred_username ??
      claims.nickname ??
      claims.email ??
      String(id),
    email: claims.email ?? null,
  };
}

export async function authenticate(token) {
  if (!token) return { ok: false, status: 401, error: 'missing_token' };

  const key = fingerprint(token);
  const cached = verified.get(key);
  if (cached && cached.expiresAt > Date.now()) return { ok: true, account: cached.account };

  let response;
  try {
    response = await fetch(config.oidcUserinfoUrl, {
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    logger.error('VOS userinfo request failed', { reason: String(error?.message ?? error) });
    return { ok: false, status: 502, error: 'identity_service_unavailable' };
  }

  if (!response.ok) {
    verified.delete(key);
    logger.warn('VOS token rejected', { status: response.status });
    return { ok: false, status: response.status === 403 ? 401 : 401, error: 'invalid_token' };
  }

  const claims = await response.json().catch(() => undefined);
  const account = accountFrom(claims ?? {});
  if (!account) {
    verified.delete(key);
    return { ok: false, status: 401, error: 'invalid_token' };
  }

  verified.set(key, { account, expiresAt: Date.now() + config.tokenCacheMs });
  return { ok: true, account };
}

/** Forget every cached verification; used when the deployment settings change. */
export function resetCache() {
  verified.clear();
}
