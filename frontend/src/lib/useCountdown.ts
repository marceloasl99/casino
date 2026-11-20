'use client';

import { useEffect, useState } from 'react';

/** Segundos que faltam até `seconds` zerar, a partir de cada `start()`. Usado na espera para reenviar um código. */
export function useCountdown() {
  const [until, setUntil] = useState(0);
  const [left, setLeft] = useState(0);

  useEffect(() => {
    if (!until) return;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setLeft(remaining);
      if (!remaining) setUntil(0);
    };
    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [until]);

  return { left, start: (seconds: number) => setUntil(Date.now() + seconds * 1000) };
}
