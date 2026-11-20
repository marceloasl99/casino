'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion } from 'framer-motion';
import confetti from 'canvas-confetti';
import { useReducedMotion } from '../../lib/motion';
import { useCasinoStore } from '../../lib/store';
import apiRequest from '../../lib/api';
import sounds from '../../lib/sound';
import haptics from '../../lib/haptics';
import { useI18n } from '../../lib/i18n/I18nProvider';
import ProvablyFairModal from '../ui/ProvablyFairModal';
import CountUp from '../fx/CountUp';
import { Play, Shield, Split, Zap, Flag, ShieldCheck, RotateCcw, Plus, Minus } from 'lucide-react';

interface Card {
  suit: string;
  value: string;
  weight: number;
}

interface PlayerHand {
  cards: Card[];
  betCents: number;
  status: string;
  score: number;
  isSoft: boolean;
  payoutCents: number;
}

const DEAL_STEP = 0.14;
const DRAW_STEP = 0.32;

interface BlackjackState {
  sessionId: string;
  variant: 'classic' | 'multihand' | 'surrender';
  mode: 'DEMO' | 'REAL';
  dealerCards: Card[];
  dealerHidden: boolean;
  dealerScore: number;
  hands: PlayerHand[];
  activeHandIndex: number;
  isGameOver: boolean;
  serverSeed?: string;
  serverSeedHash?: string;
  clientSeed?: string;
}

export const BlackjackTable: React.FC<{ initialVariant?: string }> = ({
  initialVariant = 'classic',
}) => {
  const { token, mode, fetchWallet, tableSkin, setTableSkin, clientSeed, addToast } =
    useCasinoStore();
  const { t, formatMxc } = useI18n();
  const reducedMotion = useReducedMotion();
  const [variant, setVariant] = useState<'classic' | 'multihand' | 'surrender'>(
    (initialVariant === 'multihand' || initialVariant === 'surrender'
      ? initialVariant
      : 'classic') as any
  );
  const [chipValue, setChipValue] = useState<number>(1000);
  const [seatCount, setSeatCount] = useState<number>(initialVariant === 'multihand' ? 3 : 1);
  const [handBets, setHandBets] = useState<number[]>(
    initialVariant === 'multihand' ? [1000, 1000, 1000] : [1000]
  );
  const [lastBets, setLastBets] = useState<number[]>([1000]);
  const [game, setGame] = useState<BlackjackState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [terminalLogs, setTerminalLogs] = useState<string[]>([]);
  const [fairOpen, setFairOpen] = useState(false);
  const [settledId, setSettledId] = useState<string | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const sawHidden = useRef<string | null>(null);
  const later = useCallback((callback: () => void, ms: number) => { timers.current.push(setTimeout(callback, ms)); }, []);
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  const addLog = useCallback((msg: string) => {
    setTerminalLogs((prev) => [...prev.slice(-15), `[${new Date().toLocaleTimeString()}] ${msg}`]);
  }, []);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    apiRequest('/games/blackjack/current', { signal: controller.signal }, token)
      .then((res) => {
        if (!controller.signal.aborted && res.session) {
          setGame(res.session);
          setVariant(res.session.variant);
          if (res.session.isGameOver) setSettledId(res.session.sessionId);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [token]);

  useEffect(() => {
    if (variant === 'multihand') {
      setHandBets((prev) => {
        const next: number[] = [];
        for (let i = 0; i < seatCount; i++) {
          next.push(prev[i] || chipValue);
        }
        return next;
      });
    } else {
      setSeatCount(1);
      setHandBets([chipValue]);
    }
  }, [variant, seatCount, chipValue]);

  const celebrateIfBig = useCallback(
    (session: BlackjackState) => {
      const totalBet = session.hands.reduce((a, b) => a + b.betCents, 0);
      const totalPayout = session.hands.reduce((a, b) => a + b.payoutCents, 0);
      const hasBlackjack = session.hands.some(
        (h) => h.cards.length === 2 && h.score === 21 && h.status === 'WON'
      );

      if (totalPayout > totalBet) {
        if (hasBlackjack) sounds.playBigWin();
        else sounds.playWin();
        haptics.win();
        if (!reducedMotion && (hasBlackjack || totalPayout >= totalBet * 2)) {
          confetti({
            particleCount: hasBlackjack ? 85 : 50,
            spread: 70,
            origin: { y: 0.65 },
            colors: ['#00FF41', '#00D9FF', '#F5B800'],
          });
        }
      } else if (totalPayout > 0) {
        sounds.playNotify();
      } else {
        sounds.playLoss();
      }
    },
    [reducedMotion]
  );

  const settle = useCallback(
    (session: BlackjackState, waitMs: number) => {
      if (!session.isGameOver) return;
      later(() => {
        setSettledId(session.sessionId);
        celebrateIfBig(session);
      }, reducedMotion ? 0 : waitMs);
    },
    [later, celebrateIfBig, reducedMotion]
  );

  const handleDeal = useCallback(
    async (overrideBets?: number[]) => {
      if (!token || loading) return;
      sounds.playChip();
      setLoading(true);
      setError(null);
      try {
        const activeBets = (overrideBets || handBets).filter((b) => b > 0);
        if (activeBets.length === 0) throw new Error(t.blackjack.chooseStakeErr);

        setLastBets(activeBets);
        addLog(
          `INITIATING DEAL: ${variant.toUpperCase()} - Staking ${(
            activeBets.reduce((a, b) => a + b, 0) / 100
          ).toFixed(2)} MXC`
        );

        const res = await apiRequest('/games/blackjack/deal', {
          method: 'POST',
          body: JSON.stringify({
            mode,
            variant,
            betsCents: activeBets,
            clientSeed,
          }),
        });

        setGame(res.session);
        setSettledId(null);
        const dealt = res.session.hands.length * 2 + 2;
        for (let n = 0; n < dealt; n++) {
          later(() => { sounds.playCardDeal(n % 2 ? 0.25 : -0.25); haptics.cardDeal(); }, reducedMotion ? 0 : n * DEAL_STEP * 1000);
        }
        await fetchWallet();

        if (res.session.isGameOver) {
          const totalPayout = res.session.hands.reduce((acc: number, h: any) => acc + h.payoutCents, 0);
          addLog(`ROUND RESOLVED: Payout ${(totalPayout / 100).toFixed(2)} MXC`);
          settle(res.session, dealt * DEAL_STEP * 1000 + 350);
        }
      } catch (err: any) {
        if (err.message?.includes('already have an active')) {
          try {
            const current = await apiRequest('/games/blackjack/current');
            if (current.session) {
              setGame(current.session);
              addToast({
                type: 'info',
                title: t.blackjack.recoveredTitle,
                message: t.blackjack.recoveredMsg,
              });
              return;
            }
          } catch {
            // Fall through
          }
        }
        sounds.playError();
        setError(err.message || t.blackjack.dealFailErr);
      } finally {
        setLoading(false);
      }
    },
    [token, loading, handBets, variant, mode, clientSeed, fetchWallet, addLog, settle, later, reducedMotion, addToast, t.blackjack.chooseStakeErr, t.blackjack.dealFailErr, t.blackjack.recoveredTitle, t.blackjack.recoveredMsg]
  );

  const handleAction = useCallback(
    async (action: 'hit' | 'stand' | 'double' | 'surrender' | 'split') => {
      if (!token || loading || !game || game.isGameOver) return;
      sounds.playClick();
      setLoading(true);
      setError(null);
      try {
        addLog(`ACTION EXECUTE: ${action.toUpperCase()} on Hand #${(game?.activeHandIndex || 0) + 1}`);
        const res = await apiRequest('/games/blackjack/action', {
          method: 'POST',
          body: JSON.stringify({ action }),
        });

        setGame(res.session);
        if (action === 'hit' || action === 'double' || action === 'split') {
          sounds.playCardDeal(0.2);
        }
        const dealerDraws = res.session.isGameOver ? Math.max(0, res.session.dealerCards.length - 2) : 0;
        if (res.session.isGameOver) {
          later(() => sounds.playCardFlip(-0.2), reducedMotion ? 0 : 150);
          for (let n = 0; n < dealerDraws; n++) {
            later(() => sounds.playCardDeal(-0.2), reducedMotion ? 0 : 450 + n * DRAW_STEP * 1000);
          }
        }

        if (action === 'double' || action === 'split' || res.session.isGameOver) {
          await fetchWallet();
        }

        if (res.session.isGameOver) {
          const totalPayout = res.session.hands.reduce((acc: number, h: any) => acc + h.payoutCents, 0);
          if (totalPayout > 0) {
            addLog(`DEALER FINISHED: WON ${(totalPayout / 100).toFixed(2)} MXC`);
          } else {
            addLog('DEALER FINISHED: House prevailed.');
          }
          settle(res.session, 550 + dealerDraws * DRAW_STEP * 1000 + 300);
        }
      } catch (err: any) {
        sounds.playError();
        setError(err.message || t.blackjack.actionFailErr);
      } finally {
        setLoading(false);
      }
    },
    [token, loading, game, fetchWallet, addLog, settle, later, reducedMotion, t.blackjack.actionFailErr]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!token || e.repeat || fairOpen || (e.target instanceof Element && e.target.closest('button, a, input, textarea, select, summary, dialog, [contenteditable]'))) return;
      const key = e.key.toLowerCase();
      if (e.code === 'Space' && (!game || game.isGameOver)) {
        e.preventDefault();
        handleDeal();
      } else if (game && !game.isGameOver) {
        const activeHand = game.hands[game.activeHandIndex];
        if (key === 'h') handleAction('hit');
        else if (key === 's') handleAction('stand');
        else if (key === 'd' && activeHand?.cards.length === 2) handleAction('double');
        else if (key === 'r' && variant === 'surrender' && activeHand?.cards.length === 2)
          handleAction('surrender');
        else if (
          key === 'p' &&
          activeHand?.cards.length === 2 &&
          activeHand.cards[0].weight === activeHand.cards[1].weight
        )
          handleAction('split');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [token, fairOpen, game, variant, handleDeal, handleAction]);

  const getThemeStyles = () => {
    switch (tableSkin) {
      case 'classic':
        return {
          tableBg: 'bg-gradient-to-b from-[#0b2b17] to-[#061a0e] border-[#25633a]',
          feltBorder: 'border-emerald-600/60 shadow-2xl',
        };
      case 'gold':
        return {
          tableBg: 'bg-gradient-to-b from-[#171307] to-[#0a0803] border-[#b8860b]',
          feltBorder: 'border-[#F5B800]/50 shadow-neon-gold',
        };
      case 'glitch':
        return {
          tableBg: 'bg-gradient-to-b from-[#160728] to-[#090312] border-[#ff0055]',
          feltBorder: 'border-rose-500/50 shadow-neon-red',
        };
      case 'terminal':
        return {
          tableBg: 'bg-black border-[#00ff41]',
          feltBorder: 'border-[#00ff41]/75 font-mono',
        };
      case 'neon':
      default:
        return {
          tableBg: 'bg-gradient-to-b from-[#06150c] via-[#040a07] to-[#030605] border-[#00ff41]',
          feltBorder: 'border-[#00ff41]/35 shadow-neon-green',
        };
    }
  };

  const theme = getThemeStyles();

  const renderCard = (card: Card, key: string | number, delay: number, compactOverlap = false, flip = false) => {
    const motionProps = reducedMotion
      ? {}
      : flip
      ? {
          initial: { rotateY: 92, scale: 1.06 },
          animate: { rotateY: 0, scale: 1 },
          transition: { duration: 0.3, ease: 'easeOut' as const },
        }
      : {
          initial: { opacity: 0, x: 80, y: -96, rotate: 18, scale: 0.84 },
          animate: { opacity: 1, x: 0, y: 0, rotate: 0, scale: 1 },
          transition: { type: 'spring' as const, stiffness: 250, damping: 24, delay },
        };

    const overlapClass = compactOverlap ? '-ml-3 first:ml-0 sm:ml-0' : '';

    if (card.value === '?') {
      return (
        <motion.div
          key={key}
          {...motionProps}
          className={`${overlapClass} w-14 h-20 sm:w-20 sm:h-28 rounded-lg matrix-card-back border-2 border-[#00ff41]/55 flex flex-col items-center justify-center shadow-neon-green relative overflow-hidden`}
        >
          <div className="w-9 h-12 sm:w-10 sm:h-14 border border-[#00ff41]/35 rounded flex items-center justify-center text-sm sm:text-lg text-[#00ff41] font-bold">
            ♠
          </div>
        </motion.div>
      );
    }

    const isRed = card.suit === 'H' || card.suit === 'D';
    const suitSymbol =
      card.suit === 'S' ? '♠' : card.suit === 'H' ? '♥' : card.suit === 'D' ? '♦' : '♣';

    if (tableSkin === 'terminal') {
      return (
        <motion.div
          key={key}
          {...motionProps}
          className={`${overlapClass} w-14 h-20 sm:w-20 sm:h-28 border border-[#00ff41] bg-black p-1.5 text-xs font-mono text-[#00ff41] flex flex-col justify-between`}
        >
          <div className="font-bold">
            {card.value}
            {suitSymbol}
          </div>
          <div className="text-center text-lg sm:text-xl">{suitSymbol}</div>
          <div className="text-right font-bold">
            {card.value}
            {suitSymbol}
          </div>
        </motion.div>
      );
    }

    return (
      <motion.div
        key={key}
        {...motionProps}
        className={`${overlapClass} w-14 h-20 sm:w-20 sm:h-28 rounded-lg bg-gradient-to-br from-[#0d1410] to-black border-2 ${
          isRed
            ? 'border-rose-500/80 text-rose-400 shadow-[0_0_10px_rgba(244,63,94,0.25)]'
            : 'border-[#00ff41]/80 text-[#00ff41] shadow-neon-green'
        } p-1.5 flex flex-col justify-between select-none relative`}
      >
        <div className="text-[11px] sm:text-sm font-extrabold flex justify-between leading-none">
          <span>{card.value}</span>
          <span>{suitSymbol}</span>
        </div>
        <div className="text-center text-xl sm:text-3xl font-bold">{suitSymbol}</div>
        <div className="text-[11px] sm:text-sm font-extrabold flex justify-between leading-none transform rotate-180">
          <span>{card.value}</span>
          <span>{suitSymbol}</span>
        </div>
      </motion.div>
    );
  };

  const handsTrack = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const track = handsTrack.current;
    if (!track || game?.activeHandIndex == null || track.scrollWidth <= track.clientWidth) return;
    const hand = track.children[game.activeHandIndex] as HTMLElement | undefined;
    if (hand) track.scrollLeft = hand.offsetLeft - (track.clientWidth - hand.clientWidth) / 2;
  }, [game?.activeHandIndex]);

  if (game?.dealerHidden) sawHidden.current = game.sessionId;
  const seats = game ? game.hands.length : 1;
  const settled = !!game?.isGameOver && settledId === game.sessionId;
  const dealDelay = (cardIndex: number, seat: number) => (cardIndex < 2 ? (cardIndex * (seats + 1) + seat) * DEAL_STEP : 0);
  const dealerDelay = (cardIndex: number) => (cardIndex < 2 ? dealDelay(cardIndex, seats) : 0.4 + (cardIndex - 2) * DRAW_STEP);

  const activeHand = game && !game.isGameOver ? game.hands[game.activeHandIndex] : null;
  const totalPayout = game ? game.hands.reduce((a, b) => a + b.payoutCents, 0) : 0;
  const totalBet = game && !game.isGameOver
    ? game.hands.reduce((a, b) => a + b.betCents, 0)
    : handBets.reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-3">
      {error && (
        <div role="alert" className="p-3 bg-rose-950/80 border border-rose-500/70 rounded-lg text-rose-300 text-xs">
          {error}
        </div>
      )}

      <div className="matrix-game-columns">
        <div
          className={`matrix-stage matrix-felt w-full ${theme.feltBorder} ${theme.tableBg} px-4 py-4 sm:px-6 sm:py-5 flex flex-col justify-between overflow-hidden`}
        >
          <div className="matrix-felt-mark absolute inset-0 flex items-center justify-center pointer-events-none" aria-hidden="true">
            <span className="font-display text-5xl sm:text-8xl font-black tracking-widest text-white">
              21
            </span>
          </div>

          <div className="relative z-10 flex flex-col items-center space-y-3">
            <div className="flex items-center space-x-2 bg-black/75 px-4 py-1.5 rounded-full border border-[#00ff41]/35 text-xs tabular-nums">
              <span className="text-[#9BB0A5]">{t.blackjack.dealer}</span>
              <span className="text-[#00ff41] font-bold text-sm">
                {game ? (game.dealerHidden ? `${t.blackjack.visiblePrefix} ${game.dealerScore}` : !game.isGameOver || settled ? game.dealerScore : '…') : '--'}
              </span>
            </div>

            <div className="matrix-card-row flex items-center justify-center gap-1 sm:gap-2.5">
              {game && game.dealerCards.length > 0 ? (
                game.dealerCards.map((c, idx) => renderCard(
                  c, `dealer-${game.sessionId}-${idx}-${c.value === '?' ? 'back' : 'face'}`, dealerDelay(idx), game.dealerCards.length >= 4,
                  idx === 1 && c.value !== '?' && sawHidden.current === game.sessionId,
                ))
              ) : (
                <div className="matrix-deck" aria-label={t.blackjack.deckReadyAria}>
                  <i aria-hidden="true" /><i aria-hidden="true" /><i aria-hidden="true" />
                </div>
              )}
            </div>
          </div>

          <div aria-live="polite" className="relative z-10 text-center my-2">
            {settled && (
              <motion.div
                initial={reducedMotion ? false : { opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ type: 'spring', stiffness: 320, damping: 20 }}
                className={`inline-block px-5 py-2.5 bg-black/95 border-2 rounded-xl text-xs sm:text-base font-bold tabular-nums ${
                  totalPayout > 0 ? 'border-[#00ff41] shadow-neon-green text-[#00ff41]' : 'border-rose-500/70 text-rose-300'
                }`}
              >
                {totalPayout > 0 ? <>{t.slots.winLabel} <CountUp cents={totalPayout} format={formatMxc} /></> : t.blackjack.dealerWon}
              </motion.div>
            )}
          </div>

          <div ref={handsTrack} className="matrix-hands relative z-10 flex flex-wrap lg:flex-nowrap justify-center gap-3 sm:gap-4 items-end mt-1.5">
            {(game
              ? game.hands
              : handBets.map((b) => ({
                  cards: [],
                  betCents: b,
                  status: 'READY',
                  score: 0,
                  isSoft: false,
                  payoutCents: 0,
                }))
            ).map((hand, idx) => {
              const isCurrent = game && !game.isGameOver && game.activeHandIndex === idx;
              return (
                <div
                  key={idx}
                  className={`flex-1 min-w-0 max-w-[260px] flex flex-col items-center p-3 rounded-xl border transition-colors ${
                    isCurrent
                      ? 'border-[#00ff41] bg-[#00ff41]/10 shadow-neon-green ring-2 ring-[#00ff41]'
                      : 'border-[#00FF41]/20 bg-black/55'
                  }`}
                >
                  <div className="w-full flex justify-between items-center text-xs mb-2.5 tabular-nums">
                    <span className="text-[#9BB0A5]">
                      {t.blackjack.handWord} {idx + 1}{isCurrent ? t.blackjack.inPlaySuffix : ''}{' '}
                      {t.blackjack.statuses[hand.status] && (!game?.isGameOver || settled) && (
                        <span
                          className={`font-bold ml-1 ${
                            hand.status === 'WON' || hand.status === 'BLACKJACK'
                              ? 'text-[#00ff41]'
                              : hand.status === 'LOST' || hand.status === 'BUST'
                              ? 'text-rose-400'
                              : 'text-amber-300'
                          }`}
                        >
                          {t.blackjack.statuses[hand.status]}
                        </span>
                      )}
                    </span>
                    <span className="text-[#00d9ff] font-bold">
                      {hand.score > 0
                        ? `${hand.isSoft && hand.score < 21 ? 'Soft ' : ''}${hand.score}`
                        : ''}
                    </span>
                  </div>

                  <div className="matrix-card-row flex items-center justify-center gap-1 sm:gap-2">
                    {hand.cards.length > 0 ? (
                      hand.cards.map((c, cIdx) => renderCard(c, `h-${game?.sessionId}-${idx}-${cIdx}`, dealDelay(cIdx, idx), hand.cards.length >= 4))
                    ) : (
                      <div className="matrix-card-placeholder w-14 h-20 sm:w-20 sm:h-28 rounded-lg border-2 border-dashed border-[#00FF41]/25 flex items-center justify-center text-[10px] text-[#9BB0A5]">
                        {t.blackjack.readyPlaceholder}
                      </div>
                    )}
                  </div>

                  {settled && <p className="mt-2 text-sm tabular-nums">{t.blackjack.handReturnPrefix} {formatMxc(hand.payoutCents)}</p>}
                  <div className="mt-3 px-3 py-1 bg-black/85 border border-[#00FF41]/25 rounded-full text-xs text-[#F2F7F4] flex items-center space-x-2 tabular-nums">
                    {(!game || game.isGameOver) && (
                      <button
                        type="button"
                        aria-label={`${t.blackjack.decreaseBetAria} ${idx + 1}`}
                        onClick={() => {
                          sounds.playClick();
                          setHandBets((prev) =>
                            prev.map((v, i) => (i === idx ? Math.max(100, v - chipValue) : v))
                          );
                        }}
                        className="min-h-11 min-w-11 flex items-center justify-center text-[#9BB0A5] hover:text-white focus-ring rounded-full cursor-pointer"
                      >
                        <Minus className="w-3 h-3" aria-hidden="true" />
                      </button>
                    )}
                    <span>{t.common.bet}</span>
                    <span className="text-[#00ff41] font-bold">
                      {formatMxc(hand.betCents)}
                    </span>
                    {(!game || game.isGameOver) && (
                      <button
                        type="button"
                        aria-label={`${t.blackjack.increaseBetAria} ${idx + 1}`}
                        onClick={() => {
                          sounds.playChip();
                          setHandBets((prev) => prev.map((v, i) => (i === idx ? v + chipValue : v)));
                        }}
                        className="min-h-11 min-w-11 flex items-center justify-center text-[#9BB0A5] hover:text-[#00ff41] focus-ring rounded-full cursor-pointer"
                      >
                        <Plus className="w-3 h-3" aria-hidden="true" />
                      </button>
                    )}
                    {settled && hand.payoutCents > 0 && (
                      <span className="text-[#00d9ff] font-extrabold ml-1">
                        +{formatMxc(hand.payoutCents)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="matrix-panel matrix-panel--sticky space-y-4">
          <div className="matrix-control-heading"><Play size={17} aria-hidden="true" /><h2 className="matrix-panel-title">{t.blackjack.panelTitle}</h2></div>
          <div className="flex flex-wrap items-center gap-4">
            <div className="matrix-blackjack-chips flex flex-wrap items-center gap-2">
              <span className="w-full text-sm text-[#a2b9aa]">{t.blackjack.chipValueLabel}</span>
              {[
                { val: 100, label: '1' },
                { val: 500, label: '5' },
                { val: 1000, label: '10' },
                { val: 2500, label: '25' },
                { val: 10000, label: '100' },
              ].map((chip) => (
                <button
                  key={chip.val}
                  type="button"
                  disabled={!!game && !game.isGameOver}
                  aria-pressed={chipValue === chip.val}
                  onClick={() => {
                    sounds.playChip();
                    setChipValue(chip.val);
                    setHandBets(handBets.map(() => chip.val));
                  }}
                  className={`w-11 h-11 rounded-full border-2 font-bold text-xs flex flex-col items-center justify-center transition-colors tabular-nums focus-ring cursor-pointer ${
                    chipValue === chip.val
                      ? 'border-[#00ff41] bg-[#00ff41]/25 text-[#00ff41] shadow-neon-green'
                      : 'border-[#00FF41]/25 bg-[#080E0B] text-[#F2F7F4] hover:border-[#00FF41]/60'
                  }`}
                >
                  <span>{chip.label}</span>
                  <span className="text-[8px] text-[#9BB0A5]">MXC</span>
                </button>
              ))}
            </div>

            <div className="w-full flex flex-col gap-2.5">
              {!game || game.isGameOver ? (
                <>
                  <div className="matrix-metrics tabular-nums">
                    <div className="text-[10px] text-[#9BB0A5]">{t.blackjack.totalBetLabel}</div>
                    <div className="text-sm font-extrabold text-[#00ff41]">
                      {formatMxc(totalBet)}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    {game?.isGameOver && (
                      <button
                        type="button"
                        onClick={() => handleDeal(lastBets)}
                        disabled={loading}
                        className="min-h-[48px] flex-1 sm:flex-none px-4 py-3 border border-[#00d9ff] text-[#00d9ff] font-bold text-xs rounded-xl hover:bg-[#00d9ff]/15 flex items-center justify-center gap-1.5 transition-colors focus-ring cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t.blackjack.rebetBtn}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeal()}
                      disabled={loading}
                      className="matrix-primary focus-ring flex-1"
                    >
                      <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                      <span>{loading ? t.blackjack.dealingBtn : t.blackjack.dealBtn}</span>
                    </button>
                  </div>
                </>
              ) : (
                <div className="w-full sm:w-auto space-y-2 sm:space-y-0 sm:flex sm:flex-wrap sm:gap-2">
                  <div className="grid grid-cols-2 gap-2 sm:flex sm:gap-2">
                    <button
                      type="button"
                      onClick={() => handleAction('hit')}
                      disabled={loading}
                      className="min-h-[48px] px-5 py-2.5 bg-[#00ff41] text-black font-bold text-xs rounded-xl hover:bg-[#00ff41]/90 flex items-center justify-center space-x-1.5 transition-colors focus-ring cursor-pointer"
                    >
                      <Zap className="w-4 h-4" aria-hidden="true" />
                      <span>{t.blackjack.hitBtn}</span>
                      <kbd className="hidden md:inline px-1 bg-black/20 rounded text-[9px]">H</kbd>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAction('stand')}
                      disabled={loading}
                      className="min-h-[48px] px-5 py-2.5 bg-rose-600 text-white font-bold text-xs rounded-xl hover:bg-rose-500 flex items-center justify-center space-x-1.5 transition-colors focus-ring cursor-pointer"
                    >
                      <Shield className="w-4 h-4" aria-hidden="true" />
                      <span>{t.blackjack.standBtn}</span>
                      <kbd className="hidden md:inline px-1 bg-black/30 rounded text-[9px]">S</kbd>
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleAction('double')}
                      disabled={loading || activeHand?.cards.length !== 2}
                      className="min-h-[44px] flex-1 sm:flex-none px-4 py-2 border border-[#00d9ff] text-[#00d9ff] font-bold text-xs rounded-xl hover:bg-[#00d9ff]/15 disabled:opacity-40 flex items-center justify-center gap-1.5 transition-colors focus-ring cursor-pointer"
                    >
                      <span>{t.blackjack.doubleBtn}</span>
                    </button>
                    {variant === 'surrender' && (
                      <button
                        type="button"
                        onClick={() => handleAction('surrender')}
                        disabled={loading || activeHand?.cards.length !== 2}
                        className="min-h-[44px] flex-1 sm:flex-none px-4 py-2 border border-amber-500 text-amber-300 font-bold text-xs rounded-xl hover:bg-amber-500/15 disabled:opacity-40 flex items-center justify-center space-x-1 transition-colors focus-ring cursor-pointer"
                      >
                        <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t.blackjack.surrenderBtn}</span>
                      </button>
                    )}
                    {activeHand?.cards.length === 2 &&
                      activeHand.cards[0].weight === activeHand.cards[1].weight && (
                        <button
                          type="button"
                          onClick={() => handleAction('split')}
                          disabled={loading}
                          className="min-h-[44px] flex-1 sm:flex-none px-4 py-2 border border-purple-400 text-purple-300 font-bold text-xs rounded-xl hover:bg-purple-500/15 flex items-center justify-center space-x-1 transition-colors focus-ring cursor-pointer"
                        >
                          <Split className="w-4 h-4" aria-hidden="true" />
                          <span>{t.blackjack.splitBtn}</span>
                        </button>
                      )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <details className="matrix-panel matrix-settings">
        <summary className="focus-ring">{t.blackjack.optionsSummary}</summary>
        <div className="matrix-table-settings">
          <div className="matrix-inline-options">
            <span className="text-[#9BB0A5] mr-1 shrink-0">{t.blackjack.variantLabel}</span>
            {[
              { id: 'classic', label: t.blackjack.variants.classic },
              { id: 'multihand', label: t.blackjack.variants.multihand },
              { id: 'surrender', label: t.blackjack.variants.surrender },
            ].map((v) => (
              <button
                key={v.id}
                type="button"
                disabled={!!game && !game.isGameOver}
                aria-pressed={variant === v.id}
                onClick={() => {
                  sounds.playClick();
                  setVariant(v.id as any);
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
            <span className="text-[#9BB0A5] shrink-0">{t.blackjack.feltLabel}</span>
            {[
              { id: 'neon', label: t.blackjack.skins.neon },
              { id: 'classic', label: t.blackjack.skins.classic },
              { id: 'gold', label: t.blackjack.skins.gold },
              { id: 'glitch', label: t.blackjack.skins.glitch },
              { id: 'terminal', label: t.blackjack.skins.terminal },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={tableSkin === s.id}
                onClick={() => setTableSkin(s.id as any)}
                className={`min-h-[36px] shrink-0 px-2.5 py-1 rounded-lg border text-[11px] transition-colors focus-ring cursor-pointer ${
                  tableSkin === s.id
                    ? 'border-[#00ff41] bg-[#00ff41]/15 text-[#00ff41] font-bold'
                    : 'border-[#00FF41]/20 text-[#9BB0A5] hover:text-white'
                }`}
              >
                {s.label}
              </button>
            ))}

            {game?.serverSeedHash && (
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

        {variant === 'multihand' && (!game || game.isGameOver) && (
          <div className="matrix-inline-options">
            <span className="text-[#9BB0A5]">{t.blackjack.seatsLabel}</span>
            <div className="flex items-center gap-2">
              {[1, 2, 3].map((count) => (
                <button
                  key={count}
                  type="button"
                  aria-pressed={seatCount === count}
                  onClick={() => {
                    sounds.playClick();
                    setSeatCount(count);
                  }}
                  className={`min-h-[38px] px-3 py-1 rounded-lg border font-bold transition-colors focus-ring cursor-pointer ${
                    seatCount === count
                      ? 'border-[#00D9FF] bg-[#00D9FF]/20 text-[#00D9FF]'
                      : 'border-[#00FF41]/25 text-[#9BB0A5] hover:text-white'
                  }`}
                >
                  {count}
                </button>
              ))}
            </div>
          </div>
        )}
      </details>

      {tableSkin === 'terminal' && (
        <div className="p-4 bg-black border border-[#00ff41]/50 rounded-xl font-mono text-xs text-[#00ff41] space-y-1">
          <div className="text-[#9BB0A5] border-b border-[#00ff41]/30 pb-1 mb-2 font-bold">
            &gt; TERMINAL MATRIX STREAM LOGS:
          </div>
          {terminalLogs.map((log, i) => (
            <div key={i}>{log}</div>
          ))}
        </div>
      )}

      <ProvablyFairModal
        isOpen={fairOpen}
        onClose={() => setFairOpen(false)}
        serverSeed={game?.serverSeed}
        serverSeedHash={game?.serverSeedHash}
        clientSeedOverride={game?.clientSeed}
        roundSummary={game ? `Blackjack · ${t.history.roundPrefix} ${game.sessionId}` : undefined}
      />
    </div>
  );
};

export default BlackjackTable;
