'use client';

import { useMemo, useState } from 'react';
import { formatMxc } from '../../lib/format';

export interface DailyPoint {
  day: string; // AAAA-MM-DD
  rounds: number;
  netCents: number;
}

const WIDTH = 640;
const HEIGHT = 170;
const PAD = { top: 18, right: 6, bottom: 22, left: 6 };
const DAYS = 30;
const shortDay = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', timeZone: 'UTC' });
const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1, signDisplay: 'exceptZero' });

/** Coluna com a ponta de dados arredondada (4px) e a base reta sobre a linha do zero. */
function column(x: number, width: number, zero: number, tip: number) {
  const radius = Math.min(4, width / 2, Math.abs(tip - zero));
  const direction = tip < zero ? 1 : -1;
  return `M${x},${zero} V${tip + direction * radius} Q${x},${tip} ${x + radius},${tip} H${x + width - radius} Q${x + width},${tip} ${x + width},${tip + direction * radius} V${zero} Z`;
}

/**
 * Resultado líquido por dia nos últimos 30 dias: colunas acima do zero para dias de ganho, abaixo para dias de perda.
 * O sinal está na direção e na cor; os valores exatos aparecem ao passar o cursor, com as setas do teclado e na tabela.
 */
export default function DailyNetChart({ points }: { points: DailyPoint[] }) {
  const [active, setActive] = useState<number | null>(null);

  const days = useMemo(() => {
    const known = new Map(points.map((point) => [point.day, point]));
    const today = new Date();
    return Array.from({ length: DAYS }, (_, index) => {
      const date = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - (DAYS - 1 - index)));
      const key = date.toISOString().slice(0, 10);
      return { date, ...(known.get(key) ?? { day: key, rounds: 0, netCents: 0 }) };
    });
  }, [points]);

  const played = days.filter((day) => day.rounds > 0);
  if (!played.length) return <p className="viz-empty">Sem rodadas nos últimos 30 dias. Jogue uma rodada e o resultado do dia aparece aqui.</p>;

  const max = Math.max(0, ...days.map((day) => day.netCents));
  const min = Math.min(0, ...days.map((day) => day.netCents));
  const span = max - min || 1;
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const band = (WIDTH - PAD.left - PAD.right) / DAYS;
  const barWidth = Math.min(24, band - 2);
  const toY = (cents: number) => PAD.top + ((max - cents) / span) * plotHeight;
  const zero = toY(0);
  const best = days.reduce((a, b) => (b.netCents > a.netCents ? b : a));
  const worst = days.reduce((a, b) => (b.netCents < a.netCents ? b : a));
  const focused = active === null ? null : days[active];
  // Rótulo de ponta: centrado na coluna, mas preso dentro do gráfico perto das bordas.
  const tipStyle = (day: (typeof days)[number]) => {
    const center = ((PAD.left + (days.indexOf(day) + 0.5) * band) / WIDTH) * 100;
    return { left: `${Math.min(95, Math.max(5, center))}%`, top: `${(toY(day.netCents) / HEIGHT) * 100}%` };
  };

  return (
    <figure className="viz-daily">
      <div className="viz-plot" tabIndex={0} role="group"
        aria-label="Resultado líquido por dia, últimos 30 dias. Use as setas para percorrer os dias."
        onKeyDown={(event) => {
          if (event.key === 'ArrowRight') { event.preventDefault(); setActive((value) => Math.min(DAYS - 1, (value ?? -1) + 1)); }
          if (event.key === 'ArrowLeft') { event.preventDefault(); setActive((value) => Math.max(0, (value ?? DAYS) - 1)); }
          if (event.key === 'Escape') setActive(null);
        }}
        onBlur={() => setActive(null)} onPointerLeave={() => setActive(null)}>
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-hidden="true" preserveAspectRatio="none">
          <line className="viz-zero" x1={PAD.left} x2={WIDTH - PAD.right} y1={zero} y2={zero} />
          {days.map((day, index) => {
            const x = PAD.left + index * band + (band - barWidth) / 2;
            return (
              <g key={day.day}>
                {day.netCents !== 0
                  ? <path className="viz-bar" data-sign={day.netCents > 0 ? 'gain' : 'loss'} data-active={active === index || undefined}
                      d={column(x, barWidth, zero, toY(day.netCents))} />
                  : day.rounds > 0 && <rect className="viz-bar" data-sign="even" x={x} y={zero - 1.5} width={barWidth} height={3} rx={1.5} />}
                <rect className="viz-hit" x={PAD.left + index * band} y={0} width={band} height={HEIGHT}
                  onPointerEnter={() => setActive(index)} onPointerDown={() => setActive(index)} />
              </g>
            );
          })}
        </svg>
        {/* Rótulos seletivos: só o melhor e o pior dia, em tinta de texto. */}
        {best.netCents > 0 && (
          <span className="viz-tip" style={tipStyle(best)} data-side="above">
            {compact.format(best.netCents / 100)}
          </span>
        )}
        {worst.netCents < 0 && (
          <span className="viz-tip" style={tipStyle(worst)} data-side="below">
            {compact.format(worst.netCents / 100)}
          </span>
        )}
        <span className="viz-axis" style={{ left: 0 }}>{shortDay.format(days[0].date)}</span>
        <span className="viz-axis" style={{ right: 0 }}>hoje</span>
        {focused && active !== null && (
          <div className="viz-tooltip" role="status" style={{ left: `${Math.min(86, Math.max(14, ((active + 0.5) / DAYS) * 100))}%` }}>
            <strong>{formatMxc(focused.netCents, true)}</strong>
            <span>{shortDay.format(focused.date)} · {focused.rounds} {focused.rounds === 1 ? 'rodada' : 'rodadas'}</span>
          </div>
        )}
      </div>
      <figcaption>
        <span className="viz-key" data-sign="gain">dia com ganho</span>
        <span className="viz-key" data-sign="loss">dia com perda</span>
      </figcaption>
      <details className="viz-table">
        <summary className="focus-ring">Ver como tabela</summary>
        <table>
          <thead><tr><th scope="col">Dia</th><th scope="col">Rodadas</th><th scope="col">Resultado</th></tr></thead>
          <tbody>
            {played.slice().reverse().map((day) => (
              <tr key={day.day}><th scope="row">{shortDay.format(day.date)}</th><td>{day.rounds}</td><td>{formatMxc(day.netCents, true)}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
