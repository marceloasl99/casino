'use client';

import sounds from '../../lib/sound';
import Link from 'next/link';
import { Activity, Coins, TrendingUp } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useCasinoStore } from '../../lib/store';
import apiRequest, { ApiError } from '../../lib/api';
import { useReducedMotion } from '../../lib/motion';
import { formatMxc } from '../../lib/format';

interface CrashSession {
  sessionId: string;
  betCents: number;
  startTime: number;
  cashedOutMultiplier?: number;
  payoutCents: number;
  crashPoint?: number;
  status: 'ACTIVE' | 'WON' | 'CRASHED';
}

interface CrashResponse {
  session: CrashSession | null;
  serverTime: number;
}

const multiplierText = (value: number) => value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function CrashGame({ initialVariant = 'bullet_time' }: { initialVariant?: string }) {
  const { token, demoBalance, realBalance, mode, clientSeed, fetchWallet } = useCasinoStore();
  const cap = useCasinoStore((state) => state.gameOdds.crash ?? 10000);
  const activeBalance = mode === 'REAL' ? realBalance : demoBalance;
  const modeLabel = mode === 'REAL' ? 'real' : 'demo';
  const [session, setSession] = useState<CrashSession | null>(null);
  const [amount, setAmount] = useState('5');
  const [auto, setAuto] = useState('');
  const [estimate, setEstimate] = useState(1);
  const [beforeStart, setBeforeStart] = useState(false);
  const [pending, setPending] = useState<'start' | 'cashout' | null>(null);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const actionInFlight = useRef(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const reducedMotion = useReducedMotion();
  const clockOffset = useRef(0);
  const active = session?.status === 'ACTIVE';
  const betCents = /^[0-9]+([,.][0-9]{1,2})?$/.test(amount.trim()) ? Math.round(Number(amount.replace(',', '.')) * 100) : 0;
  const valid = betCents >= 100 && betCents <= Math.min(activeBalance, 100_000_000);
  const sessionId = session?.sessionId;
  const multiplier = active ? estimate : session?.cashedOutMultiplier ?? session?.crashPoint ?? 1;

  useEffect(() => {
    if (reducedMotion || !canvas.current) return;
    const element = canvas.current;
    const context = element.getContext('2d');
    if (!context) return;
    function draw() {
      const width = element.clientWidth;
      const height = element.clientHeight;
      if (element.width !== width) element.width = width;
      if (element.height !== height) element.height = height;
      context.clearRect(0, 0, width, height);
      const padding = 18;
      const progress = Math.min(1, Math.log(Math.max(multiplier, 1)) / Math.log(6));
      const baseline = height - padding;
      context.strokeStyle = session?.status === 'CRASHED' ? '#fda4af' : '#56e8fa';
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(padding, baseline);
      for (let index = 1; index <= 24; index++) {
        const fraction = index / 24 * progress;
        context.lineTo(padding + (width - padding * 2) * fraction, baseline - (height - padding * 2) * fraction ** 2);
      }
      context.stroke();
    }
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    return () => observer.disconnect();
  }, [multiplier, reducedMotion, session?.status]);

  const apply = useCallback((result: CrashResponse) => {
    clockOffset.current = result.serverTime - Date.now();
    setSession(result.session);
    setReady(true);
  }, []);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    apiRequest<CrashResponse>(`/games/crash/current?mode=${mode}`, { signal: controller.signal }, token)
      .then(apply)
      .catch(() => { if (!controller.signal.aborted) setError('Não foi possível consultar a última rodada.'); });
    return () => controller.abort();
  }, [token, mode, apply]);

  useEffect(() => {
    if (!active || !session || !token) return;
    const controller = new AbortController();
    let requesting = false;
    const updateClock = () => {
      if (document.hidden) return;
      const elapsed = (Date.now() + clockOffset.current - session.startTime) / 1000;
      setBeforeStart(elapsed < 0);
      setEstimate(Math.min(10000, Math.max(1, Math.floor(Math.exp(0.0975 * elapsed) * 100) / 100)));
    };
    const sync = async () => {
      if (requesting || actionInFlight.current || document.hidden || !navigator.onLine) return;
      requesting = true;
      try {
        const result = await apiRequest<CrashResponse>('/games/crash/sync', {
          method: 'POST',
          body: JSON.stringify({ sessionId: session.sessionId }),
          signal: controller.signal,
        }, token);
        if (!controller.signal.aborted && !actionInFlight.current && result.session?.status !== 'ACTIVE') {
          if (result.session?.status === 'WON') sounds.playCashout();
          if (result.session?.status === 'CRASHED') sounds.playLoss();
          apply(result);
          void fetchWallet();
        }
      } catch {
        // The settlement is persisted on the server and the next sync can recover it.
      } finally {
        requesting = false;
      }
    };
    updateClock();
    const frames = window.setInterval(updateClock, 100);
    const updates = window.setInterval(sync, 750);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('online', sync);
    return () => {
      controller.abort();
      window.clearInterval(frames);
      window.clearInterval(updates);
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('online', sync);
    };
    // Sync and clock are scoped to the active round rather than individual renders.
  }, [active, session, token, apply, fetchWallet]);

  async function act(action: 'start' | 'cashout') {
    if (!token || actionInFlight.current) return;
    actionInFlight.current = true;
    setPending(action);
    setError('');
    const numericAuto = auto.trim() ? Number(auto.replace(',', '.')) : undefined;
    if (action === 'start' && numericAuto !== undefined && (!Number.isFinite(numericAuto) || numericAuto < 1.01 || numericAuto >= cap)) {
      setError(`Informe um multiplicador de pelo menos 1,01× e inferior a ${cap.toLocaleString('pt-BR')}×.`);
      actionInFlight.current = false;
      setPending(null);
      return;
    }
    const body = action === 'start'
      ? { variant: initialVariant, betCents, clientSeed, autoCashoutMultiplier: numericAuto, mode }
      : { sessionId };
    try {
      const result = await apiRequest<CrashResponse>(`/games/crash/${action}`, {
        method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
      }, token);
      if (action === 'start') sounds.playChip();
      else if (result.session?.status === 'WON') sounds.playCashout();
      else if (result.session?.status === 'CRASHED') sounds.playLoss();
      apply(result);
      await fetchWallet();
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409 && failure.data.session) {
        setSession(failure.data.session);
        clockOffset.current = failure.data.serverTime - Date.now();
      } else if (failure instanceof ApiError && failure.status < 500) {
        setError(failure.message);
      } else {
        setError('A rede falhou durante a confirmação. Atualize a rodada antes de tentar novamente.');
        setReady(false);
      }
    } finally {
      actionInFlight.current = false;
      setPending(null);
    }
  }

  async function refresh() {
    if (!token) return;
    try {
      const result = await apiRequest<CrashResponse>(`/games/crash/current?mode=${mode}`, {}, token);
      apply(result);
      await fetchWallet();
      setError('');
    } catch {
      setError('Ainda não foi possível consultar a rodada.');
    }
  }

  const label = pending === 'cashout' ? 'Retirada solicitada' : pending === 'start' ? 'Confirmando aposta…'
    : session?.status === 'WON' ? 'Retirada confirmada' : session?.status === 'CRASHED' ? 'Rodada encerrada'
    : active ? beforeStart ? 'Rodada prestes a começar' : 'Rodada ativa' : 'Aguardando aposta';

  return (
    <div className="matrix-game-columns">
      <section className="matrix-stage matrix-crash-display grid content-center justify-items-center gap-3 overflow-hidden px-5 py-12 text-center"
        aria-label="Gráfico do Crash" data-status={session?.status}>
        <div className="matrix-stage-label absolute left-4 top-4 flex items-center gap-2">
          <Activity size={16} aria-hidden="true" /> Multiplicador
        </div>
        {!reducedMotion && <canvas ref={canvas} aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 h-full w-full opacity-80" />}
        <strong className="matrix-crash-value break-all tabular-nums">{multiplierText(multiplier)}×</strong>
        <p role="status" className="matrix-round-state">{label}</p>
        {active && <p className="text-xs text-[#bed0c7]">O servidor confirma o multiplicador da retirada.</p>}
      </section>
      <section aria-label="Controles do Crash" className="matrix-panel matrix-panel--sticky space-y-4 text-sm">
        <div className="matrix-control-heading">
          <Coins size={17} aria-hidden="true" /><h2 className="matrix-panel-title">{active ? 'Sua rodada' : 'Configurar aposta'}</h2>
        </div>
          {error && <p className="text-rose-300" role="alert">{error}</p>}
          {token && !ready && error && <button type="button" onClick={refresh} className="focus-ring min-h-11 text-[#7afaa1]">Atualizar situação</button>}
          {session && !active && (
            <div className="space-y-2">
              <p>Aposta {formatMxc(session.betCents)} · Retorno total {formatMxc(session.payoutCents)}</p>
              <p className="font-bold">Resultado líquido {formatMxc(session.payoutCents - session.betCents, true)}</p>
              <Link className="focus-ring inline-flex min-h-11 items-center text-[#7afaa1]" href="/history?game=CRASH">Ver histórico</Link>
            </div>
          )}
          {active ? (
            <button type="button" disabled={!ready || !!pending || estimate < 1.01 || beforeStart} onClick={() => void act('cashout')}
              className="matrix-primary focus-ring w-full">Retirar aposta</button>
          ) : (
            <form onSubmit={(event) => { event.preventDefault(); if (valid && ready) void act('start'); }} className="space-y-3">
              <label className="block">Valor da aposta em MXC
                <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" className="matrix-input focus-ring mt-1" />
              </label>
              <label className="block">Retirada automática (opcional)
                <input value={auto} onChange={(e) => setAuto(e.target.value)} inputMode="decimal" placeholder="Ex. 2,00" className="matrix-input focus-ring mt-1" />
              </label>
              <button type="submit" disabled={!ready || !valid || !!pending} className="matrix-primary focus-ring w-full"><TrendingUp size={16} aria-hidden="true" /> Apostar em {modeLabel}</button>
            </form>
          )}
      </section>
    </div>
  );
}
