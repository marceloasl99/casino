'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Search, ArrowUpRight } from 'lucide-react';
import { useCasinoStore } from '../../lib/store';
import apiRequest from '../../lib/api';
import { formatMxc } from '../../lib/format';

const games = [
  { name: "Mines", description: "Abra casas seguras e retire o saldo da rodada antes de encontrar uma mina.", art: "mines", variants: [
    { name: "Matrix Mines (ICE Breaker)", href: "/games/mines/sentinel" },
    { name: "Sentinel High-Risk Mines", href: "/games/mines/highrisk" },
  ] },
  { name: "Blackjack", description: "Aproxime sua mão de 21 sem ultrapassar esse total.", art: "blackjack", variants: [
    { name: "Classic Cyber-21", href: "/games/blackjack/classic" },
    { name: "Multi-Hand Matrix", href: "/games/blackjack/multihand" },
    { name: "Neo's Surrender", href: "/games/blackjack/surrender" },
  ] },
  { name: "Roleta", description: "Escolha números ou grupos e acompanhe a bola na roda.", art: "roulette", variants: [
    { name: "Zion European Roulette", href: "/games/roulette/european" },
    { name: "Agent American Roulette", href: "/games/roulette/american" },
    { name: "Trinity Speed Roulette", href: "/games/roulette/speed" },
  ] },
  { name: "Caça-níqueis", description: "Gire os rolos e consulte as combinações da máquina.", art: "slots", variants: [
    { name: "Red Pill / Blue Pill", href: "/games/slots/red_pill" },
    { name: "Matrix Code Stream", href: "/games/slots/matrix_code" },
    { name: "The Oracle", href: "/games/slots/oracle" },
    { name: "Morpheus MegaWays", href: "/games/slots/morpheus" },
    { name: "Cyber Fruits", href: "/games/slots/cyber_fruits" },
    { name: "Neon Vault", href: "/games/slots/neon_vault" },
  ] },
  { name: "Crash", description: "Retire a aposta enquanto o multiplicador está subindo.", art: "crash", variants: [
    { name: "Bullet Time Crash", href: "/games/crash/bullet_time" },
  ] },
  { name: "Plinko", description: "Escolha o risco e lance a peça em direção à faixa de multiplicadores.", art: "plinko", variants: [
    { name: "Katakana Plinko (Cascade)", href: "/games/plinko/12_medium" },
  ] },
];

export default function LobbyPage() {
  const token = useCasinoStore((s) => s.token);
  const liveFeed = useCasinoStore((s) => s.liveFeed);
  const mode = useCasinoStore((s) => s.mode);
  const realBettingEnabled = useCasinoStore((s) => s.realBettingEnabled);
  const isRealMode = realBettingEnabled || mode === 'REAL';
  const [stats, setStats] = useState<{ totalRounds: number; netProfitCents: number } | null>(null);
  const [query, setQuery] = useState('');
  const [resumeHref, setResumeHref] = useState<string | null>(null);

  useEffect(() => {
    const saved = sessionStorage.getItem('matrix_lobby_position');
    if (saved) {
      sessionStorage.removeItem('matrix_lobby_position');
      try {
        const position = JSON.parse(saved) as { query: string; scroll: number };
        if (typeof position.query === 'string' && Number.isFinite(position.scroll)) {
          setQuery(position.query);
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
      setStats(null);
      return;
    }
    let current = true;
    apiRequest(`/games/mines/current?mode=${mode}`, {}, token).then(({ session }) => {
      if (current && session) setResumeHref(`/games/mines/${encodeURIComponent(session.variant)}`);
    }).catch(() => {});
    apiRequest('/games/stats/me', {}, token).then((result) => {
      if (current) setStats(result.stats);
    }).catch(() => {});
    return () => { current = false; };
  }, [token, mode]);

  const filtered = games.filter((game) =>
    [game.name, game.description, ...game.variants.map((variant) => variant.name)]
      .some((name) => name.toLocaleLowerCase('pt-BR').includes(query.trim().toLocaleLowerCase('pt-BR')))
  );

  function savePosition() {
    sessionStorage.setItem('matrix_lobby_position', JSON.stringify({ query, scroll: window.scrollY }));
  }

  return (
    <div className="space-y-7">
      <header className="lobby-mast">
        <div className="lobby-mast-inner">
          <div className="lobby-mast-copy">
            <p className="mb-3 text-sm font-medium text-[#9be4b3]">
              {isRealMode ? 'Cassino Crypto · Nano (XNO)' : 'Cassino em demonstração'}
            </p>
            <h1 className="lobby-title font-display">xCyber MatriX <span>Casino</span></h1>
            <p className="mt-4 max-w-md text-base leading-relaxed text-[#abbeb3]">
              {isRealMode
                ? 'Deposite e saque Nano (XNO) com taxa zero. Jogue seis jogos com saldo real em MXC e verificação criptográfica.'
                : 'Explore seis jogos com créditos virtuais. Crie uma conta para jogar, guardar seu saldo e consultar suas rodadas.'}
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link className="focus-ring inline-flex min-h-12 items-center gap-2 rounded-lg bg-[#00ff41] px-4 font-bold text-[#04120a]"
                href={resumeHref || '/games/mines/sentinel'} onClick={savePosition}>
                {resumeHref
                  ? 'Continuar rodada de Mines'
                  : isRealMode
                    ? (token ? 'Jogar Mines agora' : 'Explorar jogos')
                    : (token ? 'Jogar Mines em demo' : 'Explorar demonstração')}
                <ArrowUpRight size={17} aria-hidden="true" />
              </Link>
              {!token && <Link href="/login" className="focus-ring inline-flex min-h-12 items-center rounded-lg border border-emerald-700 px-4 font-semibold">Entrar</Link>}
            </div>
          </div>

        </div>
      </header>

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
        {filtered.length === 0 && <p role="status" className="text-[#abbeb3]">Nenhum jogo corresponde à busca.</p>}
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map(({ name, description, art, variants }) => (
            <article key={name} className="lobby-game-card min-w-0 self-start rounded-xl border border-emerald-900 bg-[#0a1510] p-4">
              <Link className="lobby-cover focus-ring" href={variants[0].href} onClick={savePosition} aria-label={`Abrir ${name}`}><img src={`/matrix/art/${art}.webp`} loading="lazy" alt="" /></Link>
              <div className="mb-2 flex items-center gap-3">
                
                <h3 className="text-lg font-bold text-white">{name}</h3>
              </div>
              <p className="mb-2 text-sm leading-relaxed text-[#abbeb3]">{description}</p>
              {variants.length === 1 ? (
                <Link href={variants[0].href} onClick={savePosition} className="focus-ring inline-flex min-h-11 items-center gap-1 font-semibold text-[#7afaa1]">Abrir {name} <ArrowUpRight size={15} aria-hidden="true" /></Link>
              ) : (
                <details open={query.trim() ? true : undefined}>
                  <summary className="focus-ring flex min-h-11 cursor-pointer items-center font-semibold text-[#7afaa1]">Ver variantes de {name} ({variants.length})</summary>
                  <ul className="border-t border-emerald-900 pt-1">
                    {variants.map((variant) => (
                      <li key={variant.href}><Link className="focus-ring flex min-h-11 items-center text-sm hover:text-[#7afaa1]" href={variant.href} onClick={savePosition}>{variant.name}</Link></li>
                    ))}
                  </ul>
                </details>
              )}
            </article>
          ))}
        </div>
      </section>

      {stats && (
        <section className="rounded-xl border border-emerald-900 bg-[#0a1510] px-4 py-3" aria-label="Resumo pessoal">
          <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm text-[#abbeb3]">
            <p><strong className="text-white">{stats.totalRounds}</strong> rodadas concluídas</p>
            <p>Resultado líquido <strong className="text-white">{formatMxc(stats.netProfitCents, true)}</strong></p>
          </div>
        </section>
      )}
      <details className="rounded-xl border border-emerald-900 bg-[#0a1510] px-4">
        <summary className="focus-ring flex min-h-11 cursor-pointer items-center text-sm font-semibold">Rodadas públicas recentes</summary>
        {liveFeed.length ? <ul className="space-y-2 border-t border-emerald-900 py-3 text-sm text-[#abbeb3]">
          {liveFeed.slice(0, 5).map((round) => (
            <li key={round.id} className="flex flex-wrap justify-between gap-x-3">
              <span className="break-all">{round.username} · {round.gameType}</span>
              <span>{formatMxc(round.winCents - round.betCents, true)}</span>
            </li>
          ))}
        </ul> : <p className="pb-3 text-sm text-[#abbeb3]">Nenhuma rodada recente.</p>}
      </details>
    </div>
  );
}
