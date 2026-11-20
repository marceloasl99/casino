'use client';

import sounds from '../../lib/sound';
import haptics from '../../lib/haptics';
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
  autoCashoutMultiplier?: number;
  /** A retirada automática foi fixada pelo limite de prêmios da mesa, não pelo jogador. */
  cashoutCapped?: boolean;
  cashedOutMultiplier?: number;
  payoutCents: number;
  crashPoint?: number;
  status: 'ACTIVE' | 'WON' | 'CRASHED';
}

interface CrashResponse {
  session: CrashSession | null;
  serverTime: number;
}

interface PastRound {
  id: string;
  crashPoint: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  born: number;
  life: number;
  color: string;
}

const GROWTH = 0.0975;
const multiplierText = (value: number) => value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const multiplierAfter = (seconds: number) => Math.max(1, Math.floor(Math.exp(GROWTH * seconds) * 100) / 100);
const secondsUntil = (multiplier: number) => Math.log(Math.max(1, multiplier)) / GROWTH;

/** Passo "redondo" para as linhas de referência do gráfico. */
function niceStep(range: number, lines: number) {
  const rough = range / lines;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const unit = rough / magnitude;
  return (unit < 1.5 ? 1 : unit < 3.5 ? 2 : unit < 7.5 ? 5 : 10) * magnitude;
}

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
  const [recent, setRecent] = useState<PastRound[]>([]);
  const actionInFlight = useRef(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const valueEl = useRef<HTMLElement>(null);
  const payoutEl = useRef<HTMLElement>(null);
  const reducedMotion = useReducedMotion();
  const clockOffset = useRef(0);
  const sparks = useRef<Spark[]>([]);
  const scale = useRef({ seconds: 8, top: 2 });
  const ended = useRef<{ id: string; at: number } | null>(null);
  const watched = useRef({ id: '', sawActive: false, exploded: false });
  const active = session?.status === 'ACTIVE';
  const betCents = /^[0-9]+([,.][0-9]{1,2})?$/.test(amount.trim()) ? Math.round(Number(amount.replace(',', '.')) * 100) : 0;
  const valid = betCents >= 100 && betCents <= Math.min(activeBalance, 100_000_000);
  const sessionId = session?.sessionId;
  const multiplier = active ? estimate : session?.cashedOutMultiplier ?? session?.crashPoint ?? 1;

  const loadRecent = useCallback(() => {
    apiRequest<{ history: PastRound[] }>('/games/crash/history')
      .then((result) => setRecent(Array.isArray(result.history) ? result.history.slice(0, 12) : []))
      .catch(() => {});
  }, []);

  useEffect(loadRecent, [loadRecent]);

  // Gráfico: curva do multiplicador no tempo, com escala que acompanha a subida.
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!element || !context) return;
    let frame = 0;
    let disposed = false;
    const status = session?.status;
    const finalMultiplier = session?.cashedOutMultiplier ?? session?.crashPoint ?? 1;
    const accent = status === 'CRASHED' ? '#ff8fa3' : status === 'WON' ? '#7afaa1' : '#56e8fa';
    // Cada rodada começa com a escala padrão. O fim só é animado se a rodada foi vista ativa nesta tela;
    // uma rodada antiga, carregada já encerrada, aparece parada.
    const id = session?.sessionId ?? '';
    if (watched.current.id !== id) {
      watched.current = { id, sawActive: false, exploded: false };
      scale.current = { seconds: 8, top: 2 };
      sparks.current = [];
    }
    if (status === 'ACTIVE') watched.current.sawActive = true;
    else if (session && watched.current.sawActive && ended.current?.id !== id) ended.current = { id, at: performance.now() };

    const draw = (now: number) => {
      frame = 0;
      if (disposed) return;
      const width = element.clientWidth;
      const height = element.clientHeight;
      const ratio = Math.min(window.devicePixelRatio || 1, 2.5);
      if (element.width !== Math.round(width * ratio) || element.height !== Math.round(height * ratio)) {
        element.width = Math.round(width * ratio);
        element.height = Math.round(height * ratio);
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);

      const elapsed = status === 'ACTIVE'
        ? (Date.now() + clockOffset.current - session!.startTime) / 1000
        : session ? secondsUntil(finalMultiplier) : 0;
      const seconds = Math.max(0, elapsed);
      const value = status === 'ACTIVE' ? Math.min(cap, multiplierAfter(seconds)) : session ? finalMultiplier : 1;

      // A escala persegue a curva com suavidade para o gráfico não dar saltos.
      const target = { seconds: Math.max(8, seconds * 1.18), top: Math.max(2, value * 1.22) };
      const ease = reducedMotion || status !== 'ACTIVE' ? 1 : 0.09;
      scale.current.seconds += (target.seconds - scale.current.seconds) * ease;
      scale.current.top += (target.top - scale.current.top) * ease;
      const { seconds: spanSeconds, top } = scale.current;

      const left = 46, right = width - 16, topEdge = 20, bottom = height - 26;
      const toX = (s: number) => left + (s / spanSeconds) * (right - left);
      const toY = (m: number) => bottom - ((m - 1) / (top - 1)) * (bottom - topEdge);

      // Linhas de referência
      context.font = '500 11px "JetBrains Mono", ui-monospace, monospace';
      context.textBaseline = 'middle';
      const step = niceStep(top - 1, 4);
      for (let mark = 1; mark <= top; mark += step) {
        const y = toY(mark);
        context.strokeStyle = mark === 1 ? '#8dfffb40' : '#8dfffb1c';
        context.lineWidth = 1;
        context.beginPath();
        context.moveTo(left, y);
        context.lineTo(right, y);
        context.stroke();
        context.fillStyle = '#9fc4c4';
        context.textAlign = 'right';
        context.fillText(`${mark.toLocaleString('pt-BR', { maximumFractionDigits: step < 1 ? 1 : 0 })}×`, left - 6, y);
      }
      const timeStep = niceStep(spanSeconds, 5);
      context.textAlign = 'center';
      for (let mark = timeStep; mark < spanSeconds; mark += timeStep) {
        context.fillStyle = '#7f9ea0';
        context.fillText(`${mark.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`, toX(mark), bottom + 13);
      }

      // Linha da retirada automática
      const autoAt = session?.autoCashoutMultiplier;
      if (autoAt && autoAt <= top) {
        context.setLineDash([6, 6]);
        context.strokeStyle = '#ffd074aa';
        context.beginPath();
        context.moveTo(left, toY(autoAt));
        context.lineTo(right, toY(autoAt));
        context.stroke();
        context.setLineDash([]);
        context.fillStyle = '#ffd074';
        context.textAlign = 'right';
        context.fillText(`retirada automática ${multiplierText(autoAt)}×`, right, toY(autoAt) - 9);
      }

      // Curva e área sob ela
      const points = 72;
      const head = { x: toX(seconds), y: toY(value) };
      if (session && seconds > 0) {
        context.beginPath();
        context.moveTo(toX(0), toY(1));
        for (let i = 1; i <= points; i++) {
          const s = (seconds * i) / points;
          context.lineTo(toX(s), toY(Math.min(value, Math.exp(GROWTH * s))));
        }
        context.lineWidth = 3;
        context.strokeStyle = accent;
        context.shadowColor = accent;
        context.shadowBlur = 14;
        context.lineJoin = 'round';
        context.stroke();
        context.shadowBlur = 0;
        context.lineTo(head.x, bottom);
        context.lineTo(toX(0), bottom);
        context.closePath();
        const fill = context.createLinearGradient(0, head.y, 0, bottom);
        fill.addColorStop(0, `${accent}44`);
        fill.addColorStop(1, `${accent}00`);
        context.fillStyle = fill;
        context.fill();
      } else if (!session) {
        // Sem rodada: curva de exemplo tracejada
        context.setLineDash([4, 8]);
        context.strokeStyle = '#56e8fa55';
        context.lineWidth = 2;
        context.beginPath();
        for (let i = 0; i <= 40; i++) {
          const s = (7 * i) / 40;
          const x = toX(s), y = toY(Math.exp(GROWTH * s));
          if (i === 0) context.moveTo(x, y); else context.lineTo(x, y);
        }
        context.stroke();
        context.setLineDash([]);
      }

      // Foguete, rastro e estilhaços
      const slope = Math.atan2(
        -(GROWTH * value) * ((bottom - topEdge) / (top - 1)),
        (right - left) / spanSeconds,
      );
      if (status === 'ACTIVE' && elapsed >= 0 && !reducedMotion) {
        for (let i = 0; i < 2; i++) {
          const spread = slope + Math.PI + (Math.random() - 0.5) * 0.7;
          const speed = 40 + Math.random() * 70;
          sparks.current.push({ x: head.x, y: head.y, vx: Math.cos(spread) * speed, vy: Math.sin(spread) * speed, born: now, life: 380 + Math.random() * 320, color: Math.random() < 0.3 ? '#fff6d0' : '#56e8fa' });
        }
      }
      const endedAt = ended.current && session && ended.current.id === session.sessionId ? ended.current.at : 0;
      if (status === 'CRASHED' && endedAt && !reducedMotion && now - endedAt < 500 && !watched.current.exploded) {
        watched.current.exploded = true;
        for (let i = 0; i < 46; i++) {
          const angle = Math.random() * Math.PI * 2;
          const speed = 60 + Math.random() * 260;
          sparks.current.push({ x: head.x, y: head.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, born: now, life: 500 + Math.random() * 600, color: i % 3 === 0 ? '#ffd074' : '#ff5d7a' });
        }
      }
      sparks.current = sparks.current.filter((spark) => now - spark.born < spark.life);
      for (const spark of sparks.current) {
        const age = (now - spark.born) / 1000;
        const fade = 1 - (now - spark.born) / spark.life;
        context.globalAlpha = fade;
        context.fillStyle = spark.color;
        context.beginPath();
        context.arc(spark.x + spark.vx * age, spark.y + spark.vy * age + 90 * age * age, 1 + 2.2 * fade, 0, Math.PI * 2);
        context.fill();
      }
      context.globalAlpha = 1;

      if (session && seconds > 0 && status !== 'CRASHED') {
        context.save();
        context.translate(head.x, head.y);
        context.rotate(slope);
        context.shadowColor = accent;
        context.shadowBlur = 18;
        context.fillStyle = '#eafcff';
        context.beginPath();
        context.moveTo(15, 0);
        context.quadraticCurveTo(4, -7, -9, -6);
        context.lineTo(-13, -11);
        context.lineTo(-11, -3);
        context.lineTo(-11, 3);
        context.lineTo(-13, 11);
        context.lineTo(-9, 6);
        context.quadraticCurveTo(4, 7, 15, 0);
        context.fill();
        context.shadowBlur = 0;
        context.fillStyle = accent;
        context.beginPath();
        context.arc(3, 0, 2.6, 0, Math.PI * 2);
        context.fill();
        context.restore();
      }
      if (status === 'WON') {
        context.strokeStyle = '#7afaa1';
        context.lineWidth = 2;
        context.beginPath();
        context.arc(head.x, head.y, 20 + 3 * Math.sin(now / 260), 0, Math.PI * 2);
        context.stroke();
      }
      if (status === 'CRASHED' && endedAt && now - endedAt < 420 && !reducedMotion) {
        const burst = (now - endedAt) / 420;
        context.globalAlpha = 1 - burst;
        context.fillStyle = '#ff5d7a';
        context.beginPath();
        context.arc(head.x, head.y, 12 + 60 * burst, 0, Math.PI * 2);
        context.fill();
        context.globalAlpha = 1;
      }

      // O número grande e o retorno estimado acompanham cada quadro durante a rodada.
      if (status === 'ACTIVE') {
        if (valueEl.current) valueEl.current.textContent = `${multiplierText(value)}×`;
        if (payoutEl.current) payoutEl.current.textContent = formatMxc(Math.floor(session!.betCents * value));
        sounds.setEngine(value);
      }

      const settling = !!endedAt && now - endedAt < 1300;
      if (!reducedMotion && (status === 'ACTIVE' || sparks.current.length || settling)) frame = requestAnimationFrame(draw);
    };

    frame = requestAnimationFrame(draw);
    const observer = new ResizeObserver(() => { if (!frame) frame = requestAnimationFrame(draw); });
    observer.observe(element);
    const slowTick = reducedMotion && status === 'ACTIVE' ? window.setInterval(() => { if (!frame) frame = requestAnimationFrame(draw); }, 250) : 0;
    return () => {
      disposed = true;
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      if (slowTick) window.clearInterval(slowTick);
    };
  }, [session, reducedMotion, cap]);

  // Som do motor enquanto a rodada sobe.
  useEffect(() => {
    if (!active || beforeStart) return;
    sounds.startEngine();
    return () => sounds.stopEngine();
  }, [active, beforeStart]);

  const apply = useCallback((result: CrashResponse) => {
    clockOffset.current = result.serverTime - Date.now();
    setSession(result.session);
    setReady(true);
  }, []);

  /** Som, vibração e lista de rodadas quando a rodada termina. */
  const announce = useCallback((result: CrashResponse) => {
    if (result.session?.status === 'WON') {
      sounds.stopEngine(0.1);
      sounds.playCashout();
      haptics.cashout();
    } else if (result.session?.status === 'CRASHED') {
      sounds.playCrashBoom();
      haptics.mineHit();
    }
    if (result.session && result.session.status !== 'ACTIVE') window.setTimeout(loadRecent, 400);
  }, [loadRecent]);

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
      setEstimate(Math.min(10000, Math.max(1, Math.floor(Math.exp(GROWTH * elapsed) * 100) / 100)));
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
          announce(result);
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
  }, [active, session, token, apply, announce, fetchWallet]);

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
      if (action === 'start') {
        sounds.playChip();
        sounds.playLaunch();
        setEstimate(1);
        setBeforeStart(true);
      } else {
        announce(result);
      }
      apply(result);
      await fetchWallet();
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409 && failure.data.session) {
        setSession(failure.data.session);
        clockOffset.current = failure.data.serverTime - Date.now();
      } else if (failure instanceof ApiError && failure.status < 500) {
        sounds.playError();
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
    : session?.status === 'WON' ? `Retirada confirmada a ${multiplierText(session.cashedOutMultiplier ?? multiplier)}×`
    : session?.status === 'CRASHED' ? `Parou em ${multiplierText(session.crashPoint ?? multiplier)}×`
    : active ? beforeStart ? 'Rodada prestes a começar' : 'Rodada ativa' : 'Aguardando aposta';

  return (
    <div className="matrix-game-columns">
      <section className="matrix-stage matrix-crash-display grid content-center justify-items-center gap-3 overflow-hidden px-5 py-12 text-center"
        aria-label="Gráfico do Crash" data-status={session?.status} data-countdown={active && beforeStart ? true : undefined}>
        <div className="matrix-stage-label absolute left-4 top-4 flex items-center gap-2">
          <Activity size={16} aria-hidden="true" /> Multiplicador
        </div>
        {recent.length > 0 && (
          <ol className="crash-recent" aria-label="Pontos de parada das últimas rodadas">
            {recent.map((round) => (
              <li key={round.id} data-tier={round.crashPoint >= 10 ? 'high' : round.crashPoint >= 2 ? 'mid' : 'low'} className="tabular-nums">
                {multiplierText(round.crashPoint)}×
              </li>
            ))}
          </ol>
        )}
        <canvas ref={canvas} aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 h-full w-full" />
        <strong ref={valueEl} key={active ? 'live' : `rest-${session?.sessionId ?? 'none'}-${session?.status ?? ''}`}
          className="matrix-crash-value break-all tabular-nums">{active ? null : `${multiplierText(multiplier)}×`}</strong>
        <p role="status" className="matrix-round-state">{label}</p>
        {active && (
          <p className="crash-live-payout">
            Retirando agora: <strong ref={payoutEl} className="tabular-nums">{formatMxc(session.betCents)}</strong>
            <span>O servidor confirma o multiplicador da retirada.</span>
          </p>
        )}
      </section>
      <section aria-label="Controles do Crash" className="matrix-panel matrix-panel--sticky space-y-4 text-sm">
        <div className="matrix-control-heading">
          <Coins size={17} aria-hidden="true" /><h2 className="matrix-panel-title">{active ? 'Sua rodada' : 'Configurar aposta'}</h2>
        </div>
          {error && <p className="text-rose-300" role="alert">{error}</p>}
          {token && !ready && error && <button type="button" onClick={refresh} className="focus-ring min-h-11 text-[#7afaa1]">Atualizar situação</button>}
          {session && !active && (
            <dl className="matrix-summary tabular-nums">
              <div className="flex flex-wrap justify-between gap-x-3"><dt>Aposta</dt><dd>{formatMxc(session.betCents)}</dd></div>
              <div className="flex flex-wrap justify-between gap-x-3"><dt>Retorno total</dt><dd>{formatMxc(session.payoutCents)}</dd></div>
              <div className="flex flex-wrap justify-between gap-x-3 font-bold"><dt>Resultado líquido</dt><dd>{formatMxc(session.payoutCents - session.betCents, true)}</dd></div>
            </dl>
          )}
          {session && !active && <Link className="focus-ring inline-flex min-h-11 items-center text-[#7afaa1]" href="/history?game=CRASH">Ver histórico e conferir a rodada</Link>}
          {active ? (
            <>
              <p>Aposta em {modeLabel} <strong className="block tabular-nums">{formatMxc(session.betCents)}</strong></p>
              {session.autoCashoutMultiplier && (
                <p className="text-[#c9d9ce]">
                  Retirada automática em {multiplierText(session.autoCashoutMultiplier)}×
                  {session.cashoutCapped && ' (prêmio máximo desta rodada)'}
                </p>
              )}
              <button type="button" disabled={!ready || !!pending || estimate < 1.01 || beforeStart} onClick={() => void act('cashout')}
                className="matrix-primary focus-ring w-full">Retirar aposta</button>
            </>
          ) : (
            <form onSubmit={(event) => { event.preventDefault(); if (valid && ready) void act('start'); }} className="space-y-3">
              <label className="block">Valor da aposta em MXC
                <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" className="matrix-input focus-ring mt-1" />
              </label>
              <div className="matrix-inline-options" aria-label="Atalhos de aposta">
                {[1, 5, 10, 25].map((value) => (
                  <button key={value} type="button" aria-pressed={betCents === value * 100}
                    onClick={() => { sounds.playChip(); setAmount(String(value)); }}
                    className="matrix-choice focus-ring flex-1 whitespace-nowrap">{value} MXC</button>
                ))}
              </div>
              <label className="block">Retirada automática (opcional)
                <input value={auto} onChange={(e) => setAuto(e.target.value)} inputMode="decimal" placeholder="Ex. 2,00" className="matrix-input focus-ring mt-1" />
              </label>
              <div className="matrix-inline-options" aria-label="Atalhos de retirada automática">
                {['1,5', '2', '5', '10'].map((value) => (
                  <button key={value} type="button" aria-pressed={auto === value}
                    onClick={() => { sounds.playClick(); setAuto(auto === value ? '' : value); }}
                    className="matrix-choice focus-ring flex-1 whitespace-nowrap">{value}×</button>
                ))}
              </div>
              <button type="submit" disabled={!ready || !valid || !!pending} className="matrix-primary focus-ring w-full"><TrendingUp size={16} aria-hidden="true" /> Apostar em {modeLabel}</button>
            </form>
          )}
      </section>
    </div>
  );
}
