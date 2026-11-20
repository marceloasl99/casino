import { DEFAULT_LOCALE, LANG_COOKIE, type Locale, normalizeLocale } from './types';

/**
 * Reads the active locale on the client outside React context (`xcm_lang` cookie > `<html lang>` > `'en'`).
 */
export function getClientLocale(): Locale {
  if (typeof document !== 'undefined') {
    const cookieMatch = document.cookie
      .split('; ')
      .find((entry) => entry.startsWith(`${LANG_COOKIE}=`));
    if (cookieMatch) {
      const parsed = normalizeLocale(decodeURIComponent(cookieMatch.split('=').slice(1).join('=')));
      if (parsed) return parsed;
    }
    const htmlLang = normalizeLocale(document.documentElement?.lang);
    if (htmlLang) return htmlLang;
  }
  return DEFAULT_LOCALE;
}

export function writeLocaleCookie(locale: Locale) {
  if (typeof document === 'undefined') return;
  const secure = typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${LANG_COOKIE}=${encodeURIComponent(locale)}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  document.documentElement.lang = locale;
}
