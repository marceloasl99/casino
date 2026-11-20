'use client';

import GameOptions from '../ui/GameOptions';
import React, { useState, useEffect, useRef, useCallback, type CSSProperties } from 'react';
import confetti from 'canvas-confetti';
import { useReducedMotion } from '../../lib/motion';
import { formatMxc } from '../../lib/format';
import { useCasinoStore } from '../../lib/store';
import apiRequest from '../../lib/api';
import sounds from '../../lib/sound';
import haptics from '../../lib/haptics';
import ProvablyFairModal from '../ui/ProvablyFairModal';
import { ArrowDown, ShieldCheck } from 'lucide-react';

interface DropResult {
  path: number[];
  slotIndex: number;
  multiplier: number;
  payoutCents: number;
  serverSeed?: string;
  serverSeedHash?: string;
  clientSeed?: string;
}

interface Ball {
  result: DropResult;
  rows: number;
  startedAt: number;
  reached: number;
  trail: { x: number; y: number }[];
}

interface Board {
  width: number;
  height: number;
  spacing: number;
  rowHeight: number;
  top: number;
  bottom: number;
  center: number;
  pegRadius: number;
  ballRadius: number;
}

const FLASH_MS = 260;

/** Pinos da fileira r ficam em r+1 posições; as faixas ocupam a fileira seguinte à última. */
function measure(width: number, height: number, rows: number): Board {
  const spacing = Math.min(46, (width - 12) / (rows + 1));
  const top = 30;
  const bottom = height - 12;
  return {
    width, height, spacing, top, bottom,
    rowHeight: (bottom - top) / rows,
    center: width / 2,
    pegRadius: Math.max(2.2, Math.min(4, spacing * 0.11)),
    ballRadius: Math.max(5, Math.min(9, spacing * 0.24)),
  };
}

const columnX = (board: Board, row: number, index: number) => board.center + (index - row / 2) * board.spacing;
const segmentMs = (rows: number) => Math.min(150, Math.max(88, 1500 / rows));

/** Posição da bola `elapsed` ms depois do lançamento. Trechos: queda até o topo, um por fileira, e a queda na faixa. */
function ballPosition(board: Board, ball: Ball, elapsed: number) {
  const { rows } = ball;
  const segment = segmentMs(rows);
  const index = Math.min(rows, Math.floor(elapsed / segment));
  const u = Math.min(1, Math.max(0, (elapsed - index * segment) / segment));
  const rights = (count: number) => ball.result.path.slice(0, count).reduce((sum, step) => sum + step, 0);
  const contact = (row: number) => ({
    x: columnX(board, row, rights(row)),
    y: board.top + row * board.rowHeight - board.pegRadius - board.ballRadius,
  });
  if (index === 0) {
    const end = contact(0);
    return { x: end.x, y: end.y - 40 + 40 * u * u, index };
  }
  const from = contact(index - 1);
  const to = index < rows ? contact(index) : { x: columnX(board, rows, ball.result.slotIndex), y: board.bottom - board.ballRadius };
  const hop = board.rowHeight * 0.42;
  return {
    x: from.x + (to.x - from.x) * u,
    y: from.y + (to.y - from.y) * u - hop * 4 * u * (1 - u),
    index,
  };
}

function compactMultiplier(value: number) {
  if (value >= 1000) return `${(value / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}k×`;
  return `${value.toLocaleString('pt-BR', { maximumFractionDigits: value >= 100 ? 0 : 1 })}×`;
}

export const PlinkoGame: React.FC<{ initialVariant?: string }> = ({
  initialVariant = '12_medium',
}) => {
  const { token, mode, fetchWallet, addToast } = useCasinoStore();
  const reducedMotion = useReducedMotion();
  const [betCents, setBetCents] = useState<number>(500); // 5.00 MXC default
  const [initialRows, initialRisk] = initialVariant.split('_');
  const [rows, setRows] = useState<8 | 12 | 16>(initialRows === '8' ? 8 : initialRows === '16' ? 16 : 12);
  const [risk, setRisk] = useState<'low' | 'medium' | 'high'>(initialRisk === 'low' || initialRisk === 'high' ? initialRisk : 'medium');
  const [tables, setTables] = useState<Record<number, Record<string, number[]>>>({});
  const multipliers = tables[rows]?.[risk] ?? [];
  const [loading, setLoading] = useState<boolean>(false);
  const [falling, setFalling] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [hitBin, setHitBin] = useState<{ index: number; at: number } | null>(null);
  const [binWidth, setBinWidth] = useState(0);
  const [fairOpen, setFairOpen] = useState<boolean>(false);
  const [lastResult, setLastResult] = useState<DropResult | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const balls = useRef<Ball[]>([]);
  const flashes = useRef<Map<string, number>>(new Map());
  const frame = useRef(0);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  useEffect(() => {
    const controller = new AbortController();
    apiRequest('/games/plinko/configs', { signal: controller.signal })
      .then((res) => setTables(res.payouts ?? {})).catch(() => {});
    return () => controller.abort();
  }, []);

  /** Mostra o resultado quando a bola chega à faixa: destaque, som, carteira e aviso. */
  const land = useCallback((result: DropResult, pan: number) => {
    setHitBin({ index: result.slotIndex, at: Date.now() });
    setLastResult(result);
    setFalling((count) => Math.max(0, count - 1));
    void fetchWallet();
    sounds.playBinLand(result.multiplier, pan);
    if (result.multiplier >= 2) {
      haptics.win();
      if (result.multiplier >= 10) {
        sounds.playBigWin();
        if (!reducedMotion) confetti({ particleCount: 70, spread: 60, origin: { y: 0.7 }, colors: ['#ffd074', '#b98cff', '#00D9FF'] });
      } else {
        sounds.playWin();
      }
    }
    addToast({
      type: result.multiplier >= 1 ? 'win' : 'info',
      title: `Plinko: ${result.multiplier.toLocaleString('pt-BR')}×`,
      message: `Retorno de ${formatMxc(result.payoutCents)}`,
    });
  }, [fetchWallet, addToast, reducedMotion]);

  const draw = useCallback((now: number) => {
    frame.current = 0;
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;

    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, 2.5);
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);

    const boardRows = rowsRef.current;
    const board = measure(width, height, boardRows);
    setBinWidth((previous) => (Math.abs(previous - board.spacing) > 0.5 ? board.spacing : previous));

    // Pinos: dourados, com um clarão curto quando a bola encosta.
    for (let row = 0; row < boardRows; row++) {
      for (let index = 0; index <= row; index++) {
        const x = columnX(board, row, index);
        const y = board.top + row * board.rowHeight;
        const hitAt = flashes.current.get(`${row}:${index}`);
        const glow = hitAt ? Math.max(0, 1 - (now - hitAt) / FLASH_MS) : 0;
        if (hitAt && !glow) flashes.current.delete(`${row}:${index}`);
        context.beginPath();
        context.arc(x, y, board.pegRadius * (1 + glow * 0.9), 0, Math.PI * 2);
        context.fillStyle = glow ? `rgb(255, ${236 + glow * 19}, ${178 + glow * 60})` : '#d9b866';
        context.shadowColor = glow ? '#fff3c9' : '#e7c66a';
        context.shadowBlur = 4 + glow * 14;
        context.fill();
      }
    }
    context.shadowBlur = 0;

    const active: Ball[] = [];
    for (const ball of balls.current) {
      // Se o tabuleiro mudou com a peça no ar, o resultado aparece na hora em vez de se perder.
      if (ball.rows !== boardRows) {
        land(ball.result, 0);
        continue;
      }
      const elapsed = now - ball.startedAt;
      const total = segmentMs(ball.rows) * (ball.rows + 1);
      const position = ballPosition(board, ball, Math.min(elapsed, total));
      const pan = (position.x - board.center) / (board.width / 2);

      // Cada novo trecho começa no contato com um pino.
      while (ball.reached < Math.min(position.index, ball.rows)) {
        const row = ball.reached;
        const rights = ball.result.path.slice(0, row).reduce((sum, step) => sum + step, 0);
        flashes.current.set(`${row}:${rights}`, now);
        sounds.playPeg(row / ball.rows, pan);
        haptics.pegBounce();
        ball.reached++;
      }

      if (elapsed >= total) {
        land(ball.result, pan);
        continue;
      }
      active.push(ball);

      ball.trail.push({ x: position.x, y: position.y });
      if (ball.trail.length > 9) ball.trail.shift();
      ball.trail.forEach((point, index) => {
        context.beginPath();
        context.arc(point.x, point.y, board.ballRadius * (0.35 + 0.5 * (index / ball.trail.length)), 0, Math.PI * 2);
        context.fillStyle = `rgba(185, 140, 255, ${0.05 + 0.16 * (index / ball.trail.length)})`;
        context.fill();
      });

      const shade = context.createRadialGradient(position.x - board.ballRadius * 0.35, position.y - board.ballRadius * 0.4, 1, position.x, position.y, board.ballRadius);
      shade.addColorStop(0, '#f6eeff');
      shade.addColorStop(0.45, '#b98cff');
      shade.addColorStop(1, '#5b2fb8');
      context.beginPath();
      context.arc(position.x, position.y, board.ballRadius, 0, Math.PI * 2);
      context.fillStyle = shade;
      context.shadowColor = '#b98cff';
      context.shadowBlur = 14;
      context.fill();
      context.shadowBlur = 0;
    }
    balls.current = active;

    if (active.length || flashes.current.size) frame.current = requestAnimationFrame(draw);
  }, [land]);

  const requestDraw = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(draw);
  }, [draw]);

  useEffect(() => {
    requestDraw();
    const canvas = canvasRef.current;
    const observer = canvas ? new ResizeObserver(requestDraw) : null;
    if (canvas) observer!.observe(canvas);
    return () => {
      observer?.disconnect();
      if (frame.current) cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, [requestDraw, rows]);

  const handleDrop = async () => {
    if (!token || loading) return;
    sounds.playChip();
    haptics.chipSelect();
    setLoading(true);
    setError(null);

    try {
      const res = await apiRequest('/games/plinko/drop', {
        method: 'POST',
        body: JSON.stringify({ mode, betCents, rows, risk }),
      });
      const result: DropResult = res.result;

      if (reducedMotion) {
        setFalling((count) => count + 1);
        land(result, 0);
      } else {
        setFalling((count) => count + 1);
        balls.current.push({
          result,
          rows,
          startedAt: performance.now(),
          reached: 0,
          trail: [],
        });
        requestDraw();
      }
    } catch (err: any) {
      sounds.playError();
      setError(err.message || 'Não foi possível lançar a peça. Tente de novo.');
    } finally {
      setLoading(false);
    }
  };

  const binTone = (multiplier: number) => {
    if (multiplier >= 50) return 'top';
    if (multiplier >= 10) return 'high';
    if (multiplier >= 2) return 'good';
    if (multiplier >= 1) return 'even';
    return 'low';
  };

  const settingsLocked = loading || falling > 0;

  return (
    <div className="space-y-3">
      {error && <p role="alert" className="rounded-xl border border-rose-800 bg-rose-950 p-3 text-sm text-rose-200">{error}</p>}
      <div className="matrix-game-columns">
        <section aria-label="Tabuleiro de Plinko" className="matrix-stage matrix-plinko-stage p-3 sm:p-5">
          <div className="matrix-stage-label mb-2">Pirâmide de {rows} fileiras</div>
          <canvas ref={canvasRef} aria-hidden="true" className="block h-[210px] w-full sm:h-[310px]" />
          <div aria-label="Tabela de multiplicadores" className="plinko-bins" style={{ '--bin-w': binWidth ? `${binWidth}px` : undefined } as CSSProperties}>
            {multipliers.map((multiplier, index) => (
              <div key={hitBin?.index === index ? `${index}-${hitBin.at}` : index} className="plinko-bin tabular-nums"
                data-tone={binTone(multiplier)} data-hit={hitBin?.index === index || undefined}
                title={`${Number(multiplier).toLocaleString('pt-BR')}×`}>
                {compactMultiplier(Number(multiplier))}
              </div>
            ))}
          </div>
          <div role="status" className="matrix-stage-footer text-sm">
            {falling > 0 ? <span className="text-[#d9cfa5]">Peça em queda…</span>
              : lastResult ? <><span>Multiplicador <strong>{Number(lastResult.multiplier).toLocaleString('pt-BR')}×</strong></span>
                <span>Retorno total <strong>{formatMxc(lastResult.payoutCents)}</strong></span></>
              : <span className="text-[#b1c0b6]">A faixa em que a peça cair define o retorno.</span>}
          </div>
        </section>

        <section aria-label="Controles do Plinko" className="matrix-panel matrix-panel--sticky space-y-3">
          <div className="matrix-control-heading"><ArrowDown size={17} aria-hidden="true" /><h2 className="matrix-panel-title">Configurar lançamento</h2></div>
          <GameOptions summary={`Ajustar lançamento · ${rows} fileiras · risco ${{ low: 'baixo', medium: 'médio', high: 'alto' }[risk]}`}>
          <div className="matrix-inline-options" role="group" aria-label="Risco">
            <span className="w-full">Risco</span>
            {(['low', 'medium', 'high'] as const).map((item) => (
              <button key={item} type="button" disabled={settingsLocked} aria-pressed={risk === item}
                className="matrix-choice focus-ring flex-1" onClick={() => { sounds.playClick(); setRisk(item); }}>
                {{ low: 'Baixo', medium: 'Médio', high: 'Alto' }[item]}
              </button>
            ))}
          </div>
          <div className="matrix-inline-options" role="group" aria-label="Fileiras">
            <span className="w-full">Fileiras</span>
            {([8, 12, 16] as const).map((count) => (
              <button key={count} type="button" disabled={settingsLocked} aria-pressed={rows === count}
                className="matrix-choice focus-ring flex-1" onClick={() => { sounds.playClick(); setRows(count); setHitBin(null); }}>{count}</button>
            ))}
          </div>
          <div className="matrix-inline-options" role="group" aria-label="Valor da aposta">
            <span className="w-full">Valor da aposta</span>
            {[100, 500, 1000, 2500, 5000].map((value) => (
              <button key={value} type="button" disabled={loading} aria-pressed={betCents === value}
                className="matrix-choice focus-ring" onClick={() => { sounds.playChip(); setBetCents(value); }}>{value / 100} MXC</button>
            ))}
          </div>
          </GameOptions>
          <div className="matrix-metrics"><span>Aposta por peça</span><strong>{formatMxc(betCents)}</strong></div>
          <button type="button" onClick={handleDrop} disabled={loading} className="matrix-primary focus-ring w-full">
            <ArrowDown size={17} aria-hidden="true" /> {loading ? 'Lançando…' : 'Lançar peça'}
          </button>
          {lastResult && <button type="button" onClick={() => setFairOpen(true)} className="matrix-choice focus-ring w-full">
            <ShieldCheck className="mr-1 inline" size={16} aria-hidden="true" /> Dados da rodada
          </button>}
        </section>
      </div>
      {lastResult && (
        <ProvablyFairModal
          isOpen={fairOpen}
          onClose={() => setFairOpen(false)}
          roundSummary={`Plinko · ${rows} fileiras · risco ${{ low: 'baixo', medium: 'médio', high: 'alto' }[risk]}`}
          serverSeedHash={lastResult.serverSeedHash}
          serverSeed={lastResult.serverSeed}
          clientSeedOverride={lastResult.clientSeed}
        />
      )}
    </div>
  );
};

export default PlinkoGame;
