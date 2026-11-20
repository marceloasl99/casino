import { create } from 'zustand';
import { tableByHref } from './catalog';

const KEY = 'matrix_library_v1';
const RECENT_LIMIT = 6;

interface Library {
  ready: boolean;
  favorites: string[];
  recent: string[];
  hydrate: () => void;
  toggleFavorite: (href: string) => boolean;
  visit: (href: string) => void;
}

function persist(favorites: string[], recent: string[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ favorites, recent }));
  } catch {
    // Sem armazenamento (aba anônima, cota cheia): a lista vale só nesta visita.
  }
}

/** Mesas favoritas e visitadas por último. Ficam só neste navegador. */
export const useLibrary = create<Library>((set, get) => ({
  ready: false,
  favorites: [],
  recent: [],
  hydrate: () => {
    if (get().ready || typeof window === 'undefined') return;
    let favorites: string[] = [];
    let recent: string[] = [];
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
      const known = (list: unknown) => (Array.isArray(list) ? list.filter((href): href is string => typeof href === 'string' && !!tableByHref(href)) : []);
      favorites = known(saved.favorites);
      recent = known(saved.recent).slice(0, RECENT_LIMIT);
    } catch {
      // Conteúdo inválido: começa vazio.
    }
    set({ ready: true, favorites, recent });
  },
  toggleFavorite: (href) => {
    const current = get().favorites;
    const added = !current.includes(href);
    const favorites = added ? [...current, href] : current.filter((item) => item !== href);
    set({ favorites });
    persist(favorites, get().recent);
    return added;
  },
  visit: (href) => {
    if (!tableByHref(href)) return;
    const recent = [href, ...get().recent.filter((item) => item !== href)].slice(0, RECENT_LIMIT);
    set({ recent });
    persist(get().favorites, recent);
  },
}));
