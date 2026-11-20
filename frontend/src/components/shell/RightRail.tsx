'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { useCasinoStore } from '../../lib/store';
import { usePulse, watchPulse } from '../../lib/pulse';
import { formatMxc } from '../../lib/format';
import { gameHref, gameLabel } from '../../lib/catalog';
import Odometer from '../fx/Odometer';

const xno = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const count = new Intl.NumberFormat('pt-BR');
const money = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const clock = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });

export function JackpotPanel() {
  const mode = useCasinoStore((s) => s.mode);
  const cents = usePulse((s) => s.jackpotCents[mode]);
  return (
    <Link href="/games/slots/red_pill" className="jackpot-panel focus-ring" aria-label={`Jackpot progressivo dos caça-níqueis: ${cents ? formatMxc(cents) : 'carregando'}`}>
      <span className="jackpot-name">Jackpot progressivo {mode === 'REAL' ? 'real' : 'demo'}</span>
      <strong>{cents ? <><Odometer value={money.format(cents / 100)} /> MXC</> : '—'}</strong>
      <span className="jackpot-note tabular-nums">
        {cents ? `≈ ${xno.format(cents / 100000)} XNO. ` : ''}Pode sair em qualquer giro pago, em qualquer máquina.
      </span>
    </Link>
  );
}

export function PulseFigures() {
  const online = usePulse((s) => s.online);
  const rounds = usePulse((s) => s.rounds24h);
  const loaded = usePulse((s) => s.loaded);
  return (
    <dl className="pulse-figures">
      <div><dd className="tabular-nums">{loaded ? count.format(online) : '—'}</dd><dt>conexões agora</dt></div>
      <div><dd className="tabular-nums">{loaded ? count.format(rounds) : '—'}</dd><dt>rodadas em 24 h</dt></div>
    </dl>
  );
}

export function MyStatsPanel() {
  const stats = usePulse((s) => s.myStats);
  if (!stats) return null;
  return (
    <section aria-labelledby="my-stats-title">
      <h2 id="my-stats-title" className="rail-heading">Seu desempenho</h2>
      <dl className="rail-table">
        <div><dt>Rodadas</dt><dd className="tabular-nums">{count.format(stats.totalRounds)}</dd></div>
        <div><dt>Rodadas com prêmio</dt><dd className="tabular-nums">{stats.winRatePercent.toLocaleString('pt-BR')}%</dd></div>
        <div><dt>Resultado líquido</dt><dd className="tabular-nums" data-sign={stats.netProfitCents < 0 ? 'minus' : 'plus'}>{formatMxc(stats.netProfitCents, true)}</dd></div>
        <div><dt>Maior prêmio</dt><dd className="tabular-nums">{formatMxc(stats.biggestWinCents)}</dd></div>
        <div><dt>Maior multiplicador</dt><dd className="tabular-nums">{stats.biggestMultiplier.toLocaleString('pt-BR')}×</dd></div>
        {stats.totalRounds > 0 && <div><dt>Mais jogado</dt><dd><Link className="focus-ring" href={gameHref(stats.favoriteGame)}>{gameLabel(stats.favoriteGame)}</Link></dd></div>}
      </dl>
    </section>
  );
}

export function TopWins() {
  const wins = usePulse((s) => s.topWins);
  if (!wins.length) return null;
  return (
    <section aria-labelledby="top-wins-title">
      <h2 id="top-wins-title" className="rail-heading">Maiores prêmios do dia</h2>
      <ol className="rail-rows">
        {wins.map((win) => (
          <li key={win.id}>
            <span className="row-main"><b>{win.username}</b><small>{gameLabel(win.gameType)}{win.mode === 'REAL' ? '' : ', demo'}</small></span>
            <span className="row-value tabular-nums" data-sign="plus">{formatMxc(win.winCents)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function LiveRounds({ limit = 8 }: { limit?: number }) {
  const feed = useCasinoStore((s) => s.liveFeed);
  return (
    <section aria-labelledby="live-title">
      <h2 id="live-title" className="rail-heading"><span className="live-dot" aria-hidden="true" /> Rodadas ao vivo</h2>
      {feed.length ? (
        <ul className="rail-rows">
          {feed.slice(0, limit).map((round) => {
            const delta = round.winCents - round.betCents;
            return (
              <li key={round.id}>
                <span className="row-main"><b>{round.username}</b><small>{gameLabel(round.gameType)} · <time dateTime={round.createdAt}>{clock.format(new Date(round.createdAt))}</time></small></span>
                <span className="row-value tabular-nums" data-sign={delta < 0 ? 'minus' : delta > 0 ? 'plus' : undefined}>{formatMxc(delta, true)}</span>
              </li>
            );
          })}
        </ul>
      ) : <p className="rail-empty">Nenhuma rodada recente. A primeira que terminar aparece aqui.</p>}
    </section>
  );
}

/** Assina o pulso da casa e as estatísticas da conta enquanto algum painel estiver na tela. */
export function usePulseSubscription() {
  const token = useCasinoStore((s) => s.token);
  const latestRound = useCasinoStore((s) => s.liveFeed.find((round) => round.username === s.user?.username)?.id);
  useEffect(() => watchPulse(), []);
  useEffect(() => {
    const timer = window.setTimeout(() => void usePulse.getState().refreshMyStats(token), latestRound ? 1500 : 0);
    return () => window.clearTimeout(timer);
  }, [token, latestRound]);
}

export default function RightRail() {
  usePulseSubscription();
  return (
    <aside className="rail rail-right" aria-label="Jackpot, desempenho e rodadas ao vivo">
      <JackpotPanel />
      <PulseFigures />
      <MyStatsPanel />
      <TopWins />
      <LiveRounds />
    </aside>
  );
}
