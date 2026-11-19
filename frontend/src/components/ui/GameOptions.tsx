'use client';

import { useEffect, useRef, type ReactNode } from 'react';

export default function GameOptions({ summary, children }: { summary: string; children: ReactNode }) {
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const desktop = matchMedia('(min-width: 768px)');
    const sync = () => { if (details.current) details.current.open = desktop.matches; };
    sync();
    desktop.addEventListener('change', sync);
    return () => desktop.removeEventListener('change', sync);
  }, []);
  return <details className="game-options" ref={details}>
    <summary className="focus-ring">{summary}</summary>
    <div className="space-y-2">{children}</div>
  </details>;
}
