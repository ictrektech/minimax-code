/**
 * Runtime configuration for the MiniMax Code VOS gateway.
 *
 * Every value comes from the environment so the same image runs unchanged on
 * both architectures and in any VOS deployment. The defaults match the
 * install-time parameters declared in ictrek.app/src/configs.yml.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

function int(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export const config = {
  port: int(process.env.PORT, 8080),
  host: process.env.HOST ?? '0.0.0.0',
  dataRoot: process.env.DATA_ROOT ?? '/data',
  appBasePath: process.env.APP_BASE_PATH ?? '/app/com.ictrek.minimax-code',
  /** VOS OIDC userinfo endpoint used to verify an access token. */
  oidcUserinfoUrl:
    process.env.VOS_OIDC_USERINFO_URL ??
    'http://172.17.0.1:8105/v1000/oauth2/userinfo',
  /** V-Scheduler gateway: model catalog plus OpenAI-compatible inference. */
  schedulerBaseUrl: process.env.VOS_SCHEDULER_BASE_URL ?? 'http://v-scheduler:8080',
  /** 'follow-vos' | 'zh' | 'en' — the deployment default for the interface language. */
  locale: process.env.MINIMAX_CODE_LOCALE ?? 'follow-vos',
  /** 'smart' | 'full' | 'off' — the deployment default for tool permissions. */
  permissionMode: process.env.MINIMAX_CODE_PERMISSION_MODE ?? 'smart',
  sessionTtlMs: int(process.env.SESSION_TTL_MS, 43_200_000),
  /** Built CLI entry point. */
  cliPath: process.env.MINIMAX_CLI ?? '/app/dist/cli.js',
  /** Static frontend files. */
  webRoot: process.env.MINIMAX_CODE_WEB_ROOT ?? path.resolve(here, '..', 'web'),
  /** How long a verified VOS token is reused before it is checked again. */
  tokenCacheMs: int(process.env.MINIMAX_CODE_TOKEN_CACHE_MS, 60_000),
  /** Upper bound for a single turn, so one chat cannot pin the container. */
  turnTimeoutMs: int(process.env.MINIMAX_CODE_TURN_TIMEOUT_MS, 1_800_000),
};
