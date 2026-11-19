'use client';

import GameOptions from '../ui/GameOptions';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import confetti from 'canvas-confetti';
import { useReducedMotion } from '../../lib/motion';
import { formatMxc } from '../../lib/format';
import { useCasinoStore } from '../../lib/store';
import apiRequest from '../../lib/api';
import sounds from '../../lib/sound';
import haptics from '../../lib/haptics';
import ProvablyFairModal from '../ui/ProvablyFairModal';
import { ArrowDown, ShieldCheck, Sparkles, Layers } from 'lucide-react';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetRow: number;
  path: number[];
  slotIndex: number;
  multiplier: number;
  payoutCents: number;
  glyph: string;
  isFinished: boolean;
}

const GLYPHS = ['ネ', 'オ', '針', '電', '網', '錠', '01'];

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
  const [error, setError] = useState<string | null>(null);
  const [activeSlotHighlight, setActiveSlotHighlight] = useState<number | null>(null);
  const [fairOpen, setFairOpen] = useState<boolean>(false);
  const [lastSeedInfo, setLastSeedInfo] = useState<any | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const animFrameRef = useRef<number | null>(null);

  // Fetch payout table
  useEffect(() => {
    const controller = new AbortController();
    apiRequest('/games/plinko/configs', {signal: controller.signal})
      .then(res => setTables(res.payouts ?? {})).catch(() => {});
    return () => controller.abort();
  }, []);

  // Canvas loop rendering pyramid and bouncing particles
  const renderCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    animFrameRef.current = null;
    const w = canvas.clientWidth || 600;
    const h = 420;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;

    ctx.clearRect(0, 0, w, h);

    const pinRadius = 3.5;
    const topY = 35;
    const bottomY = h - 65;
    const rowHeight = (bottomY - topY) / rows;
    const centerX = w / 2;

    // Draw Pin Pyramid
    for (let r = 0; r <= rows; r++) {
      const pinCount = r + 1;
      const rowSpacing = Math.min(36, (w - 60) / (rows + 2));
      const rowStartX = centerX - ((pinCount - 1) * rowSpacing) / 2;
      const y = topY + r * rowHeight;

      for (let p = 0; p < pinCount; p++) {
        const x = rowStartX + p * rowSpacing;

        ctx.beginPath();
        ctx.arc(x, y, pinRadius, 0, Math.PI * 2);
        ctx.fillStyle = '#00FF41';
        ctx.shadowColor = '#00FF41';
        ctx.shadowBlur = 6;
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    }

    // Update and draw active particles
    const surviving: Particle[] = [];
    for (const pt of particlesRef.current) {
      if (pt.isFinished) continue;

      pt.vy += 0.28; // gravity
      pt.x += pt.vx;
      pt.y += pt.vy;

      // Check pin row collision
      const currentRow = Math.floor((pt.y - topY) / rowHeight);
      if (currentRow >= pt.targetRow && pt.targetRow < pt.path.length) {
        // Next deflection based on path
        const direction = pt.path[pt.targetRow]; // 0 = left, 1 = right
        pt.vx = (direction === 1 ? 1 : -1) * 0.9;
        pt.vy = -1.2; // slight bounce
        pt.targetRow++;
        sounds.playClick(900 + pt.targetRow * 50);
        haptics.pegBounce();
      }

      // Check bottom reached
      if (pt.y >= bottomY) {
        pt.isFinished = true;
        setActiveSlotHighlight(pt.slotIndex);
        setTimeout(() => setActiveSlotHighlight(null), 1200);

        if (pt.multiplier >= 2.0) {
          sounds.playWin();
          haptics.win();
          if (!reducedMotion && pt.multiplier >= 10.0) {
            confetti({
              particleCount: 70,
              spread: 60,
              origin: { y: 0.7 },
              colors: ['#00FF41', '#FFD700', '#00D9FF'],
            });
          }
        }
      } else {
        surviving.push(pt);
      }

      // Draw particle as glowing Katakana glyph
      ctx.save();
      ctx.font = 'bold 15px monospace';
      ctx.fillStyle = '#00D9FF';
      ctx.shadowColor = '#00D9FF';
      ctx.shadowBlur = 10;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pt.glyph, pt.x, pt.y);
      ctx.restore();
    }

    particlesRef.current = surviving;
    if (!reducedMotion && surviving.length) animFrameRef.current = requestAnimationFrame(renderCanvas);
  }, [rows, reducedMotion]);

  useEffect(() => {
    animFrameRef.current = requestAnimationFrame(renderCanvas);
    function handleResize() {
      if (!animFrameRef.current) animFrameRef.current = requestAnimationFrame(renderCanvas);
    }
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [renderCanvas]);

  const handleDrop = async () => {
    if (!token || loading) return;
    sounds.playChip();
    haptics.chipSelect();
    setLoading(true);
    setError(null);

    try {
      const res = await apiRequest('/games/plinko/drop', {
        method: 'POST',
        body: JSON.stringify({
          mode,
          betCents,
          rows,
          risk,
        }),
      });

      const { result } = res;
      setLastSeedInfo(result);
      await fetchWallet();

      // Spawn falling particle in canvas
      const canvas = canvasRef.current;
      const w = canvas?.clientWidth || 600;
      const initialParticle: Particle = {
        x: w / 2 + (Math.random() - 0.5) * 4,
        y: 15,
        vx: (Math.random() - 0.5) * 0.4,
        vy: 1.0,
        targetRow: 0,
        path: result.path,
        slotIndex: result.slotIndex,
        multiplier: result.multiplier,
        payoutCents: result.payoutCents,
        glyph: GLYPHS[Math.floor(Math.random() * GLYPHS.length)],
        isFinished: false,
      };

      if (reducedMotion) setActiveSlotHighlight(result.slotIndex);
      else {
        particlesRef.current.push(initialParticle);
        if (!animFrameRef.current) animFrameRef.current = requestAnimationFrame(renderCanvas);
      }

      addToast({
        type: result.multiplier >= 1.0 ? 'win' : 'info',
        title: 'Resultado do Plinko',
        message: `${result.multiplier}× · Retorno de ${formatMxc(result.payoutCents)}`,
      });
    } catch (err: any) {
      setError(err.message || 'Drop failed');
    } finally {
      setLoading(false);
    }
  };

  const getSlotColor = (mult: number) => {
    if (mult >= 50) return 'border-amber-400 bg-amber-500/25 text-amber-300 font-black shadow-neon-gold';
    if (mult >= 10) return 'border-[#00D9FF] bg-[#00D9FF]/20 text-[#00D9FF] font-bold';
    if (mult >= 2) return 'border-[#00FF41] bg-[#00FF41]/20 text-[#00FF41] font-bold';
    if (mult >= 1) return 'border-[#00FF41]/30 bg-[#00FF41]/10 text-gray-300';
    return 'border-zinc-700 bg-zinc-900/60 text-zinc-400';
  };

  return (
    <div className="space-y-3">
      {error && <p role="alert" className="rounded-xl border border-rose-800 bg-rose-950 p-3 text-sm text-rose-200">{error}</p>}
      <div className="matrix-game-columns">
        <section aria-label="Tabuleiro de Plinko" className="matrix-stage matrix-plinko-stage p-3 sm:p-5">
          <div className="matrix-stage-label mb-2">Pirâmide de {rows} fileiras</div>
          <canvas ref={canvasRef} aria-hidden="true" className="block h-[210px] w-full sm:h-[310px]" />
          <div aria-label="Tabela de multiplicadores" className="matrix-plinko-bins">
            {multipliers.map((multiplier, index) => (
              <div key={index} className={`rounded border py-1 text-center font-mono text-xs ${getSlotColor(multiplier)} ${activeSlotHighlight === index ? 'ring-2 ring-white' : ''}`}>
                {Number(multiplier).toLocaleString('pt-BR')}×
              </div>
            ))}
          </div>
          <div role="status" className="matrix-stage-footer text-sm">
            {lastSeedInfo ? <><span>Multiplicador <strong>{Number(lastSeedInfo.multiplier).toLocaleString('pt-BR')}×</strong></span>
              <span>Retorno total <strong>{formatMxc(lastSeedInfo.payoutCents)}</strong></span></>
              : <span className="text-[#b1c0b6]">A faixa final define o retorno.</span>}
          </div>
        </section>

        <section aria-label="Controles do Plinko" className="matrix-panel matrix-panel--sticky space-y-3">
          <div className="matrix-control-heading"><ArrowDown size={17} aria-hidden="true" /><h2 className="matrix-panel-title">Configurar lançamento</h2></div>
          <GameOptions summary={`Ajustar lançamento · ${rows} fileiras · risco ${{ low: 'baixo', medium: 'médio', high: 'alto' }[risk]}`}>
          <div className="matrix-inline-options" role="group" aria-label="Risco">
            <span className="w-full">Risco</span>
            {(['low', 'medium', 'high'] as const).map((item) => (
              <button key={item} type="button" disabled={loading} aria-pressed={risk === item}
                className="matrix-choice focus-ring flex-1" onClick={() => { sounds.playClick(); setRisk(item); }}>
                {{ low: 'Baixo', medium: 'Médio', high: 'Alto' }[item]}
              </button>
            ))}
          </div>
          <div className="matrix-inline-options" role="group" aria-label="Fileiras">
            <span className="w-full">Fileiras</span>
            {([8, 12, 16] as const).map((count) => (
              <button key={count} type="button" disabled={loading} aria-pressed={rows === count}
                className="matrix-choice focus-ring flex-1" onClick={() => { sounds.playClick(); setRows(count); }}>{count}</button>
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
          <div className="matrix-metrics"><span>Aposta total</span><strong>{formatMxc(betCents)}</strong></div>
          <button type="button" onClick={handleDrop} disabled={loading} className="matrix-primary focus-ring w-full">
            <ArrowDown size={17} aria-hidden="true" /> {loading ? 'Lançando…' : 'Lançar peça'}
          </button>
          {lastSeedInfo && <button type="button" onClick={() => setFairOpen(true)} className="matrix-choice focus-ring w-full">
            <ShieldCheck className="mr-1 inline" size={16} aria-hidden="true" /> Dados da rodada
          </button>}
        </section>
      </div>
      {lastSeedInfo && (
        <ProvablyFairModal
          isOpen={fairOpen}
          onClose={() => setFairOpen(false)}
          roundSummary={`Katakana Plinko (${rows}R / ${risk.toUpperCase()})`}
          serverSeedHash={lastSeedInfo.serverSeedHash}
          serverSeed={lastSeedInfo.serverSeed}
          clientSeedOverride={lastSeedInfo.clientSeed}
        />
      )}
    </div>
  );
};

export default PlinkoGame;
