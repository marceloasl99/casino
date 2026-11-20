'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { useCasinoStore } from '../../lib/store';
import { usePulse, watchPulse } from '../../lib/pulse';
import { gameHref, gameLabel } from '../../lib/catalog';
import { useI18n } from '../../lib/i18n/I18nProvider';
import Odometer from '../fx/Odometer';

export function JackpotPanel() {
  const mode = useCasinoStore((s) => s.mode);
  const cents = usePulse((s) => s.jackpotCents[mode]);
  const { t, formatMxc, formatNumber } = useI18n();
  return (
    <Link href="/games/slots/red_pill" className="jackpot-panel focus-ring"
      aria-label={`${t.shell.jackpotAria}: ${cents ? formatMxc(cents) : t.common.loading}`}>
      <span className="jackpot-name">{mode === 'REAL' ? t.shell.jackpotHeadingReal : t.shell.jackpotHeadingDemo}</span>
      <strong>{cents ? <><Odometer value={formatNumber(cents / 100, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} /> MXC</> : '—'}</strong>
      <span className="jackpot-note tabular-nums">
        {cents ? `≈ ${formatNumber(cents / 100000, { minimumFractionDigits: 3, maximumFractionDigits: 3 })} XNO. ` : ''}
        {t.shell.jackpotNote}
      </span>
    </Link>
  );
}

export function PulseFigures() {
  const online = usePulse((s) => s.online);
  const rounds = usePulse((s) => s.rounds24h);
  const loaded = usePulse((s) => s.loaded);
  const { t, formatNumber } = useI18n();
  return (
    <dl className="pulse-figures">
      <div><dd className="tabular-nums">{loaded ? formatNumber(online) : '—'}</dd><dt>{t.shell.connectionsNow}</dt></div>
      <div><dd className="tabular-nums">{loaded ? formatNumber(rounds) : '—'}</dd><dt>{t.shell.rounds24h}</dt></div>
    </dl>
  );
}

export function MyStatsPanel() {
  const stats = usePulse((s) => s.myStats);
  const { locale, t, formatMxc, formatNumber } = useI18n();
  if (!stats) return null;
  return (
    <section aria-labelledby="my-stats-title">
      <h2 id="my-stats-title" className="rail-heading">{t.shell.myStatsHeading}</h2>
      <dl className="rail-table">
        <div><dt>{t.shell.statRounds}</dt><dd className="tabular-nums">{formatNumber(stats.totalRounds)}</dd></div>
        <div><dt>{t.shell.statWinRate}</dt><dd className="tabular-nums">{formatNumber(stats.winRatePercent)}%</dd></div>
        <div><dt>{t.shell.statNet}</dt><dd className="tabular-nums" data-sign={stats.netProfitCents < 0 ? 'minus' : 'plus'}>{formatMxc(stats.netProfitCents, true)}</dd></div>
        <div><dt>{t.shell.statBiggestWin}</dt><dd className="tabular-nums">{formatMxc(stats.biggestWinCents)}</dd></div>
        <div><dt>{t.shell.statBestMult}</dt><dd className="tabular-nums">{formatNumber(stats.biggestMultiplier)}×</dd></div>
        {stats.totalRounds > 0 && <div><dt>{t.shell.statFavorite}</dt><dd><Link className="focus-ring" href={gameHref(stats.favoriteGame)}>{gameLabel(stats.favoriteGame, locale)}</Link></dd></div>}
      </dl>
    </section>
  );
}

export function TopWins() {
  const wins = usePulse((s) => s.topWins);
  const { locale, t, formatMxc } = useI18n();
  if (!wins.length) return null;
  return (
    <section aria-labelledby="top-wins-title">
      <h2 id="top-wins-title" className="rail-heading">{t.shell.topWinsHeading}</h2>
      <ol className="rail-rows">
        {wins.map((win) => (
          <li key={win.id}>
            <span className="row-main"><b>{win.username}</b><small>{gameLabel(win.gameType, locale)}{win.mode === 'REAL' ? '' : t.shell.demoSuffix}</small></span>
            <span className="row-value tabular-nums" data-sign="plus">{formatMxc(win.winCents)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function LiveRounds({ limit = 8 }: { limit?: number }) {
  const feed = useCasinoStore((s) => s.liveFeed);
  const { locale, t, formatMxc, formatTime } = useI18n();
  return (
    <section aria-labelledby="live-title">
      <h2 id="live-title" className="rail-heading"><span className="live-dot" aria-hidden="true" /> {t.shell.liveHeading}</h2>
      {feed.length ? (
        <ul className="rail-rows">
          {feed.slice(0, limit).map((round) => {
            const delta = round.winCents - round.betCents;
            return (
              <li key={round.id}>
                <span className="row-main"><b>{round.username}</b><small>{gameLabel(round.gameType, locale)} · <time dateTime={round.createdAt}>{formatTime(round.createdAt)}</time></small></span>
                <span className="row-value tabular-nums" data-sign={delta < 0 ? 'minus' : delta > 0 ? 'plus' : undefined}>{formatMxc(delta, true)}</span>
              </li>
            );
          })}
        </ul>
      ) : <p className="rail-empty">{t.shell.liveEmpty}</p>}
    </section>
  );
}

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
  const { t } = useI18n();
  usePulseSubscription();
  return (
    <aside className="rail rail-right" aria-label={t.shell.rightRailAria}>
      <JackpotPanel />
      <PulseFigures />
      <MyStatsPanel />
      <TopWins />
      <LiveRounds />
    </aside>
  );
}
