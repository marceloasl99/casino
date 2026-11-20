'use client';

import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from '../../lib/motion';

/** Leva o número exibido até `target` com desaceleração. Com movimento reduzido, troca na hora. */
export function useCountUp(target: number, duration = 700) {
  const reducedMotion = useReducedMotion();
  const [display, setDisplay] = useState(target);
  const current = useRef(target);

  useEffect(() => {
    if (reducedMotion || current.current === target) {
      current.current = target;
      setDisplay(target);
      return;
    }
    const from = current.current;
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const value = from + (target - from) * (1 - (1 - progress) ** 3);
      current.current = value;
      setDisplay(progress === 1 ? target : value);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, duration, reducedMotion]);

  return display;
}

/** Valor em centavos que sobe ou desce até o novo total. */
export default function CountUp({ cents, format, duration, className }: {
  cents: number;
  format: (cents: number) => string;
  duration?: number;
  className?: string;
}) {
  const value = useCountUp(cents, duration);
  return (
    <span className={className}>
      <span className="sr-only">{format(cents)}</span>
      <span aria-hidden="true">{format(Math.round(value))}</span>
    </span>
  );
}
