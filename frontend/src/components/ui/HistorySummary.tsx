'use client';

import { useEffect, useState } from 'react';
import apiRequest from '../../lib/api';
import { gameLabel } from '../../lib/catalog';
import type { MyStats } from '../../lib/pulse';
import { useI18n } from '../../lib/i18n/I18nProvider';
import DailyNetChart, { type DailyPoint } from '../fx/DailyNetChart';

interface GameRow {
  gameType: string;
  rounds: number;
  wins: number;
  wageredCents: number;
  wonCents: number;
}

interface Summary {
  stats: MyStats;
  byGame: GameRow[];
  daily: DailyPoint[];
}

export default function HistorySummary({ token, mode, refresh }: { token: string; mode: string; refresh: number }) {
  const { locale, t, formatMxc, formatNumber } = useI18n();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    apiRequest<Summary>(`/games/stats/me${mode ? `?mode=${mode}` : ''}`, { signal: controller.signal }, token)
      .then((result) => { if (!controller.signal.aborted) setSummary(result); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [token, mode, refresh]);

  if (failed) return <p role="alert" className="text-sm text-rose-300">{t.history.summaryLoadError}</p>;
  if (!summary) return <div className="history-summary" aria-busy="true"><p className="viz-empty">{t.history.summaryCalculating}</p></div>;

  const { stats, byGame, daily } = summary;
  const mostRounds = Math.max(1, ...byGame.map((game) => game.rounds));
  const net = stats.netProfitCents;

  return (
    <section className="history-summary" aria-labelledby="summary-title">
      <h2 id="summary-title" className="sr-only">{t.history.summarySrTitle}</h2>
      <dl className="stat-row">
        <div><dt>{t.shell.statRounds}</dt><dd className="tabular-nums">{formatNumber(stats.totalRounds)}</dd><small>{formatNumber(stats.winRatePercent)}{t.history.summaryWinRateSuffix}</small></div>
        <div><dt>{t.history.summaryWagered}</dt><dd className="tabular-nums">{formatMxc(stats.totalWageredCents)}</dd><small>{t.history.summaryReturnedPrefix} {formatMxc(stats.totalWonCents)}</small></div>
        <div>
          <dt>{t.history.summaryNet}</dt>
          <dd className="tabular-nums"><i className="stat-arrow" data-sign={net > 0 ? 'gain' : net < 0 ? 'loss' : undefined} aria-hidden="true" />{formatMxc(net, true)}</dd>
          <small>{net > 0 ? t.history.summaryPositive : net < 0 ? t.history.summaryNegative : t.history.summaryEven}</small>
        </div>
        <div><dt>{t.history.summaryBiggestWin}</dt><dd className="tabular-nums">{formatMxc(stats.biggestWinCents)}</dd><small>{t.history.summaryBestMultPrefix} {formatNumber(stats.biggestMultiplier)}×</small></div>
      </dl>

      {stats.totalRounds > 0 && (
        <div className="history-panels">
          <div>
            <h3>{t.history.chartTitle}</h3>
            <DailyNetChart points={daily} />
          </div>
          <div>
            <h3>{t.history.roundsByGameTitle}</h3>
            <ul className="viz-ranked">
              {byGame.map((game) => (
                <li key={game.gameType}>
                  <span>{gameLabel(game.gameType, locale)}<small className="tabular-nums">{t.history.chartOutcomePrefix} {formatMxc(game.wonCents - game.wageredCents, true)}</small></span>
                  <span className="viz-meter" aria-hidden="true"><i style={{ width: `${(game.rounds / mostRounds) * 100}%` }} /></span>
                  <span className="tabular-nums">{formatNumber(game.rounds)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
