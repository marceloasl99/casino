import { create } from 'zustand';
import apiRequest from './api';

export interface TopWin {
  id: string;
  username: string;
  gameType: string;
  variant: string;
  mode: string;
  betCents: number;
  winCents: number;
  createdAt: string;
}

export interface MyStats {
  totalRounds: number;
  wins: number;
  winRatePercent: number;
  totalWageredCents: number;
  totalWonCents: number;
  netProfitCents: number;
  biggestWinCents: number;
  biggestMultiplier: number;
  favoriteGame: string;
}

interface PulseStore {
  loaded: boolean;
  online: number;
  rounds24h: number;
  jackpotCents: { DEMO: number; REAL: number };
  topWins: TopWin[];
  myStats: MyStats | null;
  setJackpot: (mode: string, cents: number) => void;
  refresh: () => Promise<void>;
  refreshMyStats: (token: string | null) => Promise<void>;
}

export const usePulse = create<PulseStore>((set) => ({
  loaded: false,
  online: 0,
  rounds24h: 0,
  jackpotCents: { DEMO: 0, REAL: 0 },
  topWins: [],
  myStats: null,
  setJackpot: (mode, cents) => set((state) => ({
    jackpotCents: { ...state.jackpotCents, [mode === 'REAL' ? 'REAL' : 'DEMO']: cents },
  })),
  refresh: async () => {
    try {
      const data = await apiRequest('/games/pulse');
      set({
        loaded: true,
        online: data.online ?? 0,
        rounds24h: data.rounds24h ?? 0,
        jackpotCents: data.jackpotCents ?? { DEMO: 0, REAL: 0 },
        topWins: Array.isArray(data.topWins) ? data.topWins : [],
      });
    } catch {
      // Os painéis mantêm o último valor conhecido.
    }
  },
  refreshMyStats: async (token) => {
    if (!token) return set({ myStats: null });
    try {
      const result = await apiRequest('/games/stats/me', {}, token);
      set({ myStats: result.stats ?? null });
    } catch {
      // Sessão expirada ou servidor fora do ar: o painel some sozinho.
    }
  },
}));

// O servidor anuncia o acerto do jackpot a todos antes de responder ao giro do vencedor.
// A tela do caça-níqueis marca o próprio acerto para que o aviso geral não apareça para quem ganhou.
let ownJackpotAt = 0;
export function noteOwnJackpot() { ownJackpotAt = Date.now(); }
export function isOwnJackpot() { return Date.now() - ownJackpotAt < 10000; }

let watchers = 0;
let timer: number | undefined;

/** Um único ciclo de atualização para todos os painéis montados. Devolve a função que encerra a assinatura. */
export function watchPulse() {
  watchers += 1;
  if (watchers === 1) {
    const tick = () => { if (!document.hidden) void usePulse.getState().refresh(); };
    tick();
    timer = window.setInterval(tick, 20000);
  }
  return () => {
    watchers -= 1;
    if (watchers === 0 && timer !== undefined) { window.clearInterval(timer); timer = undefined; }
  };
}
