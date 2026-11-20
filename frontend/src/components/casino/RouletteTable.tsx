'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import confetti from 'canvas-confetti';
import { useReducedMotion } from '../../lib/motion';
import { useCasinoStore } from '../../lib/store';
import apiRequest from '../../lib/api';
import sounds from '../../lib/sound';
import haptics from '../../lib/haptics';
import { gameLabel } from '../../lib/catalog';
import { useI18n } from '../../lib/i18n/I18nProvider';
import ProvablyFairModal from '../ui/ProvablyFairModal';
import RouletteWheel, {
  DEFLECTOR_RADIUS,
  POCKET_RADIUS,
  TRACK_RADIUS,
  WHEEL_VIEWBOX,
} from './RouletteWheel';
import { RotateCw, Trash2, RotateCcw, Undo2, ShieldCheck, Sparkles } from 'lucide-react';

export interface BetItem {
  type: string;
  value: any;
  amountCents: number;
}

const RED_NUMS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

const EUROPEAN_POCKETS = [
  '0', '32', '15', '19', '4', '21', '2', '25', '17', '34', '6', '27', '13',
  '36', '11', '30', '8', '23', '10', '5', '24', '16', '33', '1', '20', '14',
  '31', '9', '22', '18', '29', '7', '28', '12', '35', '3', '26',
];

const AMERICAN_POCKETS = [
  '0', '28', '9', '26', '30', '11', '7', '20', '32', '17', '5', '22', '34',
  '15', '3', '24', '36', '13', '1', '00', '27', '10', '25', '29', '12', '8',
  '19', '31', '18', '6', '21', '33', '16', '4', '23', '35', '14', '2',
];

export const RouletteTable: React.FC<{ initialVariant?: string }> = ({
  initialVariant = 'european',
}) => {
  const { mode, fetchWallet, token, clientSeed } = useCasinoStore();
  const { locale, t, formatMxc, formatNumber } = useI18n();
  const reducedMotion = useReducedMotion();
  const [variant, setVariant] = useState<'european' | 'american' | 'speed'>(
    (initialVariant === 'american' || initialVariant === 'speed'
      ? initialVariant
      : 'european') as any
  );
  const [visualStyle, setVisualStyle] = useState<'neon' | 'holo' | 'classic' | 'retro'>('neon');
  const [mobileSelection, setMobileSelection] = useState('straight:0');
  const [chipAmount, setChipAmount] = useState<number>(500);
  const [bets, setBets] = useState<BetItem[]>([]);
  const [betStack, setBetStack] = useState<{ type: string; value: any; amountCents: number }[]>([]);
  const [lastSpinBets, setLastSpinBets] = useState<BetItem[]>([]);
  const [spinning, setSpinning] = useState(false);
  const [landedPocketIdx, setLandedPocketIdx] = useState<number | null>(null);
  const [lastResult, setLastResult] = useState<any | null>(null);
  const [history, setHistory] = useState<{ num: string; color: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [fairOpen, setFairOpen] = useState(false);

  const pockets = variant === 'american' ? AMERICAN_POCKETS : EUROPEAN_POCKETS;
  const sliceAngle = 360 / pockets.length;

  const wheelEl = useRef<HTMLDivElement>(null);
  const orbitEl = useRef<HTMLDivElement>(null);
  const ballEl = useRef<HTMLDivElement>(null);
  const shadowEl = useRef<HTMLDivElement>(null);
  const trailEl = useRef<HTMLDivElement>(null);
  const wheelAngle = useRef(0);
  const frame = useRef(0);
  const revealTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const place = useCallback((wheel: number, ball: number, radius: number, speed = 0) => {
    if (wheelEl.current) wheelEl.current.style.transform = `rotate(${wheel}deg)`;
    if (orbitEl.current) orbitEl.current.style.transform = `rotate(${ball}deg)`;
    const topPct = 50 - (radius / WHEEL_VIEWBOX) * 100;
    if (ballEl.current) ballEl.current.style.top = `${topPct}%`;

    const elev = Math.max(0, Math.min(1, (radius - POCKET_RADIUS) / (TRACK_RADIUS - POCKET_RADIUS)));
    if (shadowEl.current) {
      shadowEl.current.style.top = `${topPct + 0.55 + elev * 1.15}%`;
      shadowEl.current.style.transform = `translate(${-46 + elev * 12}%, -46%) scale(${1.04 + elev * 0.28})`;
      shadowEl.current.style.opacity = String((0.7 - elev * 0.22).toFixed(3));
    }
    if (trailEl.current) {
      trailEl.current.style.setProperty('--ball-top', `${topPct}%`);
      trailEl.current.style.opacity = String(Math.max(0, Math.min(0.85, speed * 0.92)).toFixed(3));
    }
  }, []);

  useEffect(() => {
    wheelAngle.current = 0;
    setLandedPocketIdx(null);
    place(0, 0, TRACK_RADIUS, 0);
  }, [variant, place]);

  useEffect(() => () => {
    cancelAnimationFrame(frame.current);
    if (revealTimer.current) clearTimeout(revealTimer.current);
    sounds.stopRouletteRoll();
  }, []);

  const animateSpin = (pocketIdx: number, onLanded: () => void, onDone: () => void) => {
    const fast = variant === 'speed';
    const duration = fast ? 2600 : 5400;
    const landAt = duration * 0.7;
    const startWheel = wheelAngle.current;
    const desired = (360 - ((pocketIdx * sliceAngle) % 360)) % 360;
    const current = ((startWheel % 360) + 360) % 360;
    const endWheel = startWheel + 360 * (fast ? 2 : 3) + ((desired - current + 360) % 360);
    const wheelAt = (ms: number) => startWheel + (endWheel - startWheel) * (1 - (1 - Math.min(1, ms / duration)) ** 3);
    const landBall = wheelAt(landAt) - endWheel;
    const travel = landBall - 360 * (fast ? 3 : 6);
    const ballEase = (u: number) => 0.86 * (1 - (1 - u) ** 2.6) + 0.14 * u;
    const started = performance.now();
    let lastPocket = 0;
    let landed = false;
    sounds.startRouletteRoll();

    const step = (now: number) => {
      const ms = now - started;
      const wheel = wheelAt(ms);
      let ball: number;
      let radius: number;
      let trailSpeed = 0;
      if (ms < landAt) {
        const u = ms / landAt;
        ball = travel * ballEase(u);
        const dropStart = 0.48;
        if (u < dropStart) {
          radius = TRACK_RADIUS;
        } else {
          const inward = (u - dropStart) / (1 - dropStart);
          const baseRadius = TRACK_RADIUS - (TRACK_RADIUS - POCKET_RADIUS) * inward ** 1.85;
          const deflectorBounce = 7.5 * Math.abs(Math.sin(inward * Math.PI * 3)) * (1 - inward);
          radius = Math.min(TRACK_RADIUS, Math.max(POCKET_RADIUS - 2, baseRadius + (inward > 0.12 && baseRadius > DEFLECTOR_RADIUS - 32 ? deflectorBounce : 0)));
        }
        const speed = 1 - u;
        trailSpeed = speed;
        sounds.setRouletteRoll(speed);
        const pocket = Math.floor((ball - wheel) / sliceAngle);
        if (pocket !== lastPocket) {
          lastPocket = pocket;
          sounds.playBallTick(720 + 480 * speed);
        }
      } else {
        if (!landed) {
          landed = true;
          sounds.stopRouletteRoll();
          sounds.playBallDrop();
          haptics.cardDeal();
          setLandedPocketIdx(pocketIdx);
          onLanded();
        }
        const seconds = (ms - landAt) / 1000;
        const rattle = 2.4 * Math.exp(-7.5 * seconds) * Math.sin(24 * seconds);
        ball = wheel - endWheel + rattle;
        radius = POCKET_RADIUS + 11 * Math.exp(-6.5 * seconds) * Math.abs(Math.cos(16 * seconds));
      }
      place(wheel, ball, radius, trailSpeed);
      if (ms < duration) {
        frame.current = requestAnimationFrame(step);
      } else {
        wheelAngle.current = endWheel;
        place(endWheel, 0, POCKET_RADIUS, 0);
        onDone();
      }
    };
    frame.current = requestAnimationFrame(step);
  };

  useEffect(() => {
    if (!token) return;
    apiRequest('/games/history?limit=40')
      .then((res) => {
        const rouletteRounds = (res.rounds || [])
          .filter((r: any) => r.gameType === 'ROULETTE' && r.roundData?.winningNumber !== undefined)
          .slice(0, 15)
          .map((r: any) => ({
            num: String(r.roundData.winningNumber),
            color: r.roundData.color || 'green',
          }));
        if (rouletteRounds.length > 0) {
          setHistory(rouletteRounds);
        }
      })
      .catch(() => {});
  }, [token]);

  const totalBetCents = bets.reduce((sum, b) => sum + b.amountCents, 0);

  const addBet = (type: string, value: any, amount = chipAmount) => {
    sounds.playChip();
    setBetStack((prev) => [...prev, { type, value, amountCents: amount }]);
    setBets((prev) => {
      const existingIdx = prev.findIndex(
        (b) => b.type === type && JSON.stringify(b.value) === JSON.stringify(value)
      );
      if (existingIdx >= 0) {
        const copy = [...prev];
        copy[existingIdx] = { ...copy[existingIdx], amountCents: copy[existingIdx].amountCents + amount };
        return copy;
      }
      return [...prev, { type, value, amountCents: amount }];
    });
  };

  const addBatchBets = (items: { type: string; value: any }[]) => {
    items.forEach((it) => addBet(it.type, it.value, chipAmount));
  };

  const undoLastBet = () => {
    if (betStack.length === 0) return;
    sounds.playClick();
    const last = betStack[betStack.length - 1];
    setBetStack((prev) => prev.slice(0, -1));
    setBets((prev) =>
      prev
        .map((b) =>
          b.type === last.type && JSON.stringify(b.value) === JSON.stringify(last.value)
            ? { ...b, amountCents: b.amountCents - last.amountCents }
            : b
        )
        .filter((b) => b.amountCents > 0)
    );
  };

  const getBetForSlot = (type: string, value: any) => {
    const found = bets.find(
      (b) => b.type === type && JSON.stringify(b.value) === JSON.stringify(value)
    );
    return found ? found.amountCents : 0;
  };

  const clearBets = () => {
    sounds.playClick();
    setBets([]);
    setBetStack([]);
  };

  const doubleBets = () => {
    sounds.playChip();
    setBets((prev) => prev.map((b) => ({ ...b, amountCents: b.amountCents * 2 })));
  };

  const rebetLast = () => {
    if (lastSpinBets.length === 0) return;
    sounds.playChip();
    setBets(lastSpinBets.map((b) => ({ ...b })));
    setBetStack([]);
  };

  const handleSpin = async () => {
    if (bets.length === 0) {
      setError(t.roulette.needChipErr);
      return;
    }
    sounds.playChip();
    setSpinning(true);
    setLandedPocketIdx(null);
    setError(null);
    setLastResult(null);
    setLastSpinBets(bets.map((b) => ({ ...b })));

    try {
      const res = await apiRequest('/games/roulette/spin', {
        method: 'POST',
        body: JSON.stringify({
          mode,
          variant,
          bets,
          clientSeed,
        }),
      });

      const winningNum = String(res.spinResult.winningNumber);
      const winningColor = res.spinResult.color;
      const pocketIdx = Math.max(0, pockets.indexOf(winningNum));

      const reveal = () => {
        setLastResult(res.spinResult);
        setHistory((prev) => [{ num: winningNum, color: winningColor }, ...prev.slice(0, 14)]);
        void fetchWallet();

        if (res.spinResult.totalWinCents > 0) {
          const big = res.spinResult.totalWinCents >= res.spinResult.totalBetCents * 10;
          if (big) sounds.playBigWin();
          else sounds.playWin();
          haptics.win();
          if (!reducedMotion && big) {
            confetti({
              particleCount: 80,
              spread: 75,
              origin: { y: 0.6 },
              colors: ['#00FF41', '#00D9FF', '#F5B800'],
            });
          }
        } else {
          sounds.playLoss();
        }
      };

      if (reducedMotion) {
        const desired = (360 - ((pocketIdx * sliceAngle) % 360)) % 360;
        wheelAngle.current = desired;
        place(desired, 0, POCKET_RADIUS, 0);
        setLandedPocketIdx(pocketIdx);
        reveal();
        setSpinning(false);
        return;
      }

      animateSpin(
        pocketIdx,
        () => { revealTimer.current = setTimeout(reveal, 550); },
        () => setSpinning(false),
      );
    } catch (err: any) {
      sounds.playError();
      setError(err.message || t.roulette.spinFailErr);
      setSpinning(false);
    }
  };

  const getThemeClass = () => {
    switch (visualStyle) {
      case 'holo':
        return 'border-[#00d9ff]/60 bg-[#00101c]/90 text-[#00d9ff] shadow-neon-cyan';
      case 'classic':
        return 'border-[#b8860b]/70 bg-[#0d2e18]/90 text-amber-200';
      case 'retro':
        return 'border-amber-600/70 bg-[#170e06]/90 text-amber-400';
      case 'neon':
      default:
        return 'border-[#00ff41]/40 bg-[#050a07]/95 text-[#00ff41] shadow-neon-green';
    }
  };

  const totalHist = history.length;
  const redPct = totalHist > 0 ? Math.round((history.filter((h) => h.color === 'red').length / totalHist) * 100) : 48;
  const blackPct = totalHist > 0 ? Math.round((history.filter((h) => h.color === 'black').length / totalHist) * 100) : 48;
  const greenPct = totalHist > 0 ? Math.max(0, 100 - redPct - blackPct) : 4;

  const betName = (type: string) => t.roulette.betNames[type] ?? type;

  const outsideBets = [
    { type: 'low', val: '1-18', label: t.roulette.outside.low },
    { type: 'even', val: 'even', label: t.roulette.outside.even },
    { type: 'red', val: 'red', label: t.roulette.outside.red, colorClass: 'text-rose-400 border-rose-500/50' },
    { type: 'black', val: 'black', label: t.roulette.outside.black, colorClass: 'text-white border-zinc-500' },
    { type: 'odd', val: 'odd', label: t.roulette.outside.odd },
    { type: 'high', val: '19-36', label: t.roulette.outside.high },
  ];

  return (
    <div className="space-y-3">
      {error && (
        <div role="alert" className="p-3 bg-rose-950/80 border border-rose-500/70 rounded-lg text-rose-300 text-xs">
          {error}
        </div>
      )}

      <div className="matrix-roulette-cockpit">
        <div className={`matrix-stage matrix-wheel-stage ${getThemeClass()}`}>
          <div className="matrix-wheel-topbar" aria-live="polite">
            <div className="flex items-center gap-2 text-xs text-[#c7d7cd] tracking-wider uppercase font-semibold">
              <span
                className={`inline-block w-2 h-2 rounded-full ${
                  spinning
                    ? 'bg-[#00ff41] shadow-[0_0_8px_#00ff41] animate-pulse'
                    : lastResult
                    ? 'bg-[#edcf85]'
                    : 'bg-[#6c8277]'
                }`}
                aria-hidden="true"
              />
              <span>
                {spinning && landedPocketIdx === null
                  ? t.roulette.statusRolling
                  : landedPocketIdx !== null && spinning
                  ? t.roulette.statusSettling
                  : lastResult
                  ? t.roulette.statusLanded
                  : t.roulette.statusReady}
              </span>
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-black/45 border border-white/15 text-[#e6d5a3] tabular-nums">
              {variant === 'american'
                ? t.roulette.americanTag
                : variant === 'speed'
                ? t.roulette.speedTag
                : t.roulette.europeanTag}
            </span>
          </div>

          <div className="matrix-wheel-showcase">
            <RouletteWheel
              pockets={pockets}
              variant={variant}
              visualStyle={visualStyle}
              spinning={spinning}
              landedPocketIdx={landedPocketIdx}
              winningColor={!spinning && lastResult ? lastResult.color : null}
              wheelRef={wheelEl}
              orbitRef={orbitEl}
              ballRef={ballEl}
              shadowRef={shadowEl}
              trailRef={trailEl}
            />
          </div>
        </div>

        <section
          aria-label={t.roulette.telemetryAria}
          aria-live="polite"
          className="matrix-panel matrix-roulette-telemetry"
        >
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="flex items-center gap-3 flex-1 min-w-0">
              {lastResult ? (
                <div
                  key={`${lastResult.serverSeedHash ?? ''}${lastResult.winningNumber}`}
                  className={`roulette-result w-16 h-16 rounded-xl border-2 flex flex-col items-center justify-center font-extrabold shadow-neon-green tabular-nums shrink-0 ${
                    lastResult.color === 'green'
                      ? 'border-emerald-400 bg-gradient-to-b from-emerald-900/95 to-emerald-950 text-emerald-200'
                      : lastResult.color === 'red'
                      ? 'border-rose-500 bg-gradient-to-b from-rose-900/95 to-rose-950 text-rose-200'
                      : 'border-zinc-400 bg-gradient-to-b from-zinc-800 to-black text-white'
                  }`}
                >
                  <span className="text-2xl leading-none">{lastResult.winningNumber}</span>
                  <span className="text-[10px] uppercase tracking-wider mt-0.5 opacity-90">
                    {lastResult.color === 'red' ? t.roulette.red : lastResult.color === 'black' ? t.roulette.black : t.roulette.zero}
                  </span>
                </div>
              ) : (
                <div className="w-16 h-16 rounded-xl border-2 border-dashed border-[#00FF41]/30 bg-black/30 flex flex-col items-center justify-center text-[#9BB0A5] shrink-0">
                  <span className="text-2xl font-bold leading-none">{spinning ? '…' : '–'}</span>
                  <span className="text-[9px] mt-0.5 tracking-wider uppercase opacity-75">
                    {spinning ? t.roulette.spinningShort : t.roulette.waitShort}
                  </span>
                </div>
              )}

              <div className="flex-1 min-w-0">
                {lastResult ? (
                  <div className="space-y-1 tabular-nums">
                    <div className="text-base font-extrabold leading-tight">
                      {lastResult.totalWinCents > 0 ? (
                        <span className="text-[#00ff41]">
                          {t.slots.winLabel} {formatMxc(lastResult.totalWinCents)}
                        </span>
                      ) : (
                        <span className="text-rose-400">{t.roulette.noReturn}</span>
                      )}
                    </div>
                    <div className="text-xs text-[#9BB0A5]">
                      {t.common.totalBet}: {formatMxc(lastResult.totalBetCents ?? 0)}
                    </div>
                    {lastResult.betOutcomes?.some((o: any) => o.won) && (
                      <div className="flex flex-wrap gap-1 text-[10px]">
                        {lastResult.betOutcomes
                          .filter((o: any) => o.won)
                          .slice(0, 4)
                          .map((o: any, idx: number) => (
                            <span
                              key={idx}
                              className="px-1.5 py-0.5 rounded bg-[#00FF41]/15 border border-[#00FF41]/40 text-[#00FF41]"
                            >
                              {betName(o.bet.type)} (+{formatNumber(o.payoutCents / 100, { minimumFractionDigits: 2 })})
                            </span>
                          ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-[#eefaf1]">
                      {spinning ? t.roulette.wheelSpinningTitle : t.roulette.wheelIdleTitle}
                    </p>
                    <p className="text-xs text-[#9BB0A5]">
                      {spinning ? t.roulette.wheelSpinningCopy : t.roulette.wheelIdleCopy}
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="sm:max-w-[21rem] w-full space-y-1.5 shrink-0">
              <div className="space-y-1 text-[10px] text-[#9BB0A5] tabular-nums bg-black/35 border border-white/10 rounded-lg px-2.5 py-1.5">
                <div className="flex justify-between font-medium">
                  <span className="text-rose-400">{t.roulette.red} {redPct}%</span>
                  <span className="text-emerald-400">{t.roulette.zero} {greenPct}%</span>
                  <span className="text-gray-200">{t.roulette.black} {blackPct}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full overflow-hidden flex bg-zinc-900">
                  <div style={{ width: `${redPct}%` }} className="bg-rose-500 transition-[width]" />
                  <div style={{ width: `${greenPct}%` }} className="bg-emerald-400 transition-[width]" />
                  <div style={{ width: `${blackPct}%` }} className="bg-zinc-400 transition-[width]" />
                </div>
              </div>

              {history.length > 0 && (
                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pt-0.5" aria-label={t.roulette.recentAria}>
                  {history.slice(0, 12).map((h, idx) => (
                    <div
                      key={idx}
                      className={`w-7 h-7 rounded-md flex items-center justify-center font-bold text-[11px] border shrink-0 tabular-nums ${
                        idx === 0 ? 'ring-1 ring-[#edcf85]/80' : ''
                      } ${
                        h.color === 'red'
                          ? 'bg-rose-950/90 border-rose-500/70 text-rose-300'
                          : h.color === 'black'
                          ? 'bg-zinc-900 border-zinc-500 text-white'
                          : 'bg-emerald-950 border-emerald-500 text-emerald-300'
                      }`}
                    >
                      {h.num}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        <div className="matrix-roulette-play min-w-0 space-y-2.5">
          <section className="lg:hidden matrix-panel">
            <label htmlFor="roulette-pocket" className="text-sm">{t.roulette.mobileFieldLabel}</label>
            <div className="mt-1 flex gap-2">
              <select id="roulette-pocket" className="matrix-input focus-ring" value={mobileSelection} disabled={spinning}
                onChange={event => setMobileSelection(event.target.value)}>
                <optgroup label={t.roulette.mobileNumbersGroup}>
                  {(variant === 'american' ? ['00'] : []).concat(Array.from({ length: 37 }, (_, index) => String(index))).map(n =>
                    <option key={n} value={`straight:${n}`}>{n}</option>)}
                </optgroup>
                <optgroup label={t.roulette.mobileGroupsGroup}>
                  {outsideBets.map(b => <option key={b.type} value={`${b.type}:${b.val}`}>{b.label}</option>)}
                  {[1, 2, 3].map(n => <option key={n} value={`column:${n}`}>{t.roulette.columnPrefix} {n}</option>)}
                  {t.roulette.dozenLabels.map((lbl, idx) => <option key={idx} value={`dozen:${idx + 1}`}>{lbl}</option>)}
                </optgroup>
              </select>
              <button type="button" className="matrix-choice focus-ring" disabled={spinning} onClick={() => {
                const [type, value] = mobileSelection.split(':');
                addBet(type, type === 'column' || type === 'dozen' ? Number(value) : value);
              }}>{t.roulette.addChipBtn}</button>
            </div>
          </section>

          <div className="hidden lg:block cyber-panel matrix-roulette-felt border border-[#00ff41]/35 rounded-xl p-3 shadow-neon-green">
            <div className="space-y-1">
              <div className="flex">
                <div className="w-11 flex flex-col gap-1 mr-1">
                  <button
                    type="button"
                    disabled={spinning}
                    onClick={() => addBet('straight', '0')}
                    className={`flex-1 bg-emerald-950 border rounded hover:bg-emerald-900 flex flex-col items-center justify-center p-1 relative text-emerald-300 font-bold text-sm transition-colors focus-ring cursor-pointer ${
                      !spinning && lastResult?.winningNumber === '0'
                        ? 'border-[#00FF41] ring-2 ring-[#00FF41]'
                        : 'border-emerald-500/80'
                    }`}
                  >
                    0
                    {getBetForSlot('straight', '0') > 0 && (
                      <span className="bet-badge absolute -top-1 -right-1 px-1 bg-[#00ff41] text-black text-[9px] font-bold rounded-full tabular-nums">
                        {getBetForSlot('straight', '0') / 100}
                      </span>
                    )}
                  </button>
                  {variant === 'american' && (
                    <button
                      type="button"
                      disabled={spinning}
                      onClick={() => addBet('straight', '00')}
                      className={`flex-1 bg-emerald-950 border rounded hover:bg-emerald-900 flex flex-col items-center justify-center p-1 relative text-emerald-300 font-bold text-sm transition-colors focus-ring cursor-pointer ${
                        !spinning && lastResult?.winningNumber === '00'
                          ? 'border-[#00FF41] ring-2 ring-[#00FF41]'
                          : 'border-emerald-500/80'
                      }`}
                    >
                      00
                      {getBetForSlot('straight', '00') > 0 && (
                        <span className="bet-badge absolute -top-1 -right-1 px-1 bg-[#00ff41] text-black text-[9px] font-bold rounded-full tabular-nums">
                          {getBetForSlot('straight', '00') / 100}
                        </span>
                      )}
                    </button>
                  )}
                </div>

                <div className="flex-1 grid grid-cols-12 gap-1">
                  {[
                    [3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36],
                    [2, 5, 8, 11, 14, 17, 20, 23, 26, 29, 32, 35],
                    [1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 31, 34],
                  ].flat().map((num) => {
                    const isRed = RED_NUMS.has(num);
                    const betVal = getBetForSlot('straight', num.toString());
                    const isWinner = !spinning && lastResult?.winningNumber === num.toString();
                    return (
                      <button
                        key={num}
                        type="button"
                        disabled={spinning}
                        onClick={() => addBet('straight', num.toString())}
                        className={`h-9 rounded border flex flex-col items-center justify-center relative font-bold text-xs tabular-nums transition-colors focus-ring cursor-pointer ${
                          isWinner ? 'ring-2 ring-[#00FF41] border-[#00FF41] shadow-neon-green z-10' : ''
                        } ${
                          isRed
                            ? 'bg-rose-950/85 border-rose-500/80 text-rose-300 hover:bg-rose-900'
                            : 'bg-zinc-900 border-zinc-600 text-white hover:bg-zinc-800'
                        }`}
                      >
                        {num}
                        {betVal > 0 && (
                          <span className="bet-badge absolute -top-1 -right-1 px-1 bg-[#00ff41] text-black text-[9px] font-bold rounded-full">
                            {betVal / 100}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="w-11 flex flex-col gap-1 ml-1">
                  {[3, 2, 1].map((col) => (
                    <button
                      key={col}
                      type="button"
                      disabled={spinning}
                      onClick={() => addBet('column', col)}
                      className="flex-1 bg-[#080E0B] border border-[#00FF41]/25 rounded hover:border-[#00ff41] text-[10px] text-[#F2F7F4] font-bold relative transition-colors focus-ring cursor-pointer"
                    >
                      2:1
                      {getBetForSlot('column', col) > 0 && (
                        <span className="bet-badge absolute -top-1 -right-1 px-1 bg-[#00ff41] text-black text-[9px] font-bold rounded-full tabular-nums">
                          {getBetForSlot('column', col) / 100}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-12 gap-1 pl-[3rem] pr-[3rem]">
                {Array.from({ length: 12 }, (_, k) => {
                  const street = [k * 3 + 1, k * 3 + 2, k * 3 + 3];
                  const val = getBetForSlot('street', street);
                  return (
                    <button
                      key={k}
                      type="button"
                      disabled={spinning}
                      onClick={() => addBet('street', street)}
                      title={`${t.roulette.streetTitlePrefix} ${street[0]}–${street[2]} ${t.roulette.streetTitleSuffix}`}
                      aria-label={`${t.roulette.streetTitlePrefix} ${street[0]}–${street[2]}`}
                      className="py-1 bg-[#080E0B] border border-[#00FF41]/20 rounded hover:border-[#00d9ff] text-[9px] text-[#9BB0A5] hover:text-[#00d9ff] relative transition-colors focus-ring cursor-pointer"
                    >
                      {t.roulette.streetShort}
                      {val > 0 && (
                        <span className="bet-badge absolute -top-1 -right-1 px-1 bg-[#00d9ff] text-black text-[8px] font-bold rounded-full tabular-nums">
                          {val / 100}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-3 gap-1 pl-[3rem] pr-[3rem]">
                {t.roulette.dozenLabels.map((label, idx) => {
                  const val = idx + 1;
                  return (
                    <button
                      key={val}
                      type="button"
                      disabled={spinning}
                      onClick={() => addBet('dozen', val)}
                      className="py-1.5 bg-[#080E0B] border border-[#00FF41]/25 rounded hover:border-[#00ff41] text-xs text-[#F2F7F4] font-bold relative transition-colors focus-ring cursor-pointer"
                    >
                      {label}
                      {getBetForSlot('dozen', val) > 0 && (
                        <span className="bet-badge absolute -top-1 -right-1 px-1 bg-[#00ff41] text-black text-[9px] font-bold rounded-full tabular-nums">
                          {getBetForSlot('dozen', val) / 100}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-6 gap-1 pl-[3rem] pr-[3rem]">
                {outsideBets.map((b) => (
                  <button
                    key={b.type}
                    type="button"
                    disabled={spinning}
                    onClick={() => addBet(b.type, b.val)}
                    className={`py-2 bg-[#080E0B] border rounded hover:border-[#00ff41] text-xs font-bold relative transition-colors focus-ring cursor-pointer ${
                      b.colorClass || 'border-[#00FF41]/25 text-[#F2F7F4]'
                    }`}
                  >
                    {b.label}
                    {getBetForSlot(b.type, b.val) > 0 && (
                      <span className="bet-badge absolute -top-1 -right-1 px-1 bg-[#00ff41] text-black text-[9px] font-bold rounded-full tabular-nums">
                        {getBetForSlot(b.type, b.val) / 100}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <section aria-label={t.roulette.boardAria} className="matrix-panel matrix-roulette-controls space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5" aria-label={t.roulette.chipLabel}>
                <span className="text-xs text-[#9BB0A5] mr-1">{t.roulette.chipLabel}</span>
                {[
                  { val: 100, label: '1' },
                  { val: 500, label: '5' },
                  { val: 1000, label: '10' },
                  { val: 2500, label: '25' },
                  { val: 10000, label: '100' },
                ].map((c) => (
                  <button
                    key={c.val}
                    type="button"
                    disabled={spinning}
                    aria-pressed={chipAmount === c.val}
                    onClick={() => {
                      sounds.playChip();
                      setChipAmount(c.val);
                    }}
                    className={`w-11 h-11 lg:w-10 lg:h-10 rounded-full border-2 font-bold text-xs flex flex-col items-center justify-center transition-colors tabular-nums focus-ring cursor-pointer ${
                      chipAmount === c.val
                        ? 'border-[#00ff41] bg-[#00ff41]/25 text-[#00ff41] shadow-neon-green'
                        : 'border-[#00FF41]/25 bg-[#080E0B] text-[#F2F7F4] hover:border-[#00FF41]/60'
                    }`}
                  >
                    <span>{c.label}</span>
                    <span className="text-[7px] text-[#9BB0A5] leading-none">MXC</span>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={undoLastBet}
                  disabled={spinning || betStack.length === 0}
                  className="min-h-[44px] lg:min-h-[38px] px-2.5 py-1.5 border border-[#00FF41]/25 text-[#F2F7F4] rounded-lg text-xs hover:border-[#00FF41] disabled:opacity-40 flex items-center gap-1 transition-colors focus-ring cursor-pointer"
                >
                  <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t.roulette.undoBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={rebetLast}
                  disabled={spinning || lastSpinBets.length === 0}
                  className="min-h-[44px] lg:min-h-[38px] px-2.5 py-1.5 border border-[#00FF41]/25 text-[#F2F7F4] rounded-lg text-xs hover:border-[#00ff41] hover:text-[#00ff41] disabled:opacity-40 flex items-center gap-1 transition-colors focus-ring cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t.roulette.rebetBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={clearBets}
                  disabled={spinning || bets.length === 0}
                  className="min-h-[44px] lg:min-h-[38px] px-2.5 py-1.5 border border-rose-500/50 text-rose-400 rounded-lg text-xs hover:bg-rose-500/10 disabled:opacity-40 flex items-center gap-1 transition-colors focus-ring cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t.roulette.clearBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={doubleBets}
                  disabled={spinning || bets.length === 0}
                  className="min-h-[44px] lg:min-h-[38px] px-3 py-1.5 border border-[#00d9ff]/50 text-[#00d9ff] rounded-lg text-xs hover:bg-[#00d9ff]/10 disabled:opacity-40 font-bold transition-colors focus-ring cursor-pointer"
                >
                  2X
                </button>
              </div>
            </div>

            {bets.length > 0 && (
              <details className="rounded-lg border border-emerald-900 bg-[#0a1510] px-3 text-xs">
                <summary className="focus-ring flex min-h-9 cursor-pointer items-center font-semibold">
                  {t.roulette.checkPrefix} {bets.length} {bets.length === 1 ? t.roulette.betsSummarySingular : t.roulette.betsSummaryPlural} · {formatMxc(totalBetCents)}
                </summary>
                <ul className="space-y-1 border-t border-emerald-900 py-1.5 text-[#abbeb3] max-h-28 overflow-y-auto">
                  {bets.map((bet) => (
                    <li key={`${bet.type}:${String(bet.value)}`} className="flex flex-wrap justify-between gap-x-3">
                      <span>{betName(bet.type)}{['red', 'black', 'even', 'odd', 'low', 'high'].includes(bet.type) ? '' : ` ${Array.isArray(bet.value) ? bet.value.join(', ') : String(bet.value)}`}</span>
                      <span>{formatMxc(bet.amountCents)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}

            <div className="matrix-roulette-submit" data-floating={!!token && bets.length > 0}>
              <div className="matrix-metrics tabular-nums" role="status">
                <div className="text-[10px] text-[#9BB0A5]">{t.common.totalBet}</div>
                <div className="text-sm font-extrabold text-[#00ff41]">
                  {formatMxc(totalBetCents)}
                </div>
              </div>

              <button
                type="button"
                onClick={handleSpin}
                disabled={spinning || bets.length === 0}
                className="matrix-primary focus-ring w-full"
              >
                <RotateCw className={`w-4 h-4 ${spinning ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>{spinning ? t.roulette.spinningBtn : t.roulette.spinBtn}</span>
              </button>
            </div>
          </section>
        </div>
      </div>

      <div className="matrix-roulette-extras">
        <details className="matrix-settings matrix-panel">
          <summary className="focus-ring">{t.roulette.advancedBetsSummary}</summary>
          <div className="flex items-center gap-2 px-3.5 py-2.5 cyber-panel rounded-xl text-[11px] overflow-x-auto no-scrollbar">
            <span className="text-[#9BB0A5] flex items-center gap-1 shrink-0 mr-1">
              <Sparkles className="w-3.5 h-3.5 text-[#00D9FF]" aria-hidden="true" />
              <span>{t.roulette.calledBetsLabel}</span>
            </span>
            {[
              {
                label: 'Voisins du Zéro',
                items: [
                  { type: 'split', value: [0, 2] },
                  { type: 'split', value: [4, 7] },
                  { type: 'split', value: [12, 15] },
                  { type: 'split', value: [18, 21] },
                  { type: 'split', value: [19, 22] },
                  { type: 'corner', value: [25, 26, 28, 29] },
                  { type: 'split', value: [32, 35] },
                ],
              },
              {
                label: 'Tiers du Cylindre',
                items: [
                  { type: 'split', value: [5, 8] },
                  { type: 'split', value: [10, 11] },
                  { type: 'split', value: [13, 16] },
                  { type: 'split', value: [23, 24] },
                  { type: 'split', value: [27, 30] },
                  { type: 'split', value: [33, 36] },
                ],
              },
              {
                label: 'Orphelins',
                items: [
                  { type: 'straight', value: '1' },
                  { type: 'split', value: [6, 9] },
                  { type: 'split', value: [14, 17] },
                  { type: 'split', value: [17, 20] },
                  { type: 'split', value: [31, 34] },
                ],
              },
              {
                label: t.roulette.neighborsLabel,
                items: [
                  { type: 'straight', value: '0' },
                  { type: 'straight', value: '32' },
                  { type: 'straight', value: '15' },
                  { type: 'straight', value: '26' },
                  { type: 'straight', value: '3' },
                ],
              },
            ].map((call) => (
              <button
                key={call.label}
                type="button"
                disabled={spinning}
                onClick={() => addBatchBets(call.items)}
                className="min-h-[36px] shrink-0 px-3 py-1 rounded-lg border border-[#00FF41]/25 text-[#F2F7F4] hover:border-[#00FF41] hover:text-[#00FF41] transition-colors focus-ring cursor-pointer"
              >
                {call.label}
              </button>
            ))}
          </div>
        </details>

        <details className="matrix-settings matrix-panel">
          <summary className="focus-ring">{t.roulette.optionsSummary}</summary>
          <div className="matrix-table-settings">
            <div className="matrix-inline-options">
              <span className="text-[#9BB0A5] shrink-0 mr-1">{t.roulette.variantLabel}</span>
              {[
                { id: 'european', label: t.roulette.variants.european },
                { id: 'american', label: t.roulette.variants.american },
                { id: 'speed', label: t.roulette.variants.speed },
              ].map((v) => (
                <button
                  key={v.id}
                  type="button"
                  disabled={spinning}
                  onClick={() => {
                    sounds.playClick();
                    setMobileSelection('straight:0');
                    setVariant(v.id as any);
                    setBets([]);
                    setBetStack([]);
                  }}
                  className={`min-h-[38px] shrink-0 px-3 py-1.5 rounded-lg border transition-colors focus-ring cursor-pointer ${
                    variant === v.id
                      ? 'border-[#00ff41] bg-[#00ff41]/18 text-[#00ff41] font-bold'
                      : 'border-[#00FF41]/15 text-[#9BB0A5] hover:text-white'
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>

            <div className="matrix-inline-options">
              <span className="text-[#9BB0A5] shrink-0">{t.roulette.styleLabel}</span>
              {[
                { id: 'neon', label: t.roulette.styles.neon },
                { id: 'holo', label: t.roulette.styles.holo },
                { id: 'classic', label: t.roulette.styles.classic },
                { id: 'retro', label: t.roulette.styles.retro },
              ].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setVisualStyle(s.id as any)}
                  className={`min-h-[36px] shrink-0 px-2.5 py-1 rounded-lg border text-[11px] transition-colors focus-ring cursor-pointer ${
                    visualStyle === s.id
                      ? 'border-[#00ff41] bg-[#00ff41]/15 text-[#00ff41] font-bold'
                      : 'border-[#00FF41]/20 text-[#9BB0A5] hover:text-white'
                  }`}
                >
                  {s.label}
                </button>
              ))}

              {lastResult?.serverSeedHash && (
                <button
                  type="button"
                  onClick={() => setFairOpen(true)}
                  className="min-h-[36px] shrink-0 ml-1 px-2.5 py-1 rounded-lg border border-[#00D9FF]/40 bg-[#00D9FF]/10 text-[#00D9FF] text-[11px] flex items-center gap-1 transition-colors focus-ring cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t.common.roundData}</span>
                </button>
              )}
            </div>
          </div>
        </details>
      </div>

      <ProvablyFairModal
        isOpen={fairOpen}
        onClose={() => setFairOpen(false)}
        serverSeed={lastResult?.serverSeed}
        serverSeedHash={lastResult?.serverSeedHash}
        roundSummary={
          lastResult
            ? `${gameLabel('ROULETTE', locale)} (${t.roulette.variants[variant]}) · #${lastResult.winningNumber}`
            : undefined
        }
      />
    </div>
  );
};

export default RouletteTable;
