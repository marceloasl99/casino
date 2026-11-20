'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { History, LifeBuoy, LogIn, Star, Trophy, UserRound, Wallet } from 'lucide-react';
import { catalog, tableByHref, type CatalogTable } from '../../lib/catalog';
import { useLibrary } from '../../lib/library';
import { useCasinoStore } from '../../lib/store';

const networkName: Record<string, string> = { live: 'Nano, rede principal', dev: 'Nano, rede de testes' };

export default function LeftRail() {
  const pathname = usePathname();
  const token = useCasinoStore((s) => s.token);
  const connected = useCasinoStore((s) => s.socketConnected);
  const network = useCasinoStore((s) => s.cryptoNetwork);
  const realBetting = useCasinoStore((s) => s.realBettingEnabled);
  const favorites = useLibrary((s) => s.favorites);
  const recent = useLibrary((s) => s.recent);
  const current = pathname.match(/^\/games\/([^/]+)/)?.[1];
  const shortcuts = [...favorites, ...recent.filter((href) => !favorites.includes(href))]
    .map((href) => tableByHref(href)).filter((table): table is CatalogTable => !!table).slice(0, 5);
  const account = [
    ...(token ? [{ href: '/conta', label: 'Minha conta', Icon: UserRound }] : []),
    { href: '/wallet', label: 'Carteira', Icon: Wallet },
    { href: '/history', label: 'Histórico e verificação', Icon: History },
    { href: '/ranking', label: 'Ranking', Icon: Trophy },
    { href: '/suporte', label: 'Suporte', Icon: LifeBuoy },
  ];

  return (
    <aside className="rail rail-left" aria-label="Atalhos de jogos e conta">
      {shortcuts.length > 0 && (
        <nav aria-label="Favoritas e recentes">
          <h2 className="rail-heading">{favorites.length ? 'Favoritas e recentes' : 'Jogadas por último'}</h2>
          <ul className="rail-games">
            {shortcuts.map((table) => (
              <li key={table.href}>
                <Link href={table.href} className="rail-game focus-ring" aria-current={pathname === table.href ? 'page' : undefined}>
                  <img src={`${table.art}-sm.webp`} width="40" height="40" alt="" loading="lazy" />
                  <span>
                    <strong>{table.name}</strong>
                    <small>{favorites.includes(table.href) ? <><Star size={10} aria-hidden="true" fill="currentColor" /> Favorita</> : 'Recente'}</small>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}

      <nav aria-label="Jogos">
        <h2 className="rail-heading">Jogos</h2>
        <ul className="rail-games">
          {catalog.map((game) => {
            const active = current === game.id;
            return (
              <li key={game.id} data-active={active}>
                <Link href={game.variants[0].href} className="rail-game focus-ring" aria-current={active ? 'true' : undefined}>
                  <img src={`/matrix/art/${game.id}.webp`} width="40" height="40" alt="" loading="lazy" />
                  <span>
                    <strong>{game.name}</strong>
                    <small>{game.variants.length === 1 ? game.detail : `${game.variants.length} ${game.id === 'slots' ? 'máquinas' : 'mesas'}`}</small>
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

      <nav aria-label="Conta">
        <h2 className="rail-heading">Conta</h2>
        <ul className="rail-links">
          {!token && <li><Link href="/login" className="focus-ring"><LogIn size={17} aria-hidden="true" /> Entrar ou criar conta</Link></li>}
          {account.map(({ href, label, Icon }) => (
            <li key={href}><Link href={href} className="focus-ring" aria-current={pathname === href ? 'page' : undefined}><Icon size={17} aria-hidden="true" /> {label}</Link></li>
          ))}
        </ul>
      </nav>

      <dl className="rail-status">
        <div><dt>Conexão</dt><dd data-state={connected ? 'ok' : 'wait'}>{connected ? 'Tempo real ativa' : 'Reconectando'}</dd></div>
        <div><dt>Caixa</dt><dd>{network ? networkName[network] ?? network : 'Somente demonstração'}</dd></div>
        <div><dt>Apostas reais</dt><dd>{realBetting ? 'Liberadas' : 'Fechadas'}</dd></div>
        <div><dt>Cotação</dt><dd className="tabular-nums">1 XNO = 1.000 MXC</dd></div>
        <div><dt>Sorteios</dt><dd>Verificáveis (SHA-256)</dd></div>
        <div><dt>Versão</dt><dd translate="no">6.0</dd></div>
      </dl>
    </aside>
  );
}
