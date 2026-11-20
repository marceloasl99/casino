'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import apiRequest from '../../lib/api';
import { useCasinoStore } from '../../lib/store';
import { gameLabel, tableFor } from '../../lib/catalog';
import { useI18n } from '../../lib/i18n/I18nProvider';
import ProvablyFairModal from '../../components/ui/ProvablyFairModal';
import HistorySummary from '../../components/ui/HistorySummary';

const GAME_KEYS = ['BLACKJACK', 'ROULETTE', 'SLOTS', 'MINES', 'CRASH', 'PLINKO'] as const;

interface Round {
  id: string;
  sessionId: string;
  gameType: string;
  variant: string;
  mode: string;
  betAmount: number;
  winAmount: number;
  createdAt: string;
  serverSeed: string;
  serverSeedHash: string;
  clientSeed?: string;
  roundData?: { rngVersion?: string; mineCount?: number; minePositions?: number[]; crashPoint?: number; multiplier?: number; currentMultiplier?: number; cashedOutMultiplier?: number };
}

interface Movement {
  id: string;
  eventType: string;
  mode: string;
  amountDelta: number;
  balanceAfter: number;
  createdAt: string;
}

export default function HistoryPage() {
  const token = useCasinoStore((s) => s.token);
  const { locale, t, formatMxc, formatNumber, formatDateTime } = useI18n();
  const [view, setView] = useState('rounds');
  const [mode, setMode] = useState('');
  const [game, setGame] = useState('');
  const [days, setDays] = useState('');
  const [rounds, setRounds] = useState<Round[]>([]);
  const [records, setRecords] = useState<Movement[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [request, setRequest] = useState<'loading' | 'done' | 'error'>('loading');
  const [selected, setSelected] = useState<Round | null>(null);

  const modeName = (m: string) => (m === 'REAL' ? t.common.realLong : t.common.demoLong);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('view') === 'ledger') setView('ledger');
    const initialGame = params.get('game');
    if (initialGame && (GAME_KEYS as readonly string[]).includes(initialGame)) setGame(initialGame);
  }, []);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setRequest('loading');
    const query = new URLSearchParams({ limit: '80' });
    if (mode) query.set('mode', mode);
    if (days) query.set('days', days);
    if (view === 'rounds' && game) query.set('game', game);
    const endpoint = view === 'rounds' ? '/games/history' : '/wallet/ledger';
    apiRequest(`${endpoint}?${query}`, { signal: controller.signal }, token).then((result) => {
      if (controller.signal.aborted) return;
      if (view === 'rounds') setRounds(result.rounds);
      else setRecords(result.records);
      setRequest('done');
    }).catch(() => {
      if (!controller.signal.aborted) setRequest('error');
    });
    return () => controller.abort();
  }, [token, view, game, mode, days, refresh]);

  const control = 'focus-ring mt-1 min-h-11 w-full rounded-lg border border-emerald-800 bg-[#0a1510] px-2 text-base';
  return (
    <section className="mx-auto max-w-4xl space-y-4">
      <h1 className="club-page-title font-display text-2xl font-bold text-white sm:text-3xl">{t.history.title}</h1>
      {token ? (
        <>
          <HistorySummary token={token} mode={mode} refresh={refresh} />
          <div className="flex flex-wrap gap-2">
            {[['rounds', t.history.tabRounds], ['ledger', t.history.tabLedger]].map(([value, label]) => (
              <button key={value} type="button" aria-pressed={view === value} onClick={() => setView(value)}
                className="focus-ring min-h-11 rounded-lg border border-emerald-800 px-4 font-semibold aria-pressed:bg-emerald-900 aria-pressed:text-white">{label}</button>
            ))}
            <button type="button" onClick={() => setRefresh((value) => value + 1)} className="focus-ring min-h-11 rounded-lg px-3 text-sm text-[#7afaa1]">{t.common.refresh}</button>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm">{t.history.filterMode}
              <select className={control} value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="">{t.common.all}</option><option value="DEMO">{t.common.demoLong}</option><option value="REAL">{t.common.realLong}</option>
              </select>
            </label>
            {view === 'rounds' && <label className="text-sm">{t.history.filterGame}
              <select className={control} value={game} onChange={(e) => setGame(e.target.value)}>
                <option value="">{t.common.all}</option>
                {GAME_KEYS.map((key) => <option key={key} value={key}>{gameLabel(key, locale)}</option>)}
              </select>
            </label>}
            <label className="text-sm">{t.history.filterPeriod}
              <select className={control} value={days} onChange={(e) => setDays(e.target.value)}>
                <option value="">{t.history.periodAny}</option><option value="7">{t.history.period7}</option><option value="30">{t.history.period30}</option>
              </select>
            </label>
          </div>
          {request === 'loading' && <p role="status">{t.common.loading}</p>}
          {request === 'error' && <p role="alert" className="text-rose-300">{t.history.loadError}</p>}
          {request === 'done' && view === 'rounds' && (
            <div className="space-y-2">
              {rounds.length === 0 && <p role="status">{mode || game || days ? t.history.noRoundsFiltered : t.history.noRoundsYet}</p>}
              {rounds.map((round) => (
                <details key={round.id} className="rounded-xl border border-emerald-900 bg-[#0a1510]">
                  <summary className="focus-ring cursor-pointer rounded-xl p-3 text-sm">
                    <span className="ml-2 inline-flex min-h-8 max-w-full flex-wrap items-center gap-x-3">
                      <strong>{gameLabel(round.gameType, locale)}</strong>
                      <span className="text-[#abbeb3]">{formatDateTime(round.createdAt)} · {modeName(round.mode)}</span>
                      <span className="font-semibold tabular-nums">{formatMxc(round.winAmount - round.betAmount, true)}</span>
                    </span>
                  </summary>
                  <div className="space-y-2 border-t border-emerald-900 px-4 py-3 text-sm text-[#abbeb3]">
                    <p>{t.common.bet} {formatMxc(round.betAmount)} · {t.common.totalReturn} {formatMxc(round.winAmount)}</p>
                    <p>{tableFor(round.gameType.toLowerCase(), round.variant, locale)?.name ?? `${t.history.variantFallback} ${round.variant}`} · {t.history.completed}</p>
                    {typeof round.roundData?.multiplier === 'number' && <p>{t.history.multiplier} {formatNumber(round.roundData.multiplier)}×</p>}
                    {typeof round.roundData?.cashedOutMultiplier === 'number' && <p>{t.history.cashedOutAt} {formatNumber(round.roundData.cashedOutMultiplier)}×</p>}
                    <p className="break-all">ID {round.sessionId}</p>
                    {round.serverSeed && <button type="button" onClick={() => setSelected(round)} className="focus-ring min-h-11 font-semibold text-[#7afaa1]">{t.common.roundData}</button>}
                  </div>
                </details>
              ))}
            </div>
          )}
          {request === 'done' && view === 'ledger' && (
            <div className="space-y-2">
              {records.length === 0 && <p role="status">{mode || days ? t.history.noLedgerFiltered : t.history.noLedgerYet}</p>}
              {records.map((record) => (
                <article key={record.id} className="space-y-1 rounded-xl border border-emerald-900 bg-[#0a1510] p-3 text-sm">
                  <div className="flex flex-wrap justify-between gap-x-3"><strong>{t.history.events[record.eventType] || record.eventType}</strong><span className="tabular-nums">{formatMxc(Number(record.amountDelta), true)}</span></div>
                  <p className="text-[#abbeb3]">{formatDateTime(record.createdAt)} · {modeName(record.mode)} · {t.history.balanceAfter} {formatMxc(Number(record.balanceAfter))}</p>
                </article>
              ))}
            </div>
          )}
        </>
      ) : <Link href="/login?next=/history" className="focus-ring inline-flex min-h-11 items-center font-semibold text-[#7afaa1]">{t.history.signInPrompt}</Link>}

      <ProvablyFairModal isOpen={!!selected} onClose={() => setSelected(null)} serverSeed={selected?.serverSeed}
        serverSeedHash={selected?.serverSeedHash} clientSeedOverride={selected?.clientSeed}
        roundData={selected?.roundData}
        roundSummary={selected ? `${gameLabel(selected.gameType, locale)} · ${t.history.roundPrefix} ${selected.sessionId}` : undefined} />
    </section>
  );
}
