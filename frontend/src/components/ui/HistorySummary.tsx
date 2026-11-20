'use client';

import { useEffect, useState } from 'react';
import apiRequest from '../../lib/api';
import { formatMxc } from '../../lib/format';
import { gameLabel } from '../../lib/catalog';
import type { MyStats } from '../../lib/pulse';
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

const count = new Intl.NumberFormat('pt-BR');

/** Resumo do jogador: números principais, rodadas por jogo e resultado dia a dia. Segue o filtro de modo do histórico. */
export default function HistorySummary({ token, mode, refresh }: { token: string; mode: string; refresh: number }) {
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

  if (failed) return <p role="alert" className="text-sm text-rose-300">Não foi possível calcular o resumo. Use Atualizar para tentar de novo.</p>;
  if (!summary) return <div className="history-summary" aria-busy="true"><p className="viz-empty">Calculando resumo…</p></div>;

  const { stats, byGame, daily } = summary;
  const mostRounds = Math.max(1, ...byGame.map((game) => game.rounds));
  const net = stats.netProfitCents;

  return (
    <section className="history-summary" aria-labelledby="summary-title">
      <h2 id="summary-title" className="sr-only">Resumo</h2>
      <dl className="stat-row">
        <div><dt>Rodadas</dt><dd className="tabular-nums">{count.format(stats.totalRounds)}</dd><small>{stats.winRatePercent.toLocaleString('pt-BR')}% com prêmio</small></div>
        <div><dt>Apostado</dt><dd className="tabular-nums">{formatMxc(stats.totalWageredCents)}</dd><small>Retorno de {formatMxc(stats.totalWonCents)}</small></div>
        <div>
          <dt>Resultado líquido</dt>
          <dd className="tabular-nums"><i className="stat-arrow" data-sign={net > 0 ? 'gain' : net < 0 ? 'loss' : undefined} aria-hidden="true" />{formatMxc(net, true)}</dd>
          <small>{net > 0 ? 'Você está no positivo' : net < 0 ? 'Você está no negativo' : 'Empatado'}</small>
        </div>
        <div><dt>Maior prêmio</dt><dd className="tabular-nums">{formatMxc(stats.biggestWinCents)}</dd><small>Melhor multiplicador {stats.biggestMultiplier.toLocaleString('pt-BR')}×</small></div>
      </dl>

      {stats.totalRounds > 0 && (
        <div className="history-panels">
          <div>
            <h3>Resultado por dia, últimos 30 dias</h3>
            <DailyNetChart points={daily} />
          </div>
          <div>
            <h3>Rodadas por jogo</h3>
            <ul className="viz-ranked">
              {byGame.map((game) => (
                <li key={game.gameType}>
                  <span>{gameLabel(game.gameType)}<small className="tabular-nums">resultado {formatMxc(game.wonCents - game.wageredCents, true)}</small></span>
                  <span className="viz-meter" aria-hidden="true"><i style={{ width: `${(game.rounds / mostRounds) * 100}%` }} /></span>
                  <span className="tabular-nums">{count.format(game.rounds)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
