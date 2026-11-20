import haptics from './haptics';
import { create } from 'zustand';
import apiRequest, { ApiError, onSessionEnd } from './api';
import sounds from './sound';
import { getClientLocale } from './i18n/client-locale';
import { dictionaries } from './i18n/dictionaries';

export interface UserPreferences {
  theme: string;
  volume: number;
  soundMuted: boolean;
  reducedMotion: boolean;
  vibrationEnabled?: boolean;
  crtEnabled?: boolean;
  musicEnabled?: boolean;
}

export interface UserProfile {
  id: string;
  username: string;
  role: 'USER' | 'ADMIN';
  preferences?: UserPreferences;
  /** Nulo em contas antigas, criadas antes do cadastro com e-mail. */
  email?: string | null;
  emailVerified?: boolean;
  /** Endereço novo à espera de confirmação. */
  pendingEmail?: string | null;
  /** Falso em contas que entram por carteira Web3. */
  hasPassword?: boolean;
  createdAt?: string;
  lastLoginAt?: string | null;
}

export interface ToastItem {
  id: string;
  type: 'success' | 'win' | 'error' | 'info';
  title: string;
  message?: string;
}

export interface LiveRoundEvent {
  id: string;
  username: string;
  gameType: string;
  variant: string;
  mode: string;
  betCents: number;
  winCents: number;
  multiplier: number;
  createdAt: string;
}

function generateClientSeed(): string {
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const arr = new Uint8Array(12);
    window.crypto.getRandomValues(arr);
    return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return 'neo-' + Date.now().toString(16);
}

interface CasinoStore {
  token: string | null;
  user: UserProfile | null;
  mode: 'DEMO' | 'REAL';
  realBettingEnabled: boolean;
  cryptoNetwork: string | null;
  gameOdds: Record<string, number>;
  demoBalance: number; // in cents
  realBalance: number; // in cents
  lastDemoRefillAt: string | null;
  soundMuted: boolean;
  soundVolume: number;
  reducedMotion: boolean;
  vibrationEnabled: boolean;
  crtEnabled: boolean;
  musicEnabled: boolean;
  tableSkin: 'neon' | 'classic' | 'gold' | 'glitch' | 'terminal';
  clientSeed: string;
  toasts: ToastItem[];
  liveFeed: LiveRoundEvent[];
  socketConnected: boolean;

  // Actions
  setAuth: (token: string, user: UserProfile) => void;
  logout: () => void;
  setMode: (mode: 'DEMO' | 'REAL') => void;
  toggleMode: () => void;
  setTableSkin: (skin: 'neon' | 'classic' | 'gold' | 'glitch' | 'terminal') => void;
  toggleMute: () => void;
  setVolume: (vol: number) => void;
  toggleReducedMotion: () => void;
  toggleVibration: () => void;
  toggleCrt: () => void;
  toggleMusic: () => void;
  setClientSeed: (seed: string) => void;
  rotateClientSeed: () => string;
  setBalances: (demoBalance: number, realBalance: number) => void;
  addToast: (toast: Omit<ToastItem, 'id'>) => void;
  removeToast: (id: string) => void;
  setLiveFeed: (items: LiveRoundEvent[]) => void;
  pushLiveRound: (item: LiveRoundEvent) => void;
  setSocketConnected: (connected: boolean) => void;
  fetchWallet: () => Promise<void>;
  fetchServerStatus: () => Promise<void>;
  fetchProfile: () => Promise<void>;
  fetchLiveFeed: () => Promise<void>;
  refillDemo: () => Promise<string>;
  initFromStorage: () => void;
}

function saveUiSettings(get: () => CasinoStore) {
  if (typeof window === 'undefined') return;
  const s = get();
  const payload = {
    soundMuted: s.soundMuted,
    soundVolume: s.soundVolume,
    reducedMotion: s.reducedMotion,
    vibrationEnabled: s.vibrationEnabled,
    crtEnabled: s.crtEnabled,
    musicEnabled: s.musicEnabled,
    tableSkin: s.tableSkin,
    mode: s.mode,
  };
  try {
    localStorage.setItem('matrix_ui_settings', JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }

  if (s.token) {
    apiRequest('/auth/preferences', {
      method: 'PUT',
      body: JSON.stringify({
        preferences: {
          theme: s.tableSkin,
          volume: s.soundVolume,
          soundMuted: s.soundMuted,
          reducedMotion: s.reducedMotion,
          vibrationEnabled: s.vibrationEnabled,
          crtEnabled: s.crtEnabled,
          musicEnabled: s.musicEnabled,
        },
      }),
    }).catch(() => {});
  }
}

export const useCasinoStore = create<CasinoStore>((set, get) => ({
  token: null,
  user: null,
  mode: 'DEMO',
  realBettingEnabled: false,
  cryptoNetwork: null,
  gameOdds: {},
  demoBalance: 1000000,
  realBalance: 0,
  lastDemoRefillAt: null,
  soundMuted: false,
  soundVolume: 0.5,
  reducedMotion: false,
  vibrationEnabled: true,
  crtEnabled: false,
  musicEnabled: false,
  tableSkin: 'neon',
  clientSeed: 'matrix-default-seed',
  toasts: [],
  liveFeed: [],
  socketConnected: false,

  setAuth: (token, user) => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('matrix_auth_token', token);
    }
    set({ token, user });
    get().fetchWallet();
  },

  logout: () => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('matrix_auth_token');
    }
    set({ token: null, user: null, realBalance: 0, demoBalance: 1000000 });
  },

  setMode: (mode) => {
    sounds.playClick(1000);
    set({ mode: get().cryptoNetwork === 'dev' ? 'DEMO' : mode });
    saveUiSettings(get);
  },

  toggleMode: () => {
    sounds.playClick(1000);
    const newMode = get().realBettingEnabled && get().mode === 'DEMO' ? 'REAL' : 'DEMO';
    set({ mode: newMode });
    saveUiSettings(get);
  },

  setTableSkin: (skin) => {
    sounds.playClick(850);
    set({ tableSkin: skin });
    saveUiSettings(get);
  },

  toggleMute: () => {
    const newMuted = !get().soundMuted;
    sounds.setMuted(newMuted);
    if (!newMuted) sounds.playToggle(true);
    set({ soundMuted: newMuted });
    saveUiSettings(get);
  },

  toggleMusic: () => {
    const musicEnabled = !get().musicEnabled;
    sounds.unlock();
    sounds.setMusic(musicEnabled);
    sounds.playToggle(musicEnabled);
    set({ musicEnabled });
    saveUiSettings(get);
  },

  setVolume: (vol) => {
    sounds.setVolume(vol);
    set({ soundVolume: vol });
    saveUiSettings(get);
  },

  toggleVibration: () => {
    const vibrationEnabled = !get().vibrationEnabled;
    haptics.setEnabled(vibrationEnabled);
    set({ vibrationEnabled });
    saveUiSettings(get);
  },

  toggleReducedMotion: () => {
    sounds.playClick();
    set((state) => ({ reducedMotion: !state.reducedMotion }));
    saveUiSettings(get);
  },

  toggleCrt: () => {
    sounds.playClick();
    set((state) => ({ crtEnabled: !state.crtEnabled }));
    saveUiSettings(get);
  },

  setClientSeed: (seed) => {
    const clean = seed.trim().slice(0, 64) || generateClientSeed();
    if (typeof window !== 'undefined') {
      localStorage.setItem('matrix_client_seed', clean);
    }
    set({ clientSeed: clean });
  },

  rotateClientSeed: () => {
    const next = generateClientSeed();
    if (typeof window !== 'undefined') {
      localStorage.setItem('matrix_client_seed', next);
    }
    set({ clientSeed: next });
    return next;
  },

  setBalances: (demoBalance, realBalance) => {
    set({ demoBalance, realBalance });
  },

  addToast: (toast) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((state) => ({
      toasts: [...state.toasts.slice(-4), { ...toast, id }],
    }));
    setTimeout(() => {
      get().removeToast(id);
    }, 4200);
  },

  removeToast: (id) => {
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
  },

  setLiveFeed: (items) => {
    set({ liveFeed: items });
  },

  pushLiveRound: (item) => {
    set((state) => {
      if (state.liveFeed.some((existing) => existing.id === item.id)) {
        return state;
      }
      return {
        liveFeed: [item, ...state.liveFeed].slice(0, 25),
      };
    });
  },

  setSocketConnected: (connected) => {
    set({ socketConnected: connected });
  },

  fetchWallet: async () => {
    const token = get().token;
    if (!token) return;
    try {
      const data = await apiRequest('/wallet', {}, token);
      if (get().token !== token) return;
      set({
        demoBalance: data.demoBalance,
        realBalance: data.realBalance,
        lastDemoRefillAt: data.lastDemoRefillAt,
      });
    } catch {
      // Ignore if unauthenticated
    }
  },

  fetchServerStatus: async () => {
    try {
      const data = await apiRequest('/health');
      const enabled = Boolean(data?.realBetting);
      const net = data?.cryptoNetwork || null;
      set({
        realBettingEnabled: enabled,
        cryptoNetwork: net,
        gameOdds: data.gameOdds ?? {},
        mode: enabled ? (get().realBettingEnabled ? get().mode : 'REAL') : 'DEMO',
      });
    } catch {
      // Ignore health fetch error
    }
  },

  fetchProfile: async () => {
    const token = get().token;
    if (!token) return;
    try {
      const profile = await apiRequest('/auth/me', {}, token);
      if (get().token !== token) return;
      set({ user: profile });
      if (profile.preferences) {
        if (profile.preferences.soundMuted !== undefined) {
          sounds.setMuted(profile.preferences.soundMuted);
          set({ soundMuted: profile.preferences.soundMuted });
        }
        if (profile.preferences.volume !== undefined) {
          sounds.setVolume(profile.preferences.volume);
          set({ soundVolume: profile.preferences.volume });
        }
        if (profile.preferences.reducedMotion !== undefined) {
          set({ reducedMotion: profile.preferences.reducedMotion });
        }
        if (typeof profile.preferences.vibrationEnabled === 'boolean') {
          haptics.setEnabled(profile.preferences.vibrationEnabled);
          set({ vibrationEnabled: profile.preferences.vibrationEnabled });
        }
        if (profile.preferences.crtEnabled !== undefined) {
          set({ crtEnabled: profile.preferences.crtEnabled });
        }
        if (typeof profile.preferences.musicEnabled === 'boolean') {
          sounds.setMusic(profile.preferences.musicEnabled);
          set({ musicEnabled: profile.preferences.musicEnabled });
        }
      }
    } catch (error) {
      // Conta bloqueada e sessões encerradas são tratadas por `onSessionEnd`, para qualquer chamada.
      if (get().token !== token || !(error instanceof ApiError) || error.status !== 401) return;
      // Expired or invalid token
      if (typeof window !== 'undefined') {
        localStorage.removeItem('matrix_auth_token');
      }
      set({ token: null, user: null });
    }
  },

  fetchLiveFeed: async () => {
    try {
      const res = await apiRequest('/games/live-feed?limit=20');
      if (Array.isArray(res.feed)) {
        set({ liveFeed: res.feed });
      }
    } catch {
      // Ignore live feed errors
    }
  },

  refillDemo: async () => {
    sounds.playClick(1200);
    const res = await apiRequest('/wallet/refill-demo', { method: 'POST' });
    set({ demoBalance: res.demoBalance });
    sounds.playWin();
    return res.message;
  },

  initFromStorage: () => {
    if (typeof window === 'undefined') return;

    // Load local UI preferences
    try {
      const rawUi = localStorage.getItem('matrix_ui_settings');
      if (rawUi) {
        const ui = JSON.parse(rawUi);
        if (ui.soundMuted !== undefined) {
          sounds.setMuted(ui.soundMuted);
          set({ soundMuted: ui.soundMuted });
        }
        if (ui.soundVolume !== undefined) {
          sounds.setVolume(ui.soundVolume);
          set({ soundVolume: ui.soundVolume });
        }
        if (typeof ui.vibrationEnabled === 'boolean') {
          haptics.setEnabled(ui.vibrationEnabled);
          set({ vibrationEnabled: ui.vibrationEnabled });
        }
        if (ui.reducedMotion !== undefined) set({ reducedMotion: ui.reducedMotion });
        if (ui.crtEnabled !== undefined) set({ crtEnabled: ui.crtEnabled });
        if (typeof ui.musicEnabled === 'boolean') {
          sounds.setMusic(ui.musicEnabled);
          set({ musicEnabled: ui.musicEnabled });
        }
        if (ui.tableSkin) set({ tableSkin: ui.tableSkin });

      }
    } catch {
      // Ignore malformed settings
    }

    // Load or generate client seed
    let savedSeed = localStorage.getItem('matrix_client_seed');
    if (!savedSeed) {
      savedSeed = generateClientSeed();
      localStorage.setItem('matrix_client_seed', savedSeed);
    }
    set({ clientSeed: savedSeed });

    // Fetch server mode and public live feed
    get().fetchServerStatus();
    get().fetchLiveFeed();

    // Hydrate auth session
    const savedToken = localStorage.getItem('matrix_auth_token');
    if (savedToken) {
      set({ token: savedToken });
      get().fetchProfile();
      get().fetchWallet();
    }
  },
}));

// O servidor recusou a sessão em uso (conta bloqueada pela gestão, ou sessões encerradas pela troca de senha
// ou pelo próprio dono): esta aba sai da conta e explica o motivo, em vez de falhar a cada clique.
onSessionEnd((reason, token) => {
  const state = useCasinoStore.getState();
  if (state.token !== token) return;
  if (typeof window !== 'undefined') localStorage.removeItem('matrix_auth_token');
  useCasinoStore.setState({ token: null, user: null, realBalance: 0, demoBalance: 1000000 });
  const d = dictionaries[getClientLocale()].storeToasts;
  state.addToast({
    type: 'error',
    title: reason === 'blocked' ? d.blockedTitle : d.revokedTitle,
    message: reason === 'blocked' ? d.blockedMsg : d.revokedMsg,
  });
});
