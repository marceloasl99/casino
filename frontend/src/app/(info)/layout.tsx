'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { useI18n } from '../../lib/i18n/I18nProvider';

export default function InformationLayout({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <article className="info-page space-y-2">
      <Link href="/lobby" className="focus-ring">← {t.common.backToLobby}</Link>
      {children}
      <p className="info-contact pt-4 border-t border-emerald-900/60">
        {t.info.contactIntro}{' '}
        <a href="mailto:xcybermatrixcasino@gmail.com">xcybermatrixcasino@gmail.com</a>
      </p>
    </article>
  );
}
