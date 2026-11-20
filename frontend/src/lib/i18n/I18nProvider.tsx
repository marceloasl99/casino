'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DEFAULT_LOCALE, type Locale } from './types';
import { dictionaries, type TranslationDict } from './dictionaries';
import { writeLocaleCookie } from './client-locale';
import { formatMxc as formatMxcWithLocale } from '../format';

interface I18nContextValue {
  locale: Locale;
  t: TranslationDict;
  setLocale: (next: Locale) => void;
  formatMxc: (cents: number, signed?: boolean) => string;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatDate: (date: Date | number | string, options?: Intl.DateTimeFormatOptions) => string;
  formatTime: (date: Date | number | string, options?: Intl.DateTimeFormatOptions) => string;
  formatDateTime: (date: Date | number | string) => string;
}

function buildHelpers(locale: Locale, setLocale: (next: Locale) => void): I18nContextValue {
  const intlTag = locale === 'pt-BR' ? 'pt-BR' : 'en-US';
  return {
    locale,
    t: dictionaries[locale],
    setLocale,
    formatMxc: (cents, signed = false) => formatMxcWithLocale(cents, signed, locale),
    formatNumber: (value, options) => new Intl.NumberFormat(intlTag, options).format(value),
    formatDate: (date, options = { dateStyle: 'long' }) =>
      new Intl.DateTimeFormat(intlTag, options).format(typeof date === 'string' || typeof date === 'number' ? new Date(date) : date),
    formatTime: (date, options = { hour: '2-digit', minute: '2-digit' }) =>
      new Intl.DateTimeFormat(intlTag, options).format(typeof date === 'string' || typeof date === 'number' ? new Date(date) : date),
    formatDateTime: (date) =>
      new Intl.DateTimeFormat(intlTag, { dateStyle: 'short', timeStyle: 'short' }).format(
        typeof date === 'string' || typeof date === 'number' ? new Date(date) : date
      ),
  };
}

const I18nContext = createContext<I18nContextValue>(buildHelpers(DEFAULT_LOCALE, () => {}));

export function I18nProvider({
  initialLocale = DEFAULT_LOCALE,
  children,
}: {
  initialLocale?: Locale;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [locale, setLocaleState] = useState<Locale>(initialLocale);

  useEffect(() => {
    setLocaleState(initialLocale);
  }, [initialLocale]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  const setLocale = useCallback(
    (next: Locale) => {
      writeLocaleCookie(next);
      setLocaleState(next);
      router.refresh();
    },
    [router]
  );

  const value = useMemo(() => buildHelpers(locale, setLocale), [locale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}
