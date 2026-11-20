'use client';

import Link from 'next/link';
import { useI18n } from '../../lib/i18n/I18nProvider';

export default function SiteFooter() {
  const { t, locale, setLocale } = useI18n();

  return (
    <footer className="site-footer">
      <span translate="no">{t.shell.footerVersion}</span>
      <span>{t.shell.footerResponsible}</span>
      <nav aria-label={t.shell.footerNavLabel}>
        <Link href="/ranking">{t.shell.footerRanking}</Link>
        <Link href="/lgpd">{t.shell.footerLgpd}</Link>
        <Link href="/disclaimer">{t.shell.footerDisclaimer}</Link>
        <Link href="/suporte">{t.shell.footerSupport}</Link>
      </nav>
      <div className="inline-flex items-center gap-1" role="group" aria-label={t.common.language}>
        <button
          type="button"
          onClick={() => setLocale('en')}
          aria-pressed={locale === 'en'}
          className={`focus-ring rounded px-2 py-0.5 text-xs border transition-colors cursor-pointer ${
            locale === 'en' ? 'border-[#00ff41]/60 bg-emerald-950 text-[#7afaa1] font-bold' : 'border-emerald-900/60 text-[#abbeb3] hover:text-white'
          }`}
        >
          EN
        </button>
        <button
          type="button"
          onClick={() => setLocale('pt-BR')}
          aria-pressed={locale === 'pt-BR'}
          className={`focus-ring rounded px-2 py-0.5 text-xs border transition-colors cursor-pointer ${
            locale === 'pt-BR' ? 'border-[#00ff41]/60 bg-emerald-950 text-[#7afaa1] font-bold' : 'border-emerald-900/60 text-[#abbeb3] hover:text-white'
          }`}
        >
          PT-BR
        </button>
      </div>
    </footer>
  );
}
