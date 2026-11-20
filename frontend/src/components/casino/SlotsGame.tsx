'use client';

import GameOptions from '../ui/GameOptions';
import React, { useState, useEffect, useRef, useCallback, type CSSProperties } from 'react';
import confetti from 'canvas-confetti';
import { useReducedMotion } from '../../lib/motion';
import { useCasinoStore } from '../../lib/store';
import { noteOwnJackpot, usePulse } from '../../lib/pulse';
import apiRequest from '../../lib/api';
import sounds from '../../lib/sound';
import haptics from '../../lib/haptics';
import { gameLabel } from '../../lib/catalog';
import { useI18n } from '../../lib/i18n/I18nProvider';
import ProvablyFairModal from '../ui/ProvablyFairModal';
import SlotGlyph, { getSymbolMeta } from '../ui/SlotGlyph';
import Odometer from '../fx/Odometer';
import CountUp from '../fx/CountUp';
import {
  Play,
  Sparkles,
  Zap,
  Flame,
  ShieldCheck,
  TableProperties,
  Repeat,
  Square,
  X,
  Trophy,
} from 'lucide-react';

interface WinningLine {
  lineIndex: number;
  symbolId: string;
  count: number;
  multiplier: number;
  winCents: number;
  positions: { col: number; row: number }[];
}

interface CascadeStep {
  grid: string[][];
  winningLines: WinningLine[];
  stepMultiplier: number;
  stepWinCents: number;
}

interface SpinResult {
  grid: string[][];
  winningLines: WinningLine[];
  totalBetCents: number;
  totalWinCents: number;
  freeSpinsWon?: number;
  cascadeSteps?: CascadeStep[];
  serverSeed: string;
  serverSeedHash: string;
}

interface JackpotOutcome {
  isHit: boolean;
  playerPrizeCents?: number;
  jackpotCents?: number;
}

const MACHINES = [
  {
    id: 'red_pill',
    name: 'Red Pill / Blue Pill',
    cols: 3,
    rows: 3,
    accent: 'border-rose-500/60 shadow-neon-red',
    symbols: ['JACKPOT', 'RED_PILL', 'BLUE_PILL', 'SUNGLASSES', 'TELEPHONE', 'KATAKANA_CODE'],
  },
  {
    id: 'matrix_code',
    name: 'Matrix Code',
    cols: 5,
    rows: 3,
    accent: 'border-[#00FF41]/60 shadow-neon-green',
    symbols: ['NEO_CYPHER', 'WILD_AGENT', 'KATAKANA_NE', 'KATAKANA_O', 'KATAKANA_SHI', 'BINARY_STREAM', 'TERMINAL_PROMPT'],
  },
  {
    id: 'oracle',
    name: 'The Oracle',
    cols: 5,
    rows: 3,
    accent: 'border-amber-400/65 shadow-neon-amber',
    symbols: ['ORACLE_COOKIE', 'GOLDEN_KEY', 'BENDING_SPOON', 'VASE_PROPHECY', 'RED_CANDY', 'GREEN_DOOR', 'KITCHEN_FLAME'],
  },
  {
    id: 'morpheus',
    name: 'Morpheus MegaWays',
    cols: 5,
    rows: 4,
    accent: 'border-[#00D9FF]/65 shadow-neon-cyan',
    symbols: ['MORPHEUS_AVATAR', 'NEBUCHADNEZZAR', 'EMP_CHARGE', 'BATTERY_POD', 'OPERATOR_CHAIR', 'ZION_CORE'],
  },
  {
    id: 'cyber_fruits',
    name: 'Cyber Fruits',
    cols: 5,
    rows: 3,
    accent: 'border-pink-500/65 shadow-[0_0_20px_rgba(236,72,153,0.3)]',
    symbols: ['NEON_SEVEN', 'NEON_DIAMOND', 'NEON_BELL', 'NEON_BAR', 'NEON_CHERRY', 'NEON_LEMON'],
  },
  {
    id: 'neon_vault',
    name: 'Neon Vault',
    cols: 5,
    rows: 3,
    accent: 'border-cyan-400/65 shadow-neon-cyan',
    symbols: ['VAULT_MASTERKEY', 'DATA_CORE', 'ICE_BREAKER', 'HEX_FIREWALL', 'CREDIT_TOKEN', 'CIRCUIT_TRACE'],
  },
];

const STRIP_SYMBOLS = 10;

function ReelCell({
  symbolId,
  wildTag,
  bonusTag,
  winning = false,
  dimmed = false,
  row = 0,
}: {
  symbolId: string;
  wildTag: string;
  bonusTag: string;
  winning?: boolean;
  dimmed?: boolean;
  row?: number;
}) {
  const meta = getSymbolMeta(symbolId);
  return (
    <div className={`reel-cell ${winning ? 'reel-cell--win' : meta.bg}`} data-dim={dimmed || undefined} style={{ '--row': row } as CSSProperties}>
      {meta.tier === 'WILD' && <span className="reel-tag reel-tag--wild">{wildTag}</span>}
      {meta.tier === 'SCATTER' && <span className="reel-tag reel-tag--scatter">{bonusTag}</span>}
      <SlotGlyph symbolId={symbolId} size="md" />
      <span className="reel-label">{meta.label}</span>
    </div>
  );
}

export const SlotsGame: React.FC<{ initialMachine?: string }> = ({
  initialMachine = 'red_pill',
}) => {
  const { mode, fetchWallet, token, clientSeed, addToast } = useCasinoStore();
  const { locale, t, formatMxc, formatNumber } = useI18n();
  const jackpotCents = usePulse((state) => state.jackpotCents[mode]);
  const reducedMotion = useReducedMotion();
  const validInitial = MACHINES.some((m) => m.id === initialMachine) ? initialMachine : 'red_pill';
  const [machine, setMachine] = useState<string>(validInitial);
  const [betCents, setBetCents] = useState<number>(500);
  const [spinning, setSpinning] = useState(false);
  const [spinningCols, setSpinningCols] = useState<boolean[]>([]);
  const [strips, setStrips] = useState<string[][]>([]);
  const [landings, setLandings] = useState<number[]>([]);
  const [anticipation, setAnticipation] = useState(false);
  const [turboMode, setTurboMode] = useState(false);
  const [autoSpinsLeft, setAutoSpinsLeft] = useState<number>(0);
  const [autoMenuOpen, setAutoMenuOpen] = useState(false);
  const [currentGrid, setCurrentGrid] = useState<string[][]>([]);
  const [winningLines, setWinningLines] = useState<WinningLine[]>([]);
  const [lastWinCents, setLastWinCents] = useState<number>(0);
  const [lastBetCents, setLastBetCents] = useState<number>(0);
  const [cascadeWave, setCascadeWave] = useState<number>(0);
  const [cascadeStep, setCascadeStep] = useState<number>(0);
  const [freeSpinsLeft, setFreeSpinsLeft] = useState<number>(0);
  const [freeSpinBetCents, setFreeSpinBetCents] = useState<number>(0);
  const [lastSeedInfo, setLastSeedInfo] = useState<{ serverSeed?: string; serverSeedHash?: string } | null>(null);
  const [paytableOpen, setPaytableOpen] = useState(false);
  const [fairOpen, setFairOpen] = useState(false);
  const [configs, setConfigs] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [jackpotPrizeCents, setJackpotPrizeCents] = useState<number | null>(null);

  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const autoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeMachineMeta = MACHINES.find((m) => m.id === machine) || MACHINES[0];

  const later = useCallback((callback: () => void, delay: number) => {
    timers.current.push(setTimeout(callback, delay));
  }, []);

  useEffect(() => {
    apiRequest('/games/slots/configs')
      .then((res) => setConfigs(res.configs || null))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!paytableOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPaytableOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paytableOpen]);

  useEffect(() => {
    const cur = MACHINES.find((m) => m.id === machine) || MACHINES[0];
    const initial: string[][] = [];
    for (let c = 0; c < cur.cols; c++) {
      const col: string[] = [];
      for (let r = 0; r < cur.rows; r++) {
        col.push(cur.symbols[(c + r) % cur.symbols.length]);
      }
      initial.push(col);
    }
    setCurrentGrid(initial);
    setSpinningCols(Array(cur.cols).fill(false));
    setLandings(Array(cur.cols).fill(0));
    setWinningLines([]);
    setLastWinCents(0);
    setCascadeWave(0);
    setCascadeStep(0);
    setAutoSpinsLeft(0);
    setLastSeedInfo(null);

    if (token) {
      apiRequest(`/games/slots/state?machine=${machine}&mode=${mode}`)
        .then((res) => {
          setFreeSpinsLeft(res.freeSpinsRemaining || 0);
          setFreeSpinBetCents(res.freeSpinBetCents || 0);
        })
        .catch(() => {
          setFreeSpinsLeft(0);
          setFreeSpinBetCents(0);
        });
    }
  }, [machine, mode, token]);

  useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach(clearTimeout);
      if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
      sounds.stopReelSpin();
    };
  }, []);

  const finishSpin = useCallback(
    (spinResult: SpinResult, jackpot: JackpotOutcome | undefined) => {
      setSpinning(false);
      setAnticipation(false);
      setLastBetCents(spinResult.totalBetCents);
      setLastWinCents(spinResult.totalWinCents);
      void fetchWallet();

      if (jackpot?.isHit && typeof jackpot.playerPrizeCents === 'number') {
        setJackpotPrizeCents(jackpot.playerPrizeCents);
        setAutoSpinsLeft(0);
        sounds.playJackpot();
        haptics.bigWin();
        if (!reducedMotion) {
          confetti({ particleCount: 170, spread: 110, origin: { y: 0.5 }, colors: ['#FFD700', '#FFA500', '#00FF41', '#00D9FF'] });
          later(() => confetti({ particleCount: 110, spread: 140, origin: { y: 0.35 }, colors: ['#FFD700', '#fff3c9', '#00FF41'] }), 700);
        }
      } else if (spinResult.freeSpinsWon) {
        sounds.playFreeSpin();
        setAutoSpinsLeft(0);
        addToast({
          type: 'win',
          title: t.slots.freeSpinsToastTitle,
          message: `${t.slots.freeSpinsToastMsg1} ${spinResult.freeSpinsWon} ${t.slots.freeSpinsToastMsg2}`,
        });
        if (!reducedMotion) confetti({ particleCount: 100, spread: 85, origin: { y: 0.55 } });
      } else if (spinResult.totalWinCents > 0) {
        if (spinResult.totalWinCents >= spinResult.totalBetCents * 10) {
          sounds.playBigWin();
          haptics.bigWin();
          if (!reducedMotion) {
            confetti({ particleCount: 90, spread: 80, origin: { y: 0.6 }, colors: ['#00FF41', '#00D9FF', '#F5B800'] });
          }
        } else {
          sounds.playWin();
          haptics.win();
        }
      }
    },
    [fetchWallet, reducedMotion, addToast, later, t.slots.freeSpinsToastTitle, t.slots.freeSpinsToastMsg1, t.slots.freeSpinsToastMsg2]
  );

  const animateCascades = useCallback(
    (spinResult: SpinResult, jackpot: JackpotOutcome | undefined) => {
      const steps = spinResult.cascadeSteps ?? [];
      const stepDelay = turboMode ? 340 : 680;
      let index = 0;

      const runNext = () => {
        if (index >= steps.length) {
          finishSpin(spinResult, jackpot);
          return;
        }
        const step = steps[index];
        setCurrentGrid(step.grid);
        setWinningLines(step.winningLines);
        setCascadeWave(step.winningLines.length ? step.stepMultiplier : 0);
        if (index > 0) setCascadeStep((value) => value + 1);
        if (step.winningLines.length) sounds.playCascade(index);
        index++;
        later(runNext, step.winningLines.length ? stepDelay : 0);
      };

      runNext();
    },
    [turboMode, finishSpin, later]
  );

  const handleSpin = useCallback(async () => {
    if (!token || spinning) return;
    sounds.playClick(1100);
    setSpinning(true);
    setError(null);
    setWinningLines([]);
    setLastWinCents(0);
    setCascadeWave(0);
    setCascadeStep(0);
    setAnticipation(false);
    timers.current = [];

    const colsCount = activeMachineMeta.cols;
    const pool = activeMachineMeta.symbols;
    setStrips(Array.from({ length: colsCount }, () =>
      Array.from({ length: STRIP_SYMBOLS }, () => pool[Math.floor(Math.random() * pool.length)])
    ));
    setSpinningCols(Array(colsCount).fill(true));
    if (!reducedMotion) sounds.startReelSpin();
    const startedAt = performance.now();

    try {
      const res = await apiRequest('/games/slots/spin', {
        method: 'POST',
        body: JSON.stringify({ machine, betCents, mode, clientSeed }),
      });

      const spinResult: SpinResult = res.spinResult;
      const jackpot: JackpotOutcome | undefined = res.jackpot;
      if (jackpot?.isHit) noteOwnJackpot();
      if (typeof jackpot?.jackpotCents === 'number') usePulse.getState().setJackpot(mode, jackpot.jackpotCents);

      setLastSeedInfo({ serverSeed: spinResult.serverSeed, serverSeedHash: spinResult.serverSeedHash });
      setFreeSpinsLeft(res.freeSpinsRemaining || 0);
      setFreeSpinBetCents(res.freeSpinBetCents || 0);

      const minimumSpin = reducedMotion ? 0 : turboMode ? 260 : 640;
      const stepDelay = reducedMotion ? 0 : turboMode ? 90 : 230;
      let stopAt = Math.max(0, minimumSpin - (performance.now() - startedAt));

      for (let c = 0; c < colsCount; c++) {
        const scattersSoFar = spinResult.grid.slice(0, c).flat().filter((id) => getSymbolMeta(id).tier === 'SCATTER').length;
        const tense = !reducedMotion && !turboMode && c >= 2 && scattersSoFar >= 2;
        if (tense) {
          const startTension = stopAt;
          later(() => { setAnticipation(true); sounds.playAnticipation(0.9); }, startTension);
          stopAt += 850;
        }
        const column = c;
        later(() => {
          sounds.playReelStop(column, colsCount);
          haptics.cardDeal();
          setSpinningCols((prev) => prev.map((value, i) => (i === column ? false : value)));
          setLandings((prev) => prev.map((value, i) => (i === column ? value + 1 : value)));
          setCurrentGrid((prev) => prev.map((col, i) => (i === column ? spinResult.grid[column] : col)));

          if (column === colsCount - 1) {
            sounds.stopReelSpin();
            const settle = reducedMotion ? 0 : turboMode ? 160 : 380;
            if (!reducedMotion && spinResult.cascadeSteps?.length) {
              later(() => animateCascades(spinResult, jackpot), settle);
            } else {
              later(() => {
                setWinningLines(spinResult.winningLines);
                finishSpin(spinResult, jackpot);
              }, settle);
            }
          }
        }, stopAt);
        stopAt += stepDelay;
      }
    } catch (err: any) {
      sounds.stopReelSpin();
      sounds.playError();
      setSpinningCols(Array(colsCount).fill(false));
      setError(err.message || t.slots.spinFailErr);
      setSpinning(false);
      setAutoSpinsLeft(0);
    }
  }, [token, spinning, activeMachineMeta, machine, betCents, mode, clientSeed, turboMode, animateCascades, finishSpin, reducedMotion, later, t.slots.spinFailErr]);

  useEffect(() => {
    if (!spinning && autoSpinsLeft !== 0) {
      autoTimerRef.current = setTimeout(() => {
        setAutoSpinsLeft((prev) => (prev > 0 ? prev - 1 : prev));
        handleSpin();
      }, turboMode ? 450 : 900);
      return () => {
        if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
      };
    }
  }, [spinning, autoSpinsLeft, turboMode, handleSpin]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!token || e.repeat || (e.target instanceof Element && e.target.closest('button, a, input, textarea, select, summary, dialog, [contenteditable]'))) return;
      if (e.code === 'Space' && !paytableOpen && !fairOpen && jackpotPrizeCents === null) {
        e.preventDefault();
        handleSpin();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [token, handleSpin, paytableOpen, fairOpen, jackpotPrizeCents]);

  const isPositionWinning = (c: number, r: number) =>
    winningLines.some((line) => line.positions.some((pos) => pos.col === c && pos.row === r));

  const cols = activeMachineMeta.cols;
  const rows = activeMachineMeta.rows;
  const hasWinningCells = winningLines.length > 0;
  const bigWin = lastWinCents > 0 && lastBetCents > 0 && lastWinCents >= lastBetCents * 10;

  return (
    <div className="space-y-3">
      {error && (
        <div role="alert" className="p-3 bg-rose-950/80 border border-rose-500/70 rounded-lg text-rose-300 text-xs">
          {error}
        </div>
      )}

      <div className="matrix-game-columns">
        <div className={`matrix-stage matrix-slots-stage p-3 sm:p-5 ${activeMachineMeta.accent} overflow-hidden`}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#00ff41]/25 pb-2.5 mb-3">
            <div>
              <h2 className="text-lg font-bold text-white sm:text-xl">{activeMachineMeta.name}</h2>
              <div className="text-[11px] sm:text-xs text-[#9BB0A5]">{cols} {t.slots.reelsSuffix} {rows} {t.slots.symbolsSuffix}</div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {cascadeWave > 0 && (
                <div key={cascadeWave} className="slots-chip slots-chip--cascade">
                  <Flame className="w-4 h-4 text-orange-400" aria-hidden="true" />
                  <span className="tabular-nums">{t.slots.cascadePrefix} {cascadeWave}×</span>
                </div>
              )}

              {freeSpinsLeft > 0 && (
                <div className="slots-chip slots-chip--free">
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                  <span className="tabular-nums">{t.slots.freeSpinsPrefix} {freeSpinsLeft}</span>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  sounds.playClick();
                  setPaytableOpen(true);
                }}
                className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[#00FF41]/25 text-[#F2F7F4] hover:border-[#00FF41] hover:text-[#00FF41] text-[11px] flex items-center gap-1.5 transition-colors focus-ring cursor-pointer"
              >
                <TableProperties className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.slots.paytableBtn}</span>
              </button>

              {lastSeedInfo?.serverSeedHash && (
                <button
                  type="button"
                  onClick={() => setFairOpen(true)}
                  className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[#00D9FF]/40 bg-[#00D9FF]/10 text-[#00D9FF] text-[11px] flex items-center gap-1 transition-colors focus-ring cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t.common.roundData}</span>
                </button>
              )}
            </div>
          </div>

          <div className="slots-jackpot">
            <div className="slots-jackpot-name">
              <Trophy className="w-5 h-5" aria-hidden="true" />
              <div>
                <strong>{t.slots.jackpotTitle}</strong>
                <span>{t.slots.jackpotSub}</span>
              </div>
            </div>
            <div className="slots-jackpot-value">
              <strong>{jackpotCents ? <><Odometer value={formatNumber(jackpotCents / 100, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} /> MXC</> : '—'}</strong>
              {jackpotCents > 0 && <span className="tabular-nums">≈ {formatNumber(jackpotCents / 100000, { minimumFractionDigits: 3, maximumFractionDigits: 3 })} XNO</span>}
            </div>
          </div>

          <div className="matrix-reels relative max-w-4xl mx-auto p-2 sm:p-3" data-rows={rows} data-anticipation={anticipation || undefined}
            style={{ '--cols': cols } as CSSProperties}>
            <div className="reel-area">
              <div className="reel-grid">
                {currentGrid.map((col, colIdx) => {
                  const isColSpinning = !!spinningCols[colIdx];
                  const strip = strips[colIdx] ?? [];
                  return (
                    <div key={colIdx} className="reel" data-spinning={isColSpinning} data-turbo={turboMode}>
                      <div key={`${landings[colIdx] ?? 0}:${cascadeStep}`} className="reel-cells"
                        data-landed={((landings[colIdx] ?? 0) > 0 && cascadeStep === 0) || undefined} data-cascade={cascadeStep > 0 || undefined}>
                        {col.map((symId, rowIdx) => {
                          const winning = !isColSpinning && isPositionWinning(colIdx, rowIdx);
                          return (
                            <ReelCell
                              key={rowIdx}
                              symbolId={symId}
                              wildTag={t.slots.wildTag}
                              bonusTag={t.slots.bonusTag}
                              row={rowIdx}
                              winning={winning}
                              dimmed={!spinning && hasWinningCells && !winning}
                            />
                          );
                        })}
                      </div>
                      {isColSpinning && !reducedMotion && (
                        <div className="reel-strip" aria-hidden="true">
                          <div className="reel-strip-inner">
                            {[...strip, ...strip].map((symId, index) => (
                              <ReelCell key={index} symbolId={symId} wildTag={t.slots.wildTag} bonusTag={t.slots.bonusTag} />
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {!spinning && winningLines.some((l) => l.positions.length >= 2) && (
                <svg
                  viewBox={`0 0 ${cols * 100} ${rows * 100}`}
                  preserveAspectRatio="none"
                  aria-hidden="true"
                  className="absolute inset-0 w-full h-full pointer-events-none z-20"
                >
                  {winningLines
                    .filter((l) => l.positions.length >= 2 && l.lineIndex >= 0)
                    .slice(0, 5)
                    .map((line, i) => (
                      <polyline
                        key={`${cascadeStep}-${i}`}
                        className="payline"
                        pathLength={1}
                        points={line.positions.map((p) => `${p.col * 100 + 50},${p.row * 100 + 50}`).join(' ')}
                        fill="none"
                        stroke="#00FF41"
                        strokeWidth="3.5"
                        strokeOpacity="0.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        vectorEffect="non-scaling-stroke"
                        style={{ animationDelay: `${i * 90}ms` }}
                      />
                    ))}
                </svg>
              )}
            </div>
          </div>

          <div className="matrix-stage-footer" aria-live="polite">
            {spinning
              ? <p className="text-sm">{t.slots.spinningMsg}</p>
              : lastSeedInfo && lastWinCents === 0
              ? <p className="text-sm text-[#b1c0b6]">{t.slots.noWinMsg}</p>
              : !lastSeedInfo && <p className="text-sm text-[#b1c0b6]">{t.slots.idleMsg}</p>}
            {lastWinCents > 0 && !spinning && (
              <div className="slots-win tabular-nums" data-big={bigWin || undefined}>
                <div className="slots-win-amount">
                  <span>{bigWin ? t.slots.bigWinLabel : t.slots.winLabel}</span>
                  <CountUp cents={lastWinCents} format={formatMxc} duration={bigWin ? 1500 : 800} />
                </div>
                {winningLines.length > 0 && (
                  <div className="flex flex-wrap justify-center gap-1.5 text-[10px]">
                    {winningLines.slice(0, 6).map((l, i) => (
                      <span
                        key={i}
                        className="px-2 py-0.5 rounded bg-black/80 border border-[#00FF41]/30 text-[#F2F7F4]"
                      >
                        {getSymbolMeta(l.symbolId).label} ×{l.count} (+{formatNumber(l.winCents / 100, { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="matrix-panel matrix-panel--sticky space-y-4">
          <div className="matrix-control-heading"><Play size={17} aria-hidden="true" /><h2 className="matrix-panel-title">{t.slots.panelTitle}</h2></div>
          <GameOptions summary={`${t.slots.optionsSummaryPrefix} ${betCents / 100} MXC`}>
            <div>
              <label htmlFor="slots-machine" className="block text-sm">{t.slots.machineLabel}</label>
              <select id="slots-machine" className="matrix-input focus-ring mt-1" value={machine} disabled={spinning}
                onChange={(event) => { sounds.playClick(); setMachine(event.target.value); }}>
                {MACHINES.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </div>
            <div className="matrix-inline-options">
              <span className="w-full">{t.slots.betAmountLabel}</span>
              {[
                { val: 100, label: '1' },
                { val: 500, label: '5' },
                { val: 1000, label: '10' },
                { val: 2500, label: '25' },
                { val: 5000, label: '50' },
                { val: 10000, label: '100' },
              ].map((b) => (
                <button
                  key={b.val}
                  type="button"
                  disabled={spinning || freeSpinsLeft > 0}
                  aria-pressed={betCents === b.val}
                  onClick={() => {
                    sounds.playChip();
                    setBetCents(b.val);
                  }}
                  className={`min-h-[40px] shrink-0 px-3 py-1.5 rounded-lg border text-xs font-bold tabular-nums transition-colors focus-ring cursor-pointer ${
                    betCents === b.val
                      ? 'border-[#00ff41] bg-[#00ff41]/20 text-[#00ff41]'
                      : 'border-[#00FF41]/25 text-[#9BB0A5] hover:text-white'
                  } disabled:opacity-50`}
                >
                  {b.label} MXC
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-pressed={turboMode}
                onClick={() => {
                  sounds.playToggle(!turboMode);
                  setTurboMode((v) => !v);
                }}
                className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors focus-ring cursor-pointer ${
                  turboMode
                    ? 'border-[#00D9FF] bg-[#00D9FF]/20 text-[#00D9FF]'
                    : 'border-[#00FF41]/25 text-[#9BB0A5] hover:text-white'
                }`}
              >
                <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.slots.turboBtn}</span>
              </button>

              <div className="relative">
                {autoSpinsLeft !== 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      sounds.playClick();
                      setAutoSpinsLeft(0);
                    }}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl border border-rose-500 bg-rose-950/70 text-rose-300 text-xs font-bold flex items-center gap-1.5 focus-ring cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    <span className="tabular-nums">{t.slots.stopAutoPrefix} ({autoSpinsLeft === -1 ? '∞' : autoSpinsLeft})</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      sounds.playClick();
                      setAutoMenuOpen((v) => !v);
                    }}
                    aria-expanded={autoMenuOpen}
                    className="min-h-[44px] px-3 py-2 rounded-xl border border-[#00FF41]/25 text-[#F2F7F4] hover:border-[#00FF41] text-xs font-bold flex items-center gap-1.5 transition-colors focus-ring cursor-pointer"
                  >
                    <Repeat className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t.slots.autoSpinBtn}</span>
                  </button>
                )}

                {autoMenuOpen && autoSpinsLeft === 0 && (
                  <div className="absolute bottom-12 left-0 sm:right-0 sm:left-auto w-40 p-2 cyber-panel rounded-xl border border-[#00FF41]/40 shadow-neon-green z-40 grid grid-cols-2 gap-1.5 text-xs">
                    {[10, 25, 50, -1].map((n) => (
                      <button
                        key={n}
                        type="button"
                        aria-label={n === -1 ? t.slots.autoUnlimitedAria : `${n} ${t.slots.autoCountSuffix}`}
                        onClick={() => {
                          setAutoMenuOpen(false);
                          setAutoSpinsLeft(n);
                        }}
                        className="min-h-[38px] py-1.5 rounded-lg border border-[#00FF41]/25 hover:border-[#00FF41] hover:text-[#00FF41] font-bold focus-ring cursor-pointer"
                      >
                        {n === -1 ? '∞' : `${n}×`}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </GameOptions>

          <div>
            <div className="space-y-2">
              <div className="matrix-metrics tabular-nums">
                <div className="text-[10px] text-[#9BB0A5]">
                  {freeSpinsLeft > 0 ? t.slots.freeSpinLabel : t.slots.spinCostLabel}
                </div>
                <div className="text-sm font-extrabold text-[#00ff41]">
                  {freeSpinsLeft > 0
                    ? `${t.slots.freeSpinValuePrefix} ${formatMxc(freeSpinBetCents)})`
                    : formatMxc(betCents)}
                </div>
              </div>

              <button
                type="button"
                onClick={handleSpin}
                disabled={spinning}
                className="matrix-primary focus-ring w-full"
              >
                <Play className={`w-4 h-4 fill-current ${spinning ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>
                  {spinning
                    ? t.slots.spinningMsg
                    : freeSpinsLeft > 0
                    ? `${t.slots.freeSpinBtnPrefix} (${freeSpinsLeft})`
                    : t.slots.spinBtn}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {paytableOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/85 backdrop-blur-sm sm:p-4"
          onClick={() => setPaytableOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="paytable-title"
            onClick={(e) => e.stopPropagation()}
            className="slots-dialog w-full max-w-2xl cyber-panel rounded-t-2xl sm:rounded-2xl border border-[#00FF41]/45 p-5 sm:p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-4 max-h-[85dvh] overflow-y-auto overscroll-contain"
          >
            <div className="flex items-center justify-between border-b border-[#00FF41]/20 pb-3">
              <h2 id="paytable-title" className="font-display font-bold text-sm sm:text-base text-[#00FF41]">
                {t.slots.paytableTitlePrefix} {activeMachineMeta.name}
              </h2>
              <button
                type="button"
                onClick={() => setPaytableOpen(false)}
                aria-label={t.slots.paytableCloseAria}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#9BB0A5] hover:text-white rounded-lg focus-ring cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <p className="text-xs text-[#9BB0A5]">{t.slots.paytableNote}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {(configs?.[machine]?.symbols || []).map((sym: any) => {
                const meta = getSymbolMeta(sym.id);
                return (
                  <div
                    key={sym.id}
                    className="p-3 rounded-xl bg-[#080E0B] border border-[#00FF41]/20 flex items-center gap-3"
                  >
                    <div className={`w-12 h-12 rounded-lg border flex items-center justify-center shrink-0 ${meta.bg}`}>
                      <SlotGlyph symbolId={sym.id} size="sm" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-bold text-white flex items-center gap-1.5">
                        <span>{sym.name}</span>
                        {sym.isWild && (
                          <span className="text-[9px] px-1 bg-purple-600 rounded">{t.slots.wildTag}</span>
                        )}
                        {sym.isScatter && (
                          <span className="text-[9px] px-1 bg-amber-500 text-black rounded">{t.slots.bonusTag}</span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#00FF41] mt-1 tabular-nums">
                        {Object.entries(sym.payouts || {})
                          .map(([cnt, mult]) => `${cnt} ${t.slots.equalCountSuffix} ${formatNumber(Number(mult))}×`)
                          .join(' · ')}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {jackpotPrizeCents !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="jackpot-title"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 backdrop-blur-md p-4"
        >
          <div className="slots-dialog slots-jackpot-dialog">
            <div className="slots-jackpot-trophy"><Trophy className="h-8 w-8" aria-hidden="true" /></div>
            <h2 id="jackpot-title">{t.slots.jackpotModalTitle}</h2>
            <p>{t.slots.jackpotModalCopy}</p>
            <div className="slots-jackpot-prize tabular-nums">
              <span>{t.slots.yourPrize}</span>
              <strong>+<CountUp cents={jackpotPrizeCents} format={formatMxc} duration={2200} /></strong>
              <small>≈ {formatNumber(jackpotPrizeCents / 100000, { minimumFractionDigits: 3, maximumFractionDigits: 3 })} XNO</small>
            </div>
            <button
              type="button"
              autoFocus
              onClick={() => { sounds.playClick(); setJackpotPrizeCents(null); }}
              className="slots-jackpot-continue focus-ring"
            >
              {t.slots.keepPlayingBtn}
            </button>
          </div>
        </div>
      )}

      <ProvablyFairModal
        isOpen={fairOpen}
        onClose={() => setFairOpen(false)}
        serverSeed={lastSeedInfo?.serverSeed}
        serverSeedHash={lastSeedInfo?.serverSeedHash}
        roundSummary={`${gameLabel('SLOTS', locale)} (${activeMachineMeta.name})`}
      />
    </div>
  );
};

export default SlotsGame;
