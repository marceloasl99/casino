'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Bomb, Diamond, Play, Coins } from 'lucide-react';
import { useCasinoStore } from '../../lib/store';
import apiRequest, { ApiError } from '../../lib/api';
import { useI18n } from '../../lib/i18n/I18nProvider';
import sounds from '../../lib/sound';
import haptics from '../../lib/haptics';
import ProvablyFairModal from '../ui/ProvablyFairModal';
import CountUp from '../fx/CountUp';

interface MinesSession {
  sessionId: string;
  variant: string;
  betCents: number;
  mineCount: number;
  revealedTiles: number[];
  hitMineTile?: number;
  currentMultiplier: number;
  nextMultiplier: number;
  payoutCents: number;
  isGameOver: boolean;
  serverSeedHash: string;
  serverSeed?: string;
  clientSeed?: string;
  minePositions?: number[];
  rngVersion?: string;
}

type Action =
  | { kind: 'start'; requestId: string; betCents: number; mineCount: number; variant: string; clientSeed: string; mode?: 'DEMO' | 'REAL' }
  | { kind: 'reveal'; sessionId: string; tileIndex: number }
  | { kind: 'cashout'; sessionId: string };

export default function MinesGame({ initialVariant = 'sentinel' }: { initialVariant?: string }) {
  const { token, user, demoBalance, realBalance, mode, fetchWallet, clientSeed } = useCasinoStore();
  const { t, formatMxc, formatNumber } = useI18n();
  const activeBalance = mode === 'REAL' ? realBalance : demoBalance;
  const modeLabel = mode === 'REAL' ? t.common.real.toLowerCase() : t.common.demo.toLowerCase();
  const [amount, setAmount] = useState('5');
  const [mineCount, setMineCount] = useState(initialVariant === 'highrisk' ? 10 : 3);
  const [session, setSession] = useState<MinesSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState<Action | null>(null);
  const [error, setError] = useState('');
  const [fairOpen, setFairOpen] = useState(false);
  const inFlight = useRef(false);
  const board = useRef<HTMLElement>(null);
  const syncErrRef = useRef(t.mines.syncErr);
  syncErrRef.current = t.mines.syncErr;
  const storageKey = user ? `matrix_mines_pending_${user.id}` : null;
  const active = !!session && !session.isGameOver;
  const trimmedAmount = amount.trim();
  const betCents = /^[0-9]+([,.][0-9]{1,2})?$/.test(trimmedAmount)
    ? Math.round(Number(trimmedAmount.replace(',', '.')) * 100) : 0;
  const validBet = betCents >= 100 && betCents <= Math.min(activeBalance, 100_000_000);

  const savePending = useCallback((action: Action | null) => {
    if (storageKey) {
      if (action) sessionStorage.setItem(storageKey, JSON.stringify(action));
      else sessionStorage.removeItem(storageKey);
    }
    setPending(action);
  }, [storageKey]);

  const sync = useCallback(async () => {
    if (!token || !storageKey || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const saved = sessionStorage.getItem(storageKey);
      const action = saved ? JSON.parse(saved) as Action : null;
      setPending(action);
      const id = action ? ('sessionId' in action ? action.sessionId : action.requestId) : '';
      const result = await apiRequest<{ session: MinesSession | null }>(
        `/games/mines/current?mode=${mode}${id ? `&sessionId=${encodeURIComponent(id)}` : ''}`, {}, token,
      );
      if (result.session) {
        setSession(result.session);
        if (action && (result.session.isGameOver || action.kind === 'start'
          || (action.kind === 'reveal' && result.session.revealedTiles.includes(action.tileIndex)))) {
          savePending(null);
        }
      } else if (!id) {
        setSession((previous) => previous?.isGameOver ? previous : null);
      }
      setReady(true);
      await fetchWallet();
    } catch {
      setError(syncErrRef.current);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, [token, storageKey, mode, fetchWallet, savePending]);

  useEffect(() => {
    void sync();
    window.addEventListener('online', sync);
    return () => window.removeEventListener('online', sync);
  }, [sync]);

  async function send(action: Action) {
    if (!token || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    savePending(action);
    try {
      const result = await apiRequest<{ session: MinesSession }>(`/games/mines/${action.kind}`, {
        method: 'POST',
        body: JSON.stringify(action),
        signal: AbortSignal.timeout(12000),
      }, token);
      setSession(result.session);
      savePending(null);
      if (action.kind === 'start') {
        sounds.playChip();
        if (!result.session.isGameOver) requestAnimationFrame(() => board.current?.focus());
      } else if (result.session.hitMineTile !== undefined) {
        sounds.playExplosion();
        haptics.mineHit();
      } else if (result.session.isGameOver) {
        sounds.playCashout();
        haptics.cashout();
      } else {
        sounds.playSafeNode(result.session.revealedTiles.length - 1);
        haptics.mineSafe();
      }
      await fetchWallet();
    } catch (failure) {
      if (failure instanceof ApiError && failure.status < 500) {
        if (failure.status === 409 && failure.data.activeSession) {
          setSession(failure.data.activeSession);
        } else {
          sounds.playError();
          setError(failure.message);
        }
        savePending(null);
      } else {
        setError(t.mines.pendingErr);
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function start() {
    if (!validBet) return;
    const requestId = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
    void send({ kind: 'start', requestId, betCents, mineCount, variant: initialVariant, clientSeed, mode });
  }

  return (
    <div className="space-y-3">
      <div className="matrix-game-columns matrix-mines-layout" data-mode={token && !active && !session?.isGameOver ? 'setup' : 'board'}>
        <section ref={board} tabIndex={-1} aria-label={t.mines.boardAria} className="matrix-stage matrix-mines-stage p-3 sm:p-5">
          <div className="mb-3 flex flex-wrap justify-between gap-2">
            <span className="matrix-stage-label">{t.mines.stageLabel}</span>
            <span className="flex items-center gap-1.5 text-xs text-[#bacfc0]">
              <Bomb size={14} aria-hidden="true" /> {active ? session.mineCount : mineCount} {t.mines.minesSuffix}
            </span>
          </div>
          <div className="matrix-mines-board" data-over={session?.isGameOver ? (session.hitMineTile === undefined ? 'cashout' : 'hit') : undefined}>
            {Array.from({ length: 25 }, (_, tileIndex) => {
              const safe = session?.revealedTiles.includes(tileIndex);
              const mine = session?.minePositions?.includes(tileIndex);
              const hit = session?.hitMineTile === tileIndex;
              const origin = session?.hitMineTile ?? session?.revealedTiles[session.revealedTiles.length - 1] ?? 12;
              const distance = Math.abs((tileIndex % 5) - (origin % 5)) + Math.abs(Math.floor(tileIndex / 5) - Math.floor(origin / 5));
              const state = hit ? t.mines.stateHit : mine ? t.mines.stateMine : safe ? t.mines.stateSafe : session?.isGameOver ? t.mines.stateUnused : t.mines.stateClosed;
              return (
                <button key={tileIndex} type="button" aria-label={`${t.mines.tileAriaPrefix} ${tileIndex + 1}, ${state}`}
                  disabled={!active || !!safe || busy || !!pending}
                  onClick={() => session && void send({ kind: 'reveal', sessionId: session.sessionId, tileIndex })}
                  data-state={hit ? 'hit' : mine ? 'mine' : safe ? 'safe' : session?.isGameOver ? 'unused' : 'closed'}
                  style={{ '--d': distance } as CSSProperties}
                  className="matrix-tile focus-ring">
                  {mine || safe ? <span aria-hidden="true" className={`mine-art ${mine ? "mine-art--hazard" : "mine-art--gem"}`} /> : tileIndex + 1}
                </button>
              );
            })}
          </div>
          <div className="matrix-stage-footer">
            <p className="text-sm text-[#c9d9ce]" role="status">
              {busy ? t.mines.statusBusy : pending ? t.mines.statusPending : active ? `${session.revealedTiles.length} ${t.mines.statusPlaying1} ${25 - session.mineCount} ${t.mines.statusPlaying2}` : session?.isGameOver ? t.mines.statusOver : t.mines.statusReady}
            </p>
            <span className="flex items-center gap-1.5 text-xs text-[#9fbdab]"><Diamond size={13} aria-hidden="true" /> {t.mines.safeTileLegend}</span>
          </div>
        </section>

        <section aria-label={t.mines.controlsAria} className="matrix-panel matrix-panel--sticky space-y-3">
          <div className="matrix-control-heading">
            <Coins size={17} aria-hidden="true" />
            <h2 className="matrix-panel-title">{active ? t.mines.panelActive : t.mines.panelSetup}</h2>
          </div>
          {error && <p role="alert" className="break-words text-sm text-rose-300">{error}</p>}
          {token && (pending || (!ready && !busy)) && (
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => void sync()} className="focus-ring min-h-11 rounded-lg border border-emerald-700 px-3 text-sm">{t.mines.syncBtn}</button>
              {pending && <button type="button" disabled={busy || !ready} onClick={() => void send(pending)} className="focus-ring min-h-11 rounded-lg border border-emerald-700 px-3 text-sm">{t.mines.retryActionBtn}</button>}
            </div>
          )}

          {session?.isGameOver && (
            <div className="space-y-2 text-sm">
              <h3 className="font-bold text-white">{session.hitMineTile === undefined ? t.mines.winTitle : t.mines.hitTitle}</h3>
              <dl className="matrix-summary tabular-nums">
                <div className="flex flex-wrap justify-between gap-x-3"><dt>{t.common.bet}</dt><dd>{formatMxc(session.betCents)}</dd></div>
                <div className="flex flex-wrap justify-between gap-x-3"><dt>{t.common.totalReturn}</dt><dd><CountUp cents={session.payoutCents} format={formatMxc} /></dd></div>
                <div className="flex flex-wrap justify-between gap-x-3 font-bold"><dt>{t.common.netResult}</dt><dd>{formatMxc(session.payoutCents - session.betCents, true)}</dd></div>
              </dl>
              <div className="flex flex-wrap gap-x-4">
                <Link href="/history?game=MINES" className="focus-ring inline-flex min-h-11 items-center font-semibold text-[#7afaa1]">{t.common.viewHistory}</Link>
                <button type="button" onClick={() => setFairOpen(true)} className="focus-ring min-h-11 font-semibold text-[#7afaa1]">{t.common.roundData}</button>
              </div>
            </div>
          )}

          {active ? (
            <div className="space-y-3 text-sm">
              <p>{t.mines.betInPrefix} {modeLabel} <strong className="block">{formatMxc(session.betCents)}</strong></p>
              <dl className="mines-ladder tabular-nums">
                <div><dt>{t.mines.minesLabel}</dt><dd>{session.mineCount}</dd></div>
                <div data-current><dt>{t.mines.multiplierLabel}</dt><dd key={session.currentMultiplier}>{formatNumber(session.currentMultiplier, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}×</dd></div>
                <div><dt>{t.mines.nextTileLabel}</dt><dd>{formatNumber(session.nextMultiplier, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}×</dd></div>
              </dl>
              <button type="button" disabled={busy || !!pending || !session.revealedTiles.length}
                onClick={() => void send({ kind: 'cashout', sessionId: session.sessionId })}
                className="matrix-primary focus-ring w-full">
                {t.mines.cashoutBtn} <CountUp cents={session.payoutCents} format={formatMxc} duration={450} />
              </button>
              {!session.revealedTiles.length && <p className="text-[#abbeb3]">{t.mines.openOneHint}</p>}
            </div>
          ) : (
            <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); start(); }}>
              <fieldset disabled={busy || !!pending} className="space-y-3">
                <label className="block text-sm">{t.mines.betInputLabel}
                  <input required inputMode="decimal" value={amount} aria-describedby="mines-bet-hint"
                    onChange={(event) => setAmount(event.target.value)}
                    className="matrix-input focus-ring mt-1" />
                </label>
                <div className="matrix-inline-options" aria-label={t.mines.shortcutsAria}>
                  {[1, 5, 10, 25].map((value) => (
                    <button key={value} type="button" aria-pressed={betCents === value * 100} onClick={() => setAmount(String(value))}
                      className="matrix-choice focus-ring flex-1 whitespace-nowrap">{value} MXC</button>
                  ))}
                </div>
                <p id="mines-bet-hint" className="text-xs text-[#abbeb3]">{t.mines.minHint} {token && betCents > activeBalance && t.mines.exceedsHint}</p>
                <label className="block text-sm">{t.mines.mineCountLabel}
                  <select value={mineCount} onChange={(event) => setMineCount(Number(event.target.value))}
                    className="matrix-input focus-ring mt-1">
                    {Array.from({ length: 24 }, (_, n) => <option key={n} value={n + 1}>{n + 1}</option>)}
                  </select>
                </label>
              </fieldset>
              <button type="submit" disabled={!ready || busy || !!pending || !validBet}
                className="matrix-primary focus-ring w-full">
                <Play size={16} aria-hidden="true" /> {t.mines.placeBetBtn} {betCents ? formatMxc(betCents) : ''} ({modeLabel})
              </button>
            </form>
          )}
        </section>
      </div>

      <ProvablyFairModal isOpen={fairOpen} onClose={() => setFairOpen(false)} serverSeed={session?.serverSeed}
        serverSeedHash={session?.serverSeedHash} clientSeedOverride={session?.clientSeed}
        roundData={session}
        roundSummary={session ? `${t.mines.roundSummaryPrefix} ${session.sessionId}` : undefined} />
    </div>
  );
}
