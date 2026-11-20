'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import apiRequest from '../../lib/api';
import { formatMxc } from '../../lib/format';
import { gameLabel, tableFor } from '../../lib/catalog';
import { useCasinoStore } from '../../lib/store';

interface Entry {
  id: string;
  username: string;
  gameType: string;
  variant: string;
  betCents: number;
  winCents: number;
  multiplier: number;
  createdAt: string;
}

interface Leaderboard {
  period: string;
  mode: string;
  topWins: Entry[];
  topMultipliers: Entry[];
  mostActive: { username: string; rounds: number; wageredCents: number }[];
}

const periods = [
  { id: '24h', label: '24 horas' },
  { id: '7d', label: '7 dias' },
  { id: '30d', label: '30 dias' },
];
const count = new Intl.NumberFormat('pt-BR');
const tableName = (entry: Entry) => tableFor(entry.gameType.toLowerCase(), entry.variant)?.name ?? gameLabel(entry.gameType);

function Board({ title, empty, children }: { title: string; empty: boolean; children: React.ReactNode }) {
  return (
    <section className="ranking-board" aria-label={title}>
      <h2>{title}</h2>
      {empty ? <p className="viz-empty">Ninguém pontuou aqui neste período.</p> : <ol>{children}</ol>}
    </section>
  );
}

export default function RankingPage() {
  const me = useCasinoStore((s) => s.user?.username);
  const storeMode = useCasinoStore((s) => s.mode);
  const realBetting = useCasinoStore((s) => s.realBettingEnabled);
  const [period, setPeriod] = useState('7d');
  const [mode, setMode] = useState<'DEMO' | 'REAL' | null>(null);
  const [board, setBoard] = useState<Leaderboard | null>(null);
  const [request, setRequest] = useState<'loading' | 'done' | 'error'>('loading');
  const [refresh, setRefresh] = useState(0);
  const activeMode = mode ?? storeMode;

  useEffect(() => {
    const controller = new AbortController();
    setRequest('loading');
    apiRequest<Leaderboard>(`/games/leaderboard?period=${period}&mode=${activeMode}`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) { setBoard(result); setRequest('done'); } })
      .catch(() => { if (!controller.signal.aborted) setRequest('error'); });
    return () => controller.abort();
  }, [period, activeMode, refresh]);

  const nothing = board && !board.topWins.length && !board.mostActive.length;

  return (
    <section className="mx-auto max-w-6xl space-y-5">
      <header className="club-page-title">
        <h1 className="font-display text-2xl font-bold text-white sm:text-3xl">Ranking</h1>
        <p className="mt-1 max-w-xl text-sm text-[#c5d3ca]">Os maiores prêmios, os melhores multiplicadores e quem mais jogou no período.</p>
      </header>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="segmented" role="group" aria-label="Período">
          {periods.map((item) => (
            <button key={item.id} type="button" className="focus-ring" aria-pressed={period === item.id} onClick={() => setPeriod(item.id)}>{item.label}</button>
          ))}
        </div>
        {realBetting && (
          <div className="segmented" role="group" aria-label="Saldo">
            {([['REAL', 'Real'], ['DEMO', 'Demonstração']] as const).map(([value, label]) => (
              <button key={value} type="button" className="focus-ring" aria-pressed={activeMode === value} onClick={() => setMode(value)}>{label}</button>
            ))}
          </div>
        )}
        <button type="button" onClick={() => setRefresh((value) => value + 1)} className="focus-ring min-h-11 rounded-lg px-2 text-sm text-[#7afaa1]">Atualizar</button>
      </div>

      {request === 'error' && <p role="alert" className="text-rose-300">Não foi possível carregar o ranking. Use Atualizar para tentar de novo.</p>}
      {request === 'loading' && !board && <p role="status">Carregando ranking…</p>}
      {nothing && (
        <p className="viz-empty">
          Nenhuma rodada {activeMode === 'REAL' ? 'com saldo real' : 'em demonstração'} neste período. <Link href="/lobby" className="font-semibold text-[#7afaa1] underline underline-offset-4">Abra o lobby</Link> e seja o primeiro da lista.
        </p>
      )}

      {board && !nothing && (
        <div className="ranking-grid" aria-busy={request === 'loading'}>
          <Board title="Maiores prêmios" empty={!board.topWins.length}>
            {board.topWins.map((entry) => (
              <li key={entry.id} data-me={entry.username === me || undefined}>
                <span className="ranking-who"><b>{entry.username}</b><small>{tableName(entry)} · aposta de {formatMxc(entry.betCents)}</small></span>
                <span className="ranking-value tabular-nums">{formatMxc(entry.winCents)}</span>
              </li>
            ))}
          </Board>
          <Board title="Maiores multiplicadores" empty={!board.topMultipliers.length}>
            {board.topMultipliers.map((entry) => (
              <li key={entry.id} data-me={entry.username === me || undefined}>
                <span className="ranking-who"><b>{entry.username}</b><small>{tableName(entry)} · prêmio de {formatMxc(entry.winCents)}</small></span>
                <span className="ranking-value tabular-nums">{entry.multiplier.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}×</span>
              </li>
            ))}
          </Board>
          <Board title="Mais rodadas" empty={!board.mostActive.length}>
            {board.mostActive.map((entry) => (
              <li key={entry.username} data-me={entry.username === me || undefined}>
                <span className="ranking-who"><b>{entry.username}</b><small>{formatMxc(entry.wageredCents)} apostados</small></span>
                <span className="ranking-value tabular-nums">{count.format(entry.rounds)}</span>
              </li>
            ))}
          </Board>
        </div>
      )}
    </section>
  );
}
