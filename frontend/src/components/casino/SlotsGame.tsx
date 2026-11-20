'use client';

import GameOptions from '../ui/GameOptions';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion } from 'framer-motion';
import confetti from 'canvas-confetti';
import { useReducedMotion } from '../../lib/motion';
import { formatMxc } from '../../lib/format';
import { useCasinoStore } from '../../lib/store';
import apiRequest from '../../lib/api';
import { connectSocket } from '../../lib/socket';
import sounds from '../../lib/sound';
import haptics from '../../lib/haptics';
import ProvablyFairModal from '../ui/ProvablyFairModal';
import SlotGlyph, { getSymbolMeta } from '../ui/SlotGlyph';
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

const MACHINES = [
  {
    id: 'red_pill',
    name: 'Red Pill / Blue Pill',
    desc: '3-Reel Classic Cyber',
    cols: 3,
    rows: 3,
    accent: 'border-rose-500/60 shadow-neon-red',
    headerText: 'text-rose-400',
    symbols: ['JACKPOT', 'RED_PILL', 'BLUE_PILL', 'SUNGLASSES', 'TELEPHONE', 'KATAKANA_CODE'],
  },
  {
    id: 'matrix_code',
    name: 'Matrix Code',
    desc: '5-Reel Katakana Cipher',
    cols: 5,
    rows: 3,
    accent: 'border-[#00FF41]/60 shadow-neon-green',
    headerText: 'text-[#00FF41]',
    symbols: [
      'NEO_CYPHER',
      'WILD_AGENT',
      'KATAKANA_NE',
      'KATAKANA_O',
      'KATAKANA_SHI',
      'BINARY_STREAM',
      'TERMINAL_PROMPT',
    ],
  },
  {
    id: 'oracle',
    name: 'The Oracle',
    desc: 'Expanding Wilds & Free Spins',
    cols: 5,
    rows: 3,
    accent: 'border-amber-400/65 shadow-neon-amber',
    headerText: 'text-amber-300',
    symbols: [
      'ORACLE_COOKIE',
      'GOLDEN_KEY',
      'BENDING_SPOON',
      'VASE_PROPHECY',
      'RED_CANDY',
      'GREEN_DOOR',
      'KITCHEN_FLAME',
    ],
  },
  {
    id: 'morpheus',
    name: 'Morpheus MegaWays',
    desc: 'Glitch Cascading Slots',
    cols: 5,
    rows: 4,
    accent: 'border-[#00D9FF]/65 shadow-neon-cyan',
    headerText: 'text-[#00D9FF]',
    symbols: [
      'MORPHEUS_AVATAR',
      'NEBUCHADNEZZAR',
      'EMP_CHARGE',
      'BATTERY_POD',
      'OPERATOR_CHAIR',
      'ZION_CORE',
    ],
  },
  {
    id: 'cyber_fruits',
    name: 'Cyber Fruits',
    desc: 'Synthwave LED Neon',
    cols: 5,
    rows: 3,
    accent: 'border-pink-500/65 shadow-[0_0_20px_rgba(236,72,153,0.3)]',
    headerText: 'text-pink-400',
    symbols: ['NEON_SEVEN', 'NEON_DIAMOND', 'NEON_BELL', 'NEON_BAR', 'NEON_CHERRY', 'NEON_LEMON'],
  },
  {
    id: 'neon_vault',
    name: 'Neon Vault',
    desc: 'Corporate ICE Heist',
    cols: 5,
    rows: 3,
    accent: 'border-cyan-400/65 shadow-neon-cyan',
    headerText: 'text-cyan-300',
    symbols: [
      'VAULT_MASTERKEY',
      'DATA_CORE',
      'ICE_BREAKER',
      'HEX_FIREWALL',
      'CREDIT_TOKEN',
      'CIRCUIT_TRACE',
    ],
  },
];

export const SlotsGame: React.FC<{ initialMachine?: string }> = ({
  initialMachine = 'red_pill',
}) => {
  const { mode, fetchWallet, token, clientSeed, addToast } = useCasinoStore();
  const reducedMotion = useReducedMotion();
  const validInitial = MACHINES.some((m) => m.id === initialMachine) ? initialMachine : 'red_pill';
  const [machine, setMachine] = useState<string>(validInitial);
  const [betCents, setBetCents] = useState<number>(500);
  const [spinning, setSpinning] = useState(false);
  const [spinningCols, setSpinningCols] = useState<boolean[]>([]);
  const [turboMode, setTurboMode] = useState(false);
  const [autoSpinsLeft, setAutoSpinsLeft] = useState<number>(0);
  const [autoMenuOpen, setAutoMenuOpen] = useState(false);
  const [currentGrid, setCurrentGrid] = useState<string[][]>([]);
  const [winningLines, setWinningLines] = useState<WinningLine[]>([]);
  const [lastWinCents, setLastWinCents] = useState<number>(0);
  const [cascadeWave, setCascadeWave] = useState<number>(0);
  const [freeSpinsLeft, setFreeSpinsLeft] = useState<number>(0);
  const [freeSpinBetCents, setFreeSpinBetCents] = useState<number>(0);
  const [lastSeedInfo, setLastSeedInfo] = useState<{ serverSeed?: string; serverSeedHash?: string } | null>(null);
  const [paytableOpen, setPaytableOpen] = useState(false);
  const [fairOpen, setFairOpen] = useState(false);
  const [configs, setConfigs] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [jackpotCents, setJackpotCents] = useState<number>(100000);
  const [jackpotWinModal, setJackpotWinModal] = useState<{
    totalPotCents: number;
    playerPrizeCents: number;
    casinoShareCents: number;
  } | null>(null);

  const cycleIntervalRef = useRef<any>(null);
  const autoTimerRef = useRef<any>(null);

  const activeMachineMeta = MACHINES.find((m) => m.id === machine) || MACHINES[0];

  useEffect(() => {
    apiRequest('/games/slots/configs')
      .then((res) => setConfigs(res.configs || null))
      .catch(() => {});
  }, []);

  useEffect(() => {
    apiRequest(`/games/slots/jackpot?mode=${mode}`)
      .then((res) => {
        if (typeof res?.jackpotCents === 'number') {
          setJackpotCents(res.jackpotCents);
        }
      })
      .catch(() => {});
  }, [mode]);

  useEffect(() => {
    const sock = connectSocket(token);
    if (!sock) return;

    const onJackpotUpdate = (data: { mode: string; jackpotCents: number }) => {
      if (data?.mode === mode && typeof data.jackpotCents === 'number') {
        setJackpotCents(data.jackpotCents);
      }
    };

    const onJackpotWon = (data: { mode: string; playerPrizeMxc: string }) => {
      if (data?.mode === mode) {
        setJackpotCents(100000);
        addToast({
          type: 'win',
          title: 'JACKPOT CONQUISTADO!',
          message: `Um jogador acabou de levar ${data.playerPrizeMxc} MXC no Jackpot!`,
        });
      }
    };

    sock.on('jackpot:update', onJackpotUpdate);
    sock.on('jackpot:won', onJackpotWon);

    return () => {
      sock.off('jackpot:update', onJackpotUpdate);
      sock.off('jackpot:won', onJackpotWon);
    };
  }, [mode, token, addToast]);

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
    setWinningLines([]);
    setLastWinCents(0);
    setCascadeWave(0);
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
    return () => {
      if (cycleIntervalRef.current) clearInterval(cycleIntervalRef.current);
      if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
    };
  }, []);

  const animateCascades = useCallback(
    (steps: CascadeStep[], totalWin: number, usedBet: number, jackpotData?: any) => {
      let stepIndex = 0;
      const stepDelay = turboMode ? 320 : 620;

      const runNext = async () => {
        if (stepIndex < steps.length) {
          const step = steps[stepIndex];
          setCurrentGrid(step.grid);
          setWinningLines(step.winningLines);
          setCascadeWave(step.stepMultiplier);
          sounds.playGlitch();
          stepIndex++;
          setTimeout(runNext, stepDelay);
        } else {
          setSpinning(false);
          setLastWinCents(totalWin);
          await fetchWallet();
          if (jackpotData?.isHit) {
            setJackpotWinModal({
              totalPotCents: jackpotData.totalPotCents,
              playerPrizeCents: jackpotData.playerPrizeCents,
              casinoShareCents: jackpotData.casinoShareCents,
            });
            sounds.playBigWin();
            haptics.bigWin();
            if (!reducedMotion) {
              confetti({
                particleCount: 150,
                spread: 100,
                origin: { y: 0.5 },
                colors: ['#FFD700', '#FFA500', '#00FF41', '#00D9FF'],
              });
            }
          } else if (totalWin > 0) {
            if (totalWin >= usedBet * 10) {
              sounds.playBigWin();
              if (!reducedMotion) {
                confetti({
                  particleCount: 90,
                  spread: 80,
                  origin: { y: 0.6 },
                  colors: ['#00FF41', '#00D9FF', '#F5B800'],
                });
              }
            } else {
              sounds.playWin();
            }
          }
        }
      };

      runNext();
    },
    [turboMode, fetchWallet, reducedMotion]
  );

  const handleSpin = useCallback(async () => {
    if (!token || spinning) return;
    sounds.playSpinTick();
    setSpinning(true);
    setError(null);
    setWinningLines([]);
    setLastWinCents(0);
    setCascadeWave(0);

    const colsCount = activeMachineMeta.cols;
    setSpinningCols(Array(colsCount).fill(true));

    if (cycleIntervalRef.current) clearInterval(cycleIntervalRef.current);
    if (!reducedMotion) cycleIntervalRef.current = setInterval(() => {
      setCurrentGrid((prev) =>
        prev.map((col) =>
          col.map(() => {
            const pool = activeMachineMeta.symbols;
            return pool[Math.floor(Math.random() * pool.length)];
          })
        )
      );
    }, 75);

    try {
      const res = await apiRequest('/games/slots/spin', {
        method: 'POST',
        body: JSON.stringify({
          machine,
          betCents,
          mode,
          clientSeed,
        }),
      });

      const { spinResult, jackpot: jackpotData } = res;
      setLastSeedInfo({
        serverSeed: spinResult.serverSeed,
        serverSeedHash: spinResult.serverSeedHash,
      });

      if (jackpotData?.currentPotCents) {
        setJackpotCents(jackpotData.currentPotCents);
      }

      setFreeSpinsLeft(res.freeSpinsRemaining || 0);
      setFreeSpinBetCents(res.freeSpinBetCents || 0);

      if (!reducedMotion && machine === 'morpheus' && spinResult.cascadeSteps && spinResult.cascadeSteps.length > 0) {
        const stopDelay = turboMode ? 220 : 480;
        setTimeout(() => {
          if (cycleIntervalRef.current) clearInterval(cycleIntervalRef.current);
          setSpinningCols(Array(colsCount).fill(false));
          animateCascades(spinResult.cascadeSteps, spinResult.totalWinCents, spinResult.totalBetCents, jackpotData);
        }, stopDelay);
        return;
      }

      const baseDelay = reducedMotion ? 0 : turboMode ? 140 : 280;
      const stepDelay = reducedMotion ? 0 : turboMode ? 80 : 150;

      for (let c = 0; c < colsCount; c++) {
        setTimeout(() => {
          if (c === colsCount - 1 && cycleIntervalRef.current) {
            clearInterval(cycleIntervalRef.current);
          }
          sounds.playSpinTick();
          setSpinningCols((prev) => prev.map((v, i) => (i === c ? false : v)));
          setCurrentGrid((prev) => prev.map((col, i) => (i === c ? spinResult.grid[c] : col)));

          if (c === colsCount - 1) {
            setWinningLines(spinResult.winningLines);
            setLastWinCents(spinResult.totalWinCents);
            setSpinning(false);
            fetchWallet();

            if (jackpotData?.isHit) {
              setJackpotWinModal({
                totalPotCents: jackpotData.totalPotCents,
                playerPrizeCents: jackpotData.playerPrizeCents,
                casinoShareCents: jackpotData.casinoShareCents,
              });
              sounds.playBigWin();
              haptics.bigWin();
              if (!reducedMotion) {
                confetti({
                  particleCount: 150,
                  spread: 100,
                  origin: { y: 0.5 },
                  colors: ['#FFD700', '#FFA500', '#00FF41', '#00D9FF'],
                });
              }
              addToast({
                type: 'win',
                title: '💥 JACKPOT CONQUISTADO! 💥',
                message: `Parabéns! Você faturou ${formatMxc(jackpotData.playerPrizeCents)} no Jackpot!`,
              });
            } else if (spinResult.freeSpinsWon) {
              sounds.playFreeSpin();
              setAutoSpinsLeft(0);
              addToast({
                type: 'win',
                title: 'BONUS TRIGGERED',
                message: `Unlocked ${spinResult.freeSpinsWon} Free Spins!`,
              });
              if (!reducedMotion) {
                confetti({ particleCount: 100, spread: 85, origin: { y: 0.55 } });
              }
            } else if (spinResult.totalWinCents > 0) {
              if (spinResult.totalWinCents >= spinResult.totalBetCents * 10) {
                sounds.playBigWin();
                if (!reducedMotion) {
                  confetti({
                    particleCount: 90,
                    spread: 75,
                    origin: { y: 0.6 },
                    colors: ['#00FF41', '#00D9FF', '#F5B800'],
                  });
                }
              } else {
                sounds.playWin();
              }
            }
          }
        }, baseDelay + c * stepDelay);
      }
    } catch (err: any) {
      if (cycleIntervalRef.current) clearInterval(cycleIntervalRef.current);
      setSpinningCols(Array(colsCount).fill(false));
      setError(err.message || 'Spin failed');
      setSpinning(false);
      setAutoSpinsLeft(0);
    }
  }, [token, spinning, activeMachineMeta, machine, betCents, mode, clientSeed, turboMode, animateCascades, fetchWallet, reducedMotion, addToast]);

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
      if (e.code === 'Space' && !paytableOpen && !fairOpen) {
        e.preventDefault();
        handleSpin();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [token, handleSpin, paytableOpen, fairOpen]);

  const isPositionWinning = (c: number, r: number) => {
    return winningLines.some((line) =>
      line.positions.some((pos) => pos.col === c && pos.row === r)
    );
  };

  const cols = activeMachineMeta.cols;
  const rows = activeMachineMeta.rows;

  return (
    <div className="space-y-3">
      {error && (
        <div role="alert" className="p-3 bg-rose-950/80 border border-rose-500/70 rounded-lg text-rose-300 text-xs">
          {error}
        </div>
      )}

      <div className="matrix-game-columns">
      {/* Main Slots Frame */}
      <div
        className={`matrix-stage matrix-slots-stage p-3 sm:p-5 ${activeMachineMeta.accent} overflow-hidden`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#00ff41]/25 pb-3.5 mb-4">
          <div>
            <h2 className="text-lg font-bold text-white sm:text-xl">{activeMachineMeta.name}</h2>
            <div className="text-[11px] sm:text-xs text-[#9BB0A5]">{activeMachineMeta.cols} rolos</div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {cascadeWave > 0 && (
              <div className="flex items-center space-x-1.5 px-3 py-1 bg-[#00d9ff]/20 border border-[#00d9ff] rounded-full text-[#00d9ff] text-xs font-bold">
                <Flame className="w-4 h-4 text-orange-400" aria-hidden="true" />
                <span className="tabular-nums">Cascata {cascadeWave}×</span>
              </div>
            )}

            {freeSpinsLeft > 0 && (
              <div className="flex items-center space-x-1.5 px-3 py-1 bg-amber-500/20 border border-amber-400 rounded-full text-amber-300 text-xs font-bold">
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                <span className="tabular-nums">Giros grátis {freeSpinsLeft}</span>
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
              <span>Pagamentos</span>
            </button>

            {lastSeedInfo?.serverSeedHash && (
              <button
                type="button"
                onClick={() => setFairOpen(true)}
                className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[#00D9FF]/40 bg-[#00D9FF]/10 text-[#00D9FF] text-[11px] flex items-center gap-1 transition-colors focus-ring cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Dados da rodada</span>
              </button>
            )}
          </div>
        </div>

        {/* Progressive Jackpot Header Banner */}
        <div className="relative overflow-hidden rounded-xl border border-amber-500/50 bg-gradient-to-r from-amber-950/40 via-yellow-950/30 to-amber-950/40 p-3 mb-4 shadow-[0_0_25px_rgba(245,184,0,0.2)]">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
            <div className="flex items-center gap-2.5">
              <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-500/20 border border-amber-400 text-amber-300">
                <Trophy className="w-5 h-5 text-amber-400 animate-pulse" />
              </div>
              <div>
                <div className="flex items-center gap-2 justify-center sm:justify-start">
                  <span className="text-[10px] sm:text-xs font-black uppercase tracking-widest text-amber-400">
                    Cyber Matrix Jackpot
                  </span>
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-400/20 text-amber-300 border border-amber-400/40">
                    Progressivo
                  </span>
                </div>
                <p className="text-[11px] text-[#9BB0A5]">
                  Acumula 2% a cada giro · 70% vencedor · 30% reserva da casa
                </p>
              </div>
            </div>

            <div className="flex flex-col items-center sm:items-end">
              <div className="text-xl sm:text-2xl font-black tabular-nums text-amber-300 drop-shadow-[0_0_12px_rgba(245,184,0,0.6)]">
                {(jackpotCents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MXC
              </div>
              <div className="text-[11px] font-semibold text-amber-400/80 tabular-nums">
                ≈ {(jackpotCents / 100000).toFixed(3)} XNO
              </div>
            </div>
          </div>
        </div>

        {/* Reels Grid + SVG Payline Overlay */}
        <div className="matrix-reels relative max-w-4xl mx-auto p-2 sm:p-3">
          <div
            className="grid gap-1.5 sm:gap-3"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {currentGrid.map((col, colIdx) => {
              const isColSpinning = spinningCols[colIdx];
              return (
                <div
                  key={colIdx}
                  className={`flex flex-col gap-1.5 sm:gap-3 p-1 sm:p-1.5 rounded-xl bg-black/55 border ${
                    isColSpinning ? 'border-[#00FF41]/45' : 'border-[#00FF41]/20'
                  }`}
                >
                  {col.map((symId, rowIdx) => {
                    const meta = getSymbolMeta(symId);
                    const isWinning = !spinning && isPositionWinning(colIdx, rowIdx);

                    return (
                      <motion.div
                        key={`${colIdx}-${rowIdx}-${isColSpinning ? 'spin' : symId}`}
                        initial={!isColSpinning && !reducedMotion ? { y: -10, opacity: 0.75 } : false}
                        animate={{ y: 0, opacity: 1 }}
                        transition={{ type: 'spring', stiffness: 360, damping: 25 }}
                        className={`h-16 sm:h-24 rounded-xl border-2 flex flex-col items-center justify-center p-1 sm:p-2 text-center select-none relative ${
                          isWinning
                            ? 'border-[#00ff41] bg-[#00ff41]/22 shadow-neon-green z-10' + (reducedMotion ? '' : ' win-pulse')
                            : `${meta.bg} ${isColSpinning ? 'opacity-65' : 'opacity-100'}`
                        }`}
                      >
                        {meta.tier === 'WILD' && (
                          <span className="hidden sm:inline absolute top-1 right-1 text-[8px] px-1 rounded bg-purple-500 text-white font-bold">
                            WILD
                          </span>
                        )}
                        {meta.tier === 'SCATTER' && (
                          <span className="hidden sm:inline absolute top-1 right-1 text-[8px] px-1 rounded bg-amber-400 text-black font-bold">
                            SCAT
                          </span>
                        )}
                        <div className="mb-0.5 sm:mb-1">
                          <SlotGlyph symbolId={symId} size="md" />
                        </div>
                        <span className="text-[8px] sm:text-[11px] font-bold tracking-tight truncate w-full text-[#F2F7F4]">
                          {meta.label}
                        </span>
                      </motion.div>
                    );
                  })}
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
                .map((line, i) => {
                  const pts = line.positions
                    .map((p) => `${p.col * 100 + 50},${p.row * 100 + 50}`)
                    .join(' ');
                  return (
                    <polyline
                      key={i}
                      points={pts}
                      fill="none"
                      stroke="#00FF41"
                      strokeWidth="3.5"
                      strokeOpacity="0.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  );
                })}
            </svg>
          )}
        </div>

        {/* Win Banner & Line Breakdown */}
        <div className="matrix-stage-footer" aria-live="polite">
          {spinning ? <p className="text-sm">Girando…</p> : lastSeedInfo && lastWinCents === 0 ? <p className="text-sm text-[#b1c0b6]">Giro concluído sem retorno.</p> : !lastSeedInfo && <p className="text-sm text-[#b1c0b6]">Confira o custo e gire os rolos.</p>}
          {lastWinCents > 0 && !spinning && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="mt-4 text-center space-y-2 tabular-nums"
            >
              <div className="inline-block px-6 py-2.5 bg-black/95 border-2 border-[#00ff41] rounded-xl shadow-neon-green text-sm sm:text-lg font-black text-[#00ff41]">
                Retorno {formatMxc(lastWinCents)}
              </div>
              {winningLines.length > 0 && (
                <div className="flex flex-wrap justify-center gap-1.5 text-[10px]">
                  {winningLines.slice(0, 6).map((l, i) => (
                    <span
                      key={i}
                      className="px-2 py-0.5 rounded bg-black/80 border border-[#00FF41]/30 text-[#F2F7F4]"
                    >
                      {getSymbolMeta(l.symbolId).label} ×{l.count} (+{(l.winCents / 100).toFixed(2)})
                    </span>
                  ))}
                </div>
              )}
            </motion.div>
          )}
        </div>
      </div>

      {/* Control Tray */}
      <div className="matrix-panel matrix-panel--sticky space-y-4">
        <div className="matrix-control-heading"><Play size={17} aria-hidden="true" /><h2 className="matrix-panel-title">Preparar giro</h2></div>
        <GameOptions summary={`Ajustar giro · ${betCents / 100} MXC`}>
        <div>
          <label htmlFor="slots-machine" className="block text-sm">Máquina</label>
          <select id="slots-machine" className="matrix-input focus-ring mt-1" value={machine} disabled={spinning}
            onChange={(event) => { sounds.playClick(); setMachine(event.target.value); }}>
            {MACHINES.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </div>
        <div className="matrix-inline-options">
          <span className="w-full">Valor da aposta</span>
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
              onClick={() => {
                sounds.playClick();
                setTurboMode((v) => !v);
              }}
              className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors focus-ring cursor-pointer ${
                turboMode
                  ? 'border-[#00D9FF] bg-[#00D9FF]/20 text-[#00D9FF]'
                  : 'border-[#00FF41]/25 text-[#9BB0A5] hover:text-white'
              }`}
            >
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Turbo</span>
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
                  <span className="tabular-nums">Stop ({autoSpinsLeft === -1 ? '∞' : autoSpinsLeft})</span>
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
                  <span>Auto</span>
                </button>
              )}

              {autoMenuOpen && autoSpinsLeft === 0 && (
                <div className="absolute bottom-12 left-0 sm:right-0 sm:left-auto w-36 p-2 cyber-panel rounded-xl border border-[#00FF41]/40 shadow-neon-green z-40 grid grid-cols-2 gap-1.5 text-xs">
                  {[10, 25, 50, -1].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => {
                        setAutoMenuOpen(false);
                        setAutoSpinsLeft(n);
                      }}
                      className="min-h-[38px] py-1.5 rounded-lg border border-[#00FF41]/25 hover:border-[#00FF41] hover:text-[#00FF41] font-bold focus-ring cursor-pointer"
                    >
                      {n === -1 ? '∞ INF' : `${n}x`}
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
                {freeSpinsLeft > 0 ? 'Giro grátis' : 'Custo do giro'}
              </div>
              <div className="text-sm font-extrabold text-[#00ff41]">
                {freeSpinsLeft > 0
                  ? `0.00 MXC (${(freeSpinBetCents / 100).toFixed(0)})`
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
                  ? 'Girando…'
                  : freeSpinsLeft > 0
                  ? `Giro grátis (${freeSpinsLeft})`
                  : 'Girar rolos'}
              </span>
            </button>
          </div>
        </div>
      </div>

      </div>
      {/* Paytable Modal */}
      {paytableOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/85 backdrop-blur-sm sm:p-4"
          onClick={() => setPaytableOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="paytable-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl cyber-panel rounded-t-2xl sm:rounded-2xl border border-[#00FF41]/45 p-5 sm:p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-4 max-h-[85dvh] overflow-y-auto overscroll-contain"
          >
            <div className="flex items-center justify-between border-b border-[#00FF41]/20 pb-3">
              <h2 id="paytable-title" className="font-display font-bold text-sm sm:text-base text-[#00FF41]">
                {activeMachineMeta.name.toUpperCase()} — PAYTABLE
              </h2>
              <button
                type="button"
                onClick={() => setPaytableOpen(false)}
                aria-label="Close paytable"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#9BB0A5] hover:text-white rounded-lg focus-ring cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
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
                          <span className="text-[9px] px-1 bg-purple-600 rounded">WILD</span>
                        )}
                        {sym.isScatter && (
                          <span className="text-[9px] px-1 bg-amber-500 text-black rounded">SCATTER</span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#00FF41] mt-1 tabular-nums">
                        {Object.entries(sym.payouts || {})
                          .map(([cnt, mult]) => `${cnt}×: ${mult}×`)
                          .join(' • ')}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Jackpot Winner Modal */}
      {jackpotWinModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4"
        >
          <div className="relative w-full max-w-lg rounded-2xl border-2 border-amber-400 bg-gradient-to-b from-[#141204] via-[#090b0a] to-[#040805] p-6 text-center shadow-[0_0_50px_rgba(245,184,0,0.4)]">
            <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl border-2 border-amber-400 bg-amber-500/20 text-amber-300 shadow-[0_0_20px_rgba(245,184,0,0.5)]">
              <Trophy className="h-8 w-8 text-amber-400" />
            </div>

            <div className="inline-block rounded-full border border-amber-400/50 bg-amber-400/10 px-3 py-1 text-xs font-black uppercase tracking-wider text-amber-300 mb-2">
              ★ JACKPOT CONQUISTADO ★
            </div>

            <h2 className="text-2xl sm:text-3xl font-black text-white mb-2">
              VOCÊ QUEBROU O COFRE!
            </h2>
            <p className="text-xs sm:text-sm text-[#9BB0A5] mb-5">
              Parabéns! Você acertou a bolada máxima e conquistou o grande prêmio do Cyber Matrix!
            </p>

            <div className="space-y-2.5 rounded-xl border border-amber-500/30 bg-black/60 p-4 text-left mb-6">
              <div className="flex items-center justify-between text-xs text-[#9BB0A5]">
                <span>Prêmio Total Acumulado:</span>
                <span className="font-bold text-white tabular-nums">
                  {(jackpotWinModal.totalPotCents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} MXC
                </span>
              </div>
              <div className="flex items-center justify-between text-xs text-emerald-400 border-t border-white/10 pt-2">
                <span className="font-bold">Seu Prêmio (70%):</span>
                <div className="text-right">
                  <span className="text-base font-black text-emerald-300 tabular-nums block">
                    +{(jackpotWinModal.playerPrizeCents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} MXC
                  </span>
                  <span className="text-[10px] text-emerald-400/80 tabular-nums">
                    ≈ {(jackpotWinModal.playerPrizeCents / 100000).toFixed(3)} XNO
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between text-[11px] text-[#9BB0A5] border-t border-white/10 pt-2">
                <span>Reserva do Cassino (30%):</span>
                <span className="tabular-nums">
                  {(jackpotWinModal.casinoShareCents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} MXC
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setJackpotWinModal(null)}
              className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 text-black font-extrabold text-sm py-2.5 shadow-[0_0_20px_rgba(245,184,0,0.5)] hover:brightness-110 transition-all cursor-pointer"
            >
              RECEBER PRÊMIO & CONTINUAR
            </button>
          </div>
        </div>
      )}

      <ProvablyFairModal
        isOpen={fairOpen}
        onClose={() => setFairOpen(false)}
        serverSeed={lastSeedInfo?.serverSeed}
        serverSeedHash={lastSeedInfo?.serverSeedHash}
        roundSummary={`Slots (${activeMachineMeta.name})`}
      />
    </div>
  );
};

export default SlotsGame;
