/**
 * Interface language resolution.
 *
 * The user picks one of three values:
 *
 *   follow-vos  the interface follows the VOS platform language
 *   zh          Simplified Chinese, whatever the platform says
 *   en          English, whatever the platform says
 *
 * "follow-vos" needs the platform locale, which only the page can read: the
 * VOS shell injects window.vos_platform. The browser therefore reports the
 * platform locale with each request and the gateway decides.
 */

export const LOCALES = ['follow-vos', 'zh', 'en'];
export const DEFAULT_LOCALE = 'zh';

function languageOf(tag) {
  if (!tag) return undefined;
  const text = String(tag).trim().toLowerCase();
  if (!text) return undefined;
  if (text.startsWith('zh')) return 'zh';
  if (text.startsWith('en')) return 'en';
  return undefined;
}

/**
 * @param setting   the user's stored choice
 * @param platformLocale  locale reported by the VOS shell, e.g. "zh-CN"
 * @param acceptLanguage   the browser's Accept-Language header
 * @param fallback  deployment default used when "follow-vos" finds nothing
 */
export function resolveLocale(setting, platformLocale, acceptLanguage, fallback) {
  if (setting === 'zh' || setting === 'en') return setting;
  const fromPlatform = languageOf(platformLocale);
  if (fromPlatform) return fromPlatform;
  // The browser header is the second best signal: it still reflects the
  // account's language when the shell does not expose one.
  for (const candidate of String(acceptLanguage ?? '').split(',')) {
    const language = languageOf(candidate.split(';')[0]);
    if (language) return language;
  }
  return languageOf(fallback) ?? DEFAULT_LOCALE;
}
