'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCasinoStore } from '../../lib/store';
import { useI18n } from '../../lib/i18n/I18nProvider';

export default function EmailBanner() {
  const pathname = usePathname();
  const token = useCasinoStore((state) => state.token);
  const user = useCasinoStore((state) => state.user);
  const { t } = useI18n();
  if (!token || !user || user.emailVerified !== false || /^\/(games|conta|login|recuperar)(\/|$)/.test(pathname)) return null;

  return (
    <div className="email-banner" role="status">
      <span>
        {user.email ? t.shell.emailBannerVerify : t.shell.emailBannerAdd}
      </span>
      <Link href="/conta" className="focus-ring">
        {user.email ? t.shell.emailBannerActionCode : t.shell.emailBannerActionAdd}
      </Link>
    </div>
  );
}
