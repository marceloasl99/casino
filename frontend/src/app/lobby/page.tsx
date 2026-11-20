'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Search, ArrowUpRight } from 'lucide-react';
import { useCasinoStore } from '../../lib/store';
import apiRequest from '../../lib/api';
import { catalog, groups, payoutFact, tableByHref, tables, type CatalogTable, type GameGroup } from '../../lib/catalog';
import { useLibrary } from '../../lib/library';
import TableTile from '../../components/shell/TableTile';
import { JackpotPanel, LiveRounds, MyStatsPanel, PulseFigures, TopWins } from '../../components/shell/RightRail';

type Filter = GameGroup | 'todos';

const groupOf = new Map(catalog.flatMap((game) => game.variants.map((table) => [table.href, game.group] as const)));
const gameOf = new Map(catalog.flatMap((game) => game.variants.map((table) => [table.href, game] as const)));

export default function LobbyPage() {
  const token = useCasinoStore((s) => s.token);
  const username = useCasinoStore((s) => s.user?.username);
  const mode = useCasinoStore((s) => s.mode);
  const gameOdds = useCasinoStore((s) => s.gameOdds);
  const realBettingEnabled = useCasinoStore((s) => s.realBettingEnabled);
  const favorites = useLibrary((s) => s.favorites);
  const recent = useLibrary((s) => s.recent);
  const isRealMode = realBettingEnabled || mode === 'REAL';
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('todos');
  const [resumeHref, setResumeHref] = useState<string | null>(null);

  useEffect(() => {
    const saved = sessionStorage.getItem('matrix_lobby_position');
    if (saved) {
      sessionStorage.removeItem('matrix_lobby_position');
      try {
        const position = JSON.parse(saved) as { query: string; scroll: number; filter?: Filter };
        if (typeof position.query === 'string' && Number.isFinite(position.scroll)) {
          setQuery(position.query);
          if (position.filter === 'todos' || groups.some((group) => group.id === position.filter)) setFilter(position.filter!);
          requestAnimationFrame(() => window.scrollTo(0, position.scroll));
        }
      } catch {
        // Ignore invalid positions from older versions.
      }
    }
  }, []);

  useEffect(() => {
    if (!token) {
      setResumeHref(null);
      return;
    }
    let current = true;
    apiRequest(`/games/mines/current?mode=${mode}`, {}, token).then(({ session }) => {
      if (current && session) setResumeHref(`/games/mines/${encodeURIComponent(session.variant)}`);
    }).catch(() => {});
    return () => { current = false; };
  }, [token, mode]);

  const needle = query.trim().toLocaleLowerCase('pt-BR');
  const matches = (table: CatalogTable) => {
    const game = gameOf.get(table.href)!;
    return (filter === 'todos' || game.group === filter) &&
      [game.name, table.name, table.blurb, game.detail].some((text) => text.toLocaleLowerCase('pt-BR').includes(needle));
  };
  const visible = tables.filter(matches);
  const browsing = !needle && filter === 'todos';
  const shelf = [...favorites, ...recent.filter((href) => !favorites.includes(href))]
    .map((href) => tableByHref(href)).filter((table): table is CatalogTable => !!table).slice(0, 6);
  const lastPlayed = recent[0] ? tableByHref(recent[0]) : undefined;
  const primaryHref = resumeHref || lastPlayed?.href || '/games/mines/sentinel';

  function savePosition() {
    sessionStorage.setItem('matrix_lobby_position', JSON.stringify({ query, filter, scroll: window.scrollY }));
  }

  return (
    <div className="space-y-7">
      <header className="lobby-mast">
        <div className="lobby-mast-inner">
          <div className="lobby-mast-copy">
            <p className="mb-3 text-sm font-medium text-[#9be4b3]">
              {username ? `Bem-vindo de volta, ${username}` : isRealMode ? 'Cassino cripto com Nano (XNO)' : 'Cassino em demonstração'}
            </p>
            <h1 className="lobby-title font-display">xCyber MatriX <span>Casino</span></h1>
            <p className="mt-4 max-w-md text-base leading-relaxed text-[#abbeb3]">
              {isRealMode
                ? 'Deposite e saque Nano (XNO) com taxa zero. Jogue seis jogos com saldo real em MXC e verificação criptográfica.'
                : 'Explore seis jogos com créditos virtuais. Crie uma conta para jogar, guardar seu saldo e consultar suas rodadas.'}
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link className="lobby-cta focus-ring" href={primaryHref} onClick={savePosition}>
                {resumeHref
                  ? 'Continuar rodada de Mines'
                  : lastPlayed
                    ? `Voltar para ${lastPlayed.name}`
                    : token ? (isRealMode ? 'Jogar Mines agora' : 'Jogar Mines em demo') : (isRealMode ? 'Explorar jogos' : 'Explorar demonstração')}
                <ArrowUpRight size={17} aria-hidden="true" />
              </Link>
              {token
                ? <Link href="/wallet" className="lobby-cta-quiet focus-ring">Abrir carteira</Link>
                : <Link href="/login" className="lobby-cta-quiet focus-ring">Entrar</Link>}
            </div>
          </div>
          <dl className="lobby-facts">
            <div><dt>Mesas e máquinas</dt><dd className="tabular-nums">{tables.length}</dd></div>
            <div><dt>Depósito e saque</dt><dd>Nano, taxa zero</dd></div>
            <div><dt>Sorteio</dt><dd>Semente revelada a cada rodada</dd></div>
          </dl>
        </div>
      </header>

      <section className="lobby-pulse" aria-label="Jackpot e movimento da casa">
        <JackpotPanel />
        <PulseFigures />
      </section>

      {browsing && shelf.length > 0 && (
        <section aria-labelledby="shelf-heading">
          <h2 id="shelf-heading" className="lobby-heading font-display">{favorites.length ? 'Favoritas e recentes' : 'Jogadas por último'}</h2>
          <div className="lobby-shelf">
            {shelf.map((table) => <TableTile key={table.href} table={table} compact onOpen={savePosition} />)}
          </div>
        </section>
      )}

      <section aria-labelledby="games-heading">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 id="games-heading" className="lobby-heading font-display !mb-0">Mesas e máquinas</h2>
          <label className="relative block w-full sm:w-72">
            <span className="sr-only">Buscar jogo ou mesa</span>
            <Search size={17} className="pointer-events-none absolute left-3 top-3.5 text-[#a9bcb1]" aria-hidden="true" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} type="search"
              className="focus-ring min-h-11 w-full rounded-lg border border-emerald-900 bg-[#0a1510] pl-10 pr-3 text-base"
              placeholder="Buscar jogo ou mesa" />
          </label>
        </div>
        <div className="lobby-filters" role="group" aria-label="Filtrar por tipo de jogo">
          {[{ id: 'todos' as Filter, label: 'Todos' }, ...groups].map((group) => (
            <button key={group.id} type="button" className="focus-ring" aria-pressed={filter === group.id} onClick={() => setFilter(group.id)}>
              {group.label}
              <span className="tabular-nums">{group.id === 'todos' ? tables.length : tables.filter((table) => groupOf.get(table.href) === group.id).length}</span>
            </button>
          ))}
        </div>
        {visible.length === 0 && <p role="status" className="text-[#abbeb3]">Nenhuma mesa corresponde à busca. Limpe o campo ou escolha “Todos”.</p>}
        {groups.map((group) => {
          const groupTables = visible.filter((table) => groupOf.get(table.href) === group.id);
          if (!groupTables.length) return null;
          return (
            <div key={group.id} className="lobby-group">
              {filter === 'todos' && <h3>{group.label}</h3>}
              <div className="lobby-grid">
                {groupTables.map((table) => (
                  <TableTile key={table.href} table={table} fact={payoutFact(table.game, gameOdds)} onOpen={savePosition} />
                ))}
              </div>
            </div>
          );
        })}
      </section>

      <div className="lobby-inline-panels">
        <MyStatsPanel />
        <TopWins />
        <LiveRounds limit={6} />
      </div>
    </div>
  );
}
