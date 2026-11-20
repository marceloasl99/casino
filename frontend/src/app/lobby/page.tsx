'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Search, ArrowUpRight } from 'lucide-react';
import { useCasinoStore } from '../../lib/store';
import apiRequest from '../../lib/api';
import { catalog, groups, payoutFact, type GameGroup } from '../../lib/catalog';
import { JackpotPanel, LiveRounds, MyStatsPanel, PulseFigures, TopWins } from '../../components/shell/RightRail';

type Filter = GameGroup | 'todos';

export default function LobbyPage() {
  const token = useCasinoStore((s) => s.token);
  const username = useCasinoStore((s) => s.user?.username);
  const mode = useCasinoStore((s) => s.mode);
  const gameOdds = useCasinoStore((s) => s.gameOdds);
  const realBettingEnabled = useCasinoStore((s) => s.realBettingEnabled);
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
  const filtered = catalog.filter((game) =>
    (filter === 'todos' || game.group === filter) &&
    [game.name, game.description, game.detail, ...game.variants.map((variant) => variant.name)]
      .some((name) => name.toLocaleLowerCase('pt-BR').includes(needle))
  );
  const tables = catalog.reduce((sum, game) => sum + game.variants.length, 0);

  function savePosition() {
    sessionStorage.setItem('matrix_lobby_position', JSON.stringify({ query, filter, scroll: window.scrollY }));
  }

  return (
    <div className="space-y-6">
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
              <Link className="lobby-cta focus-ring" href={resumeHref || '/games/mines/sentinel'} onClick={savePosition}>
                {resumeHref
                  ? 'Continuar rodada de Mines'
                  : isRealMode
                    ? (token ? 'Jogar Mines agora' : 'Explorar jogos')
                    : (token ? 'Jogar Mines em demo' : 'Explorar demonstração')}
                <ArrowUpRight size={17} aria-hidden="true" />
              </Link>
              {token
                ? <Link href="/wallet" className="lobby-cta-quiet focus-ring">Abrir carteira</Link>
                : <Link href="/login" className="lobby-cta-quiet focus-ring">Entrar</Link>}
            </div>
          </div>
          <dl className="lobby-facts">
            <div><dt>Mesas e máquinas</dt><dd className="tabular-nums">{tables}</dd></div>
            <div><dt>Depósito e saque</dt><dd>Nano, taxa zero</dd></div>
            <div><dt>Sorteio</dt><dd>Semente revelada a cada rodada</dd></div>
          </dl>
        </div>
      </header>

      <section className="lobby-pulse" aria-label="Jackpot e movimento da casa">
        <JackpotPanel />
        <PulseFigures />
      </section>

      <section aria-labelledby="games-heading">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 id="games-heading" className="font-display text-xl font-bold text-white">Jogos</h2>
          <label className="relative block w-full sm:w-72">
            <span className="sr-only">Buscar jogo ou variante</span>
            <Search size={17} className="pointer-events-none absolute left-3 top-3.5 text-[#a9bcb1]" aria-hidden="true" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} type="search"
              className="focus-ring min-h-11 w-full rounded-lg border border-emerald-900 bg-[#0a1510] pl-10 pr-3 text-base"
              placeholder="Buscar jogo ou variante" />
          </label>
        </div>
        <div className="lobby-filters" role="group" aria-label="Filtrar por tipo de jogo">
          {[{ id: 'todos' as Filter, label: 'Todos' }, ...groups].map((group) => (
            <button key={group.id} type="button" className="focus-ring" aria-pressed={filter === group.id} onClick={() => setFilter(group.id)}>
              {group.label}
              <span className="tabular-nums">{group.id === 'todos' ? catalog.length : catalog.filter((game) => game.group === group.id).length}</span>
            </button>
          ))}
        </div>
        {filtered.length === 0 && <p role="status" className="text-[#abbeb3]">Nenhum jogo corresponde à busca. Limpe o campo ou escolha “Todos”.</p>}
        <div className="lobby-grid">
          {filtered.map((game) => {
            const fact = payoutFact(game.id, gameOdds);
            return (
              <article key={game.id} className="lobby-game-card">
                <Link className="lobby-cover focus-ring" href={game.variants[0].href} onClick={savePosition} aria-label={`Abrir ${game.name}`}>
                  <img src={`/matrix/art/${game.id}.webp`} loading="lazy" alt="" />
                </Link>
                <div className="lobby-card-body">
                  <h3>{game.name}</h3>
                  <p>{game.description}</p>
                  <ul className="lobby-card-facts">
                    {fact && <li className="tabular-nums">{fact}</li>}
                    <li>{game.detail}</li>
                  </ul>
                  <ul className="lobby-variants" aria-label={`Variantes de ${game.name}`}>
                    {game.variants.map((variant) => (
                      <li key={variant.href}>
                        <Link className="focus-ring" href={variant.href} onClick={savePosition}>
                          <span>{variant.name}</span><ArrowUpRight size={14} aria-hidden="true" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <div className="lobby-inline-panels">
        <MyStatsPanel />
        <TopWins />
        <LiveRounds limit={6} />
      </div>
    </div>
  );
}
