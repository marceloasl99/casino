'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutGrid, Wallet, History, Trophy, UserRound } from 'lucide-react';
import { useI18n } from '../../lib/i18n/I18nProvider';

export default function MobileBottomNav() {
  const pathname = usePathname();
  const { t } = useI18n();
  const tabs = [
    { href: '/lobby', name: t.shell.navLobby, Icon: LayoutGrid },
    { href: '/wallet', name: t.shell.navWallet, Icon: Wallet },
    { href: '/history', name: t.shell.navHistory, Icon: History },
    { href: '/ranking', name: t.shell.navRanking, Icon: Trophy },
    { href: '/conta', name: t.shell.navAccount, Icon: UserRound },
  ];

  return (
    <nav aria-label={t.shell.mobileNavLabel} className="fixed inset-x-0 bottom-0 z-40 border-t border-emerald-900 bg-[#08100d] pb-[env(safe-area-inset-bottom)] md:hidden">
      <div className="grid grid-cols-5">
        {tabs.map(({ href, name, Icon }) => (
          <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined}
            className="focus-ring flex min-h-14 flex-col items-center justify-center gap-1 text-xs font-semibold text-[#a9bcb1] aria-[current=page]:bg-emerald-950 aria-[current=page]:text-[#00ff41]">
            <Icon size={19} aria-hidden="true" />
            {name}
          </Link>
        ))}
      </div>
    </nav>
  );
}
