'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { History, LifeBuoy, LogIn, Star, Trophy, UserRound, Wallet } from 'lucide-react';
import { getCatalog, tableByHref, type CatalogTable } from '../../lib/catalog';
import { useLibrary } from '../../lib/library';
import { useCasinoStore } from '../../lib/store';
import { useI18n } from '../../lib/i18n/I18nProvider';

export default function LeftRail() {
  const pathname = usePathname();
  const { locale, t, formatNumber } = useI18n();
  const token = useCasinoStore((s) => s.token);
  const connected = useCasinoStore((s) => s.socketConnected);
  const network = useCasinoStore((s) => s.cryptoNetwork);
  const realBetting = useCasinoStore((s) => s.realBettingEnabled);
  const favorites = useLibrary((s) => s.favorites);
  const recent = useLibrary((s) => s.recent);
  const current = pathname.match(/^\/games\/([^/]+)/)?.[1];
  const catalog = getCatalog(locale);
  const networkName: Record<string, string> = {
    live: t.shell.nanoMainnet,
    dev: t.shell.nanoTestnet,
  };
  const shortcuts = [...favorites, ...recent.filter((href) => !favorites.includes(href))]
    .map((href) => tableByHref(href, locale))
    .filter((table): table is CatalogTable => !!table)
    .slice(0, 5);
  const account = [
    ...(token ? [{ href: '/conta', label: t.shell.myAccount, Icon: UserRound }] : []),
    { href: '/wallet', label: t.shell.navWallet, Icon: Wallet },
    { href: '/history', label: t.shell.historyAndFair, Icon: History },
    { href: '/ranking', label: t.shell.navRanking, Icon: Trophy },
    { href: '/suporte', label: t.shell.support, Icon: LifeBuoy },
  ];

  return (
    <aside className="rail rail-left" aria-label={t.shell.leftRailAria}>
      {shortcuts.length > 0 && (
        <nav aria-label={t.shell.favoritesAndRecent}>
          <h2 className="rail-heading">{favorites.length ? t.shell.favoritesAndRecent : t.shell.recentlyPlayed}</h2>
          <ul className="rail-games">
            {shortcuts.map((table) => (
              <li key={table.href}>
                <Link href={table.href} className="rail-game focus-ring" aria-current={pathname === table.href ? 'page' : undefined}>
                  <img src={`${table.art}-sm.webp`} width="40" height="40" alt="" loading="lazy" />
                  <span>
                    <strong>{table.name}</strong>
                    <small>{favorites.includes(table.href) ? <><Star size={10} aria-hidden="true" fill="currentColor" /> {t.shell.favoriteTag}</> : t.shell.recentTag}</small>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}

      <nav aria-label={t.shell.gamesHeading}>
        <h2 className="rail-heading">{t.shell.gamesHeading}</h2>
        <ul className="rail-games">
          {catalog.map((game) => {
            const active = current === game.id;
            return (
              <li key={game.id} data-active={active}>
                <Link href={game.variants[0].href} className="rail-game focus-ring" aria-current={active ? 'true' : undefined}>
                  <img src={`/matrix/art/${game.id}.webp`} width="40" height="40" alt="" loading="lazy" />
                  <span>
                    <strong>{game.name}</strong>
                    <small>{game.variants.length === 1 ? game.detail : `${game.variants.length} ${game.id === 'slots' ? t.shell.machinesUnit : t.shell.tablesUnit}`}</small>
                  </span>
                </Link>
                {active && game.variants.length > 1 && (
                  <ul className="rail-variants">
                    {game.variants.map((variant) => (
                      <li key={variant.href}>
                        <Link href={variant.href} className="focus-ring" aria-current={pathname === variant.href ? 'page' : undefined}>{variant.name}</Link>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </nav>

      <nav aria-label={t.shell.accountHeading}>
        <h2 className="rail-heading">{t.shell.accountHeading}</h2>
        <ul className="rail-links">
          {!token && <li><Link href="/login" className="focus-ring"><LogIn size={17} aria-hidden="true" /> {t.shell.signInOrCreate}</Link></li>}
          {account.map(({ href, label, Icon }) => (
            <li key={href}><Link href={href} className="focus-ring" aria-current={pathname === href ? 'page' : undefined}><Icon size={17} aria-hidden="true" /> {label}</Link></li>
          ))}
        </ul>
      </nav>

      <dl className="rail-status">
        <div><dt>{t.shell.connectionLabel}</dt><dd data-state={connected ? 'ok' : 'wait'}>{connected ? t.shell.connectionOk : t.shell.connectionWait}</dd></div>
        <div><dt>{t.shell.cashierLabel}</dt><dd>{network ? networkName[network] ?? network : t.shell.demoOnly}</dd></div>
        <div><dt>{t.shell.realBetsLabel}</dt><dd>{realBetting ? t.shell.realBetsOpen : t.shell.realBetsClosed}</dd></div>
        <div><dt>{t.shell.rateLabel}</dt><dd className="tabular-nums">1 XNO = {formatNumber(1000)} MXC</dd></div>
        <div><dt>{t.shell.drawsLabel}</dt><dd>{t.shell.drawsFair}</dd></div>
        <div><dt>{t.shell.versionLabel}</dt><dd translate="no">v8.2</dd></div>
      </dl>
    </aside>
  );
}
