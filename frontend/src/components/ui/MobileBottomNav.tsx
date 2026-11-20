'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutGrid, Wallet, History, Trophy, UserRound } from 'lucide-react';

const tabs = [
  { href: '/lobby', name: 'Lobby', Icon: LayoutGrid },
  { href: '/wallet', name: 'Carteira', Icon: Wallet },
  { href: '/history', name: 'Histórico', Icon: History },
  { href: '/ranking', name: 'Ranking', Icon: Trophy },
  { href: '/conta', name: 'Conta', Icon: UserRound },
];

export default function MobileBottomNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Navegação móvel" className="fixed inset-x-0 bottom-0 z-40 border-t border-emerald-900 bg-[#08100d] pb-[env(safe-area-inset-bottom)] md:hidden">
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
