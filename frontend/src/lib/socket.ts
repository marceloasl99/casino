import { io, Socket } from 'socket.io-client';
import { useCasinoStore, LiveRoundEvent } from './store';
import { isOwnJackpot, usePulse } from './pulse';
import { formatMxc } from './format';
import sounds from './sound';

let socket: Socket | null = null;
let currentToken: string | null | undefined = undefined;

function getSocketUrl(): string {
  if (typeof window === 'undefined') return 'http://localhost:3001';
  if (window.location.port === '3000') {
    return `${window.location.protocol}//${window.location.hostname}:3001`;
  }
  return window.location.origin;
}

export function connectSocket(token: string | null): Socket | null {
  if (typeof window === 'undefined') return null;

  if (socket && currentToken === token) {
    if (!socket.connected) {
      socket.connect();
    }
    return socket;
  }

  if (socket) {
    socket.disconnect();
    socket = null;
  }

  currentToken = token;
  const url = getSocketUrl();

  socket = io(url, {
    path: '/socket.io/',
    auth: token ? { token } : undefined,
    transports: ['websocket', 'polling'],
    reconnectionAttempts: 10,
    reconnectionDelay: 1500,
  });

  socket.on('environment:changed', () => { void useCasinoStore.getState().fetchServerStatus(); });
  socket.on('connect', () => {
    void useCasinoStore.getState().fetchServerStatus();
    useCasinoStore.getState().setSocketConnected(true);
  });

  socket.on('disconnect', () => {
    useCasinoStore.getState().setSocketConnected(false);
  });

  socket.on('casino:live_round', (event: LiveRoundEvent) => {
    useCasinoStore.getState().pushLiveRound(event);
  });

  socket.on('jackpot:update', (data: { mode: string; jackpotCents: number }) => {
    if (Number.isFinite(data?.jackpotCents)) usePulse.getState().setJackpot(data.mode, data.jackpotCents);
  });

  socket.on('jackpot:won', (data: { mode: string; playerPrizeCents: number; jackpotCents?: number }) => {
    if (Number.isFinite(data?.jackpotCents)) usePulse.getState().setJackpot(data.mode, data.jackpotCents!);
    if (!Number.isFinite(data?.playerPrizeCents)) return;
    window.setTimeout(() => {
      if (isOwnJackpot()) return;
      sounds.playNotify();
      useCasinoStore.getState().addToast({
        type: 'win',
        title: 'O jackpot saiu',
        message: `Um jogador levou ${formatMxc(data.playerPrizeCents)} nos caça-níqueis${data.mode === 'REAL' ? '' : ' (demo)'}.`,
      });
    }, 2500);
  });

  socket.on('wallet:updated', (data: { demoBalance: number; realBalance: number }) => {
    const store = useCasinoStore.getState();
    const prevReal = store.realBalance;
    store.setBalances(data.demoBalance, data.realBalance);
    if (data.realBalance > prevReal) {
      const diff = ((data.realBalance - prevReal) / 100).toFixed(2);
      store.addToast({
        type: 'success',
        title: 'Saldo atualizado',
        message: `+${diff} MXC no saldo real`,
      });
    }
  });

  return socket;
}

export function disconnectSocket(): void {
  if (socket) {
    socket.disconnect();
    socket = null;
    currentToken = undefined;
  }
  useCasinoStore.getState().setSocketConnected(false);
}

export function getSocket(): Socket | null {
  return socket;
}
