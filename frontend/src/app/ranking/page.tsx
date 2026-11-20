'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import apiRequest from '../../lib/api';
import { gameLabel, tableFor } from '../../lib/catalog';
import { useCasinoStore } from '../../lib/store';
import { useI18n } from '../../lib/i18n/I18nProvider';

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

function Board({ title, emptyText, empty, children }: { title: string; emptyText: string; empty: boolean; children: React.ReactNode }) {
  return (
    <section className="ranking-board" aria-label={title}>
      <h2>{title}</h2>
      {empty ? <p className="viz-empty">{emptyText}</p> : <ol>{children}</ol>}
    </section>
  );
}

export default function RankingPage() {
  const { locale, t, formatMxc, formatNumber } = useI18n();
  const me = useCasinoStore((s) => s.user?.username);
  const storeMode = useCasinoStore((s) => s.mode);
  const realBetting = useCasinoStore((s) => s.realBettingEnabled);
  const [period, setPeriod] = useState('7d');
  const [mode, setMode] = useState<'DEMO' | 'REAL' | null>(null);
  const [board, setBoard] = useState<Leaderboard | null>(null);
  const [request, setRequest] = useState<'loading' | 'done' | 'error'>('loading');
  const [refresh, setRefresh] = useState(0);
  const activeMode = mode ?? storeMode;

  const periods = [
    { id: '24h', label: t.ranking.period24h },
    { id: '7d', label: t.ranking.period7d },
    { id: '30d', label: t.ranking.period30d },
  ];

  const tableName = (entry: Entry) =>
    tableFor(entry.gameType.toLowerCase(), entry.variant, locale)?.name ?? gameLabel(entry.gameType, locale);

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
        <h1 className="font-display text-2xl font-bold text-white sm:text-3xl">{t.ranking.title}</h1>
        <p className="mt-1 max-w-xl text-sm text-[#c5d3ca]">{t.ranking.subtitle}</p>
      </header>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="segmented" role="group" aria-label={t.ranking.periodAria}>
          {periods.map((item) => (
            <button key={item.id} type="button" className="focus-ring" aria-pressed={period === item.id} onClick={() => setPeriod(item.id)}>{item.label}</button>
          ))}
        </div>
        {realBetting && (
          <div className="segmented" role="group" aria-label={t.ranking.modeAria}>
            {([['REAL', t.common.realLong], ['DEMO', t.common.demoLong]] as const).map(([value, label]) => (
              <button key={value} type="button" className="focus-ring" aria-pressed={activeMode === value} onClick={() => setMode(value)}>{label}</button>
            ))}
          </div>
        )}
        <button type="button" onClick={() => setRefresh((value) => value + 1)} className="focus-ring min-h-11 rounded-lg px-2 text-sm text-[#7afaa1]">{t.common.refresh}</button>
      </div>

      {request === 'error' && <p role="alert" className="text-rose-300">{t.ranking.loadError}</p>}
      {request === 'loading' && !board && <p role="status">{t.ranking.loading}</p>}
      {nothing && (
        <p className="viz-empty">
          {activeMode === 'REAL' ? t.ranking.emptyReal : t.ranking.emptyDemo}{' '}
          <Link href="/lobby" className="font-semibold text-[#7afaa1] underline underline-offset-4">{t.ranking.openLobby}</Link> {t.ranking.beFirst}
        </p>
      )}

      {board && !nothing && (
        <div className="ranking-grid" aria-busy={request === 'loading'}>
          <Board title={t.ranking.topWinsTitle} emptyText={t.ranking.boardEmpty} empty={!board.topWins.length}>
            {board.topWins.map((entry) => (
              <li key={entry.id} data-me={entry.username === me || undefined}>
                <span className="ranking-who"><b>{entry.username}</b><small>{tableName(entry)} · {t.ranking.betOf} {formatMxc(entry.betCents)}</small></span>
                <span className="ranking-value tabular-nums">{formatMxc(entry.winCents)}</span>
              </li>
            ))}
          </Board>
          <Board title={t.ranking.topMultTitle} emptyText={t.ranking.boardEmpty} empty={!board.topMultipliers.length}>
            {board.topMultipliers.map((entry) => (
              <li key={entry.id} data-me={entry.username === me || undefined}>
                <span className="ranking-who"><b>{entry.username}</b><small>{tableName(entry)} · {t.ranking.prizeOf} {formatMxc(entry.winCents)}</small></span>
                <span className="ranking-value tabular-nums">{formatNumber(entry.multiplier, { maximumFractionDigits: 2 })}×</span>
              </li>
            ))}
          </Board>
          <Board title={t.ranking.mostActiveTitle} emptyText={t.ranking.boardEmpty} empty={!board.mostActive.length}>
            {board.mostActive.map((entry) => (
              <li key={entry.username} data-me={entry.username === me || undefined}>
                <span className="ranking-who"><b>{entry.username}</b><small>{formatMxc(entry.wageredCents)} {t.ranking.wageredSuffix}</small></span>
                <span className="ranking-value tabular-nums">{formatNumber(entry.rounds)}</span>
              </li>
            ))}
          </Board>
        </div>
      )}
    </section>
  );
}
