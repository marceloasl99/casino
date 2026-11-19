'use client';

import { useSyncExternalStore } from 'react';
import { useCasinoStore } from './store';

const motionQuery = '(prefers-reduced-motion: reduce)';

function subscribe(onChange: () => void) {
  const media = window.matchMedia(motionQuery);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

export function useReducedMotion() {
  const preference = useCasinoStore((state) => state.reducedMotion);
  const systemPreference = useSyncExternalStore(subscribe, () => window.matchMedia(motionQuery).matches, () => false);
  return preference || systemPreference;
}
