'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import apiRequest from '../../lib/api';
import { formatMxc } from '../../lib/format';
import { useCasinoStore } from '../../lib/store';
import { tableFor } from '../../lib/catalog';
import ProvablyFairModal from '../../components/ui/ProvablyFairModal';
import HistorySummary from '../../components/ui/HistorySummary';

const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const games: Record<string, string> = {
  BLACKJACK: 'Blackjack', ROULETTE: 'Roleta', SLOTS: 'Caça-níqueis', MINES: 'Mines', CRASH: 'Crash', PLINKO: 'Plinko',
};
const events: Record<string, string> = {
  DEMO_INITIAL_GRANT: 'Créditos iniciais', DEMO_DAILY_REFILL: 'Recarga demo', GAME_STAKE: 'Aposta',
  GAME_RESULT: 'Retorno de rodada', DEPOSIT_CRYPTO: 'Depósito', WITHDRAW_CRYPTO: 'Saque',
  ADMIN_TEST_ADJUSTMENT: 'Ajuste administrativo',
};
const modeName = (mode: string) => mode === 'REAL' ? 'Real' : 'Demonstração';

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
  const [view, setView] = useState('rounds');
  const [mode, setMode] = useState('');
  const [game, setGame] = useState('');
  const [days, setDays] = useState('');
  const [rounds, setRounds] = useState<Round[]>([]);
  const [records, setRecords] = useState<Movement[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [request, setRequest] = useState<'loading' | 'done' | 'error'>('loading');
  const [selected, setSelected] = useState<Round | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('view') === 'ledger') setView('ledger');
    const initialGame = params.get('game');
    if (initialGame && Object.hasOwn(games, initialGame)) setGame(initialGame);
  }, []);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setRequest('loading');
    // Filtro vazio não vai na consulta: "Todos" é a ausência do parâmetro.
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
      <h1 className="club-page-title font-display text-2xl font-bold text-white sm:text-3xl">Histórico</h1>
      {token ? (
        <>
          <HistorySummary token={token} mode={mode} refresh={refresh} />
          <div className="flex flex-wrap gap-2">
            {[['rounds', 'Rodadas'], ['ledger', 'Extrato']].map(([value, label]) => (
              <button key={value} type="button" aria-pressed={view === value} onClick={() => setView(value)}
                className="focus-ring min-h-11 rounded-lg border border-emerald-800 px-4 font-semibold aria-pressed:bg-emerald-900 aria-pressed:text-white">{label}</button>
            ))}
            <button type="button" onClick={() => setRefresh((value) => value + 1)} className="focus-ring min-h-11 rounded-lg px-3 text-sm text-[#7afaa1]">Atualizar</button>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm">Modo
              <select className={control} value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="">Todos</option><option value="DEMO">Demonstração</option><option value="REAL">Real</option>
              </select>
            </label>
            {view === 'rounds' && <label className="text-sm">Jogo
              <select className={control} value={game} onChange={(e) => setGame(e.target.value)}>
                <option value="">Todos</option>
                {Object.entries(games).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>}
            <label className="text-sm">Período
              <select className={control} value={days} onChange={(e) => setDays(e.target.value)}>
                <option value="">Qualquer data</option><option value="7">Últimos 7 dias</option><option value="30">Últimos 30 dias</option>
              </select>
            </label>
          </div>
          {request === 'loading' && <p role="status">Carregando…</p>}
          {request === 'error' && <p role="alert" className="text-rose-300">Não foi possível carregar o histórico. Use Atualizar para tentar novamente.</p>}
          {request === 'done' && view === 'rounds' && (
            <div className="space-y-2">
              {rounds.length === 0 && <p role="status">{mode || game || days ? 'Nenhuma rodada corresponde aos filtros.' : 'Você ainda não concluiu nenhuma rodada.'}</p>}
              {rounds.map((round) => (
                <details key={round.id} className="rounded-xl border border-emerald-900 bg-[#0a1510]">
                  <summary className="focus-ring cursor-pointer rounded-xl p-3 text-sm">
                    <span className="ml-2 inline-flex min-h-8 max-w-full flex-wrap items-center gap-x-3">
                      <strong>{games[round.gameType] || round.gameType}</strong>
                      <span className="text-[#abbeb3]">{date.format(new Date(round.createdAt))} · {modeName(round.mode)}</span>
                      <span className="font-semibold tabular-nums">{formatMxc(round.winAmount - round.betAmount, true)}</span>
                    </span>
                  </summary>
                  <div className="space-y-2 border-t border-emerald-900 px-4 py-3 text-sm text-[#abbeb3]">
                    <p>Aposta {formatMxc(round.betAmount)} · Retorno total {formatMxc(round.winAmount)}</p>
                    <p>{tableFor(round.gameType.toLowerCase(), round.variant)?.name ?? `Variante ${round.variant}`} · Rodada concluída</p>
                    {typeof round.roundData?.multiplier === 'number' && <p>Multiplicador {round.roundData.multiplier.toLocaleString('pt-BR')}×</p>}
                    {typeof round.roundData?.cashedOutMultiplier === 'number' && <p>Retirada a {round.roundData.cashedOutMultiplier.toLocaleString('pt-BR')}×</p>}
                    <p className="break-all">ID {round.sessionId}</p>
                    {round.serverSeed && <button type="button" onClick={() => setSelected(round)} className="focus-ring min-h-11 font-semibold text-[#7afaa1]">Ver dados da rodada</button>}
                  </div>
                </details>
              ))}
            </div>
          )}
          {request === 'done' && view === 'ledger' && (
            <div className="space-y-2">
              {records.length === 0 && <p role="status">{mode || days ? 'Nenhum lançamento corresponde aos filtros.' : 'Seu extrato ainda está vazio.'}</p>}
              {records.map((record) => (
                <article key={record.id} className="space-y-1 rounded-xl border border-emerald-900 bg-[#0a1510] p-3 text-sm">
                  <div className="flex flex-wrap justify-between gap-x-3"><strong>{events[record.eventType] || record.eventType}</strong><span className="tabular-nums">{formatMxc(Number(record.amountDelta), true)}</span></div>
                  <p className="text-[#abbeb3]">{date.format(new Date(record.createdAt))} · {modeName(record.mode)} · Saldo {formatMxc(Number(record.balanceAfter))}</p>
                </article>
              ))}
            </div>
          )}
        </>
      ) : <Link href="/login?next=/history" className="focus-ring inline-flex min-h-11 items-center font-semibold text-[#7afaa1]">Entre para consultar seu histórico</Link>}

      <ProvablyFairModal isOpen={!!selected} onClose={() => setSelected(null)} serverSeed={selected?.serverSeed}
        serverSeedHash={selected?.serverSeedHash} clientSeedOverride={selected?.clientSeed}
        roundData={selected?.roundData}
        roundSummary={selected ? `${games[selected.gameType] || selected.gameType} · Rodada ${selected.sessionId}` : undefined} />
    </section>
  );
}
