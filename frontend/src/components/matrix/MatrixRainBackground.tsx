'use client';

import React, { useEffect, useRef } from 'react';
import { useReducedMotion } from '../../lib/motion';

interface MatrixRainProps {
  color?: string;
  speed?: number;
}

export const MatrixRainBackground: React.FC<MatrixRainProps> = ({
  color = '#00FF41',
  speed = 33,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (reducedMotion) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId: number;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const chars = '01ﾊﾐﾋｰｳｼﾅﾓﾆｻﾜﾂｵﾘｱﾎﾃﾏｹﾒｴｶｷﾑﾕﾗｾﾈｽﾀﾇﾍXYZΩΨ§±';
    const fontSize = 14;
    let columns = Math.floor(width / fontSize);
    let drops: number[] = Array.from({ length: columns }).map(() => Math.floor(Math.random() * -50));

    const handleResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
      columns = Math.floor(width / fontSize);
      drops = Array.from({ length: columns }).map(() => Math.floor(Math.random() * -50));
    };

    window.addEventListener('resize', handleResize);

    let lastTime = 0;
    const render = (time: number) => {
      if (!document.hidden && window.innerWidth >= 768 && time - lastTime > speed) {
        lastTime = time;

        // Semi-transparent black wash for fading trail
        ctx.fillStyle = 'rgba(0, 0, 0, 0.07)';
        ctx.fillRect(0, 0, width, height);

        ctx.font = `${fontSize}px 'Fira Code', 'Share Tech Mono', monospace`;

        for (let i = 0; i < drops.length; i++) {
          const char = chars[Math.floor(Math.random() * chars.length)];
          const x = i * fontSize;
          const y = drops[i] * fontSize;

          // Head character is glowing white/bright green
          ctx.fillStyle = Math.random() > 0.85 ? '#FFFFFF' : color;
          ctx.fillText(char, x, y);

          if (y > height && Math.random() > 0.975) {
            drops[i] = 0;
          } else {
            drops[i]++;
          }
        }
      }
      animationFrameId = requestAnimationFrame(render);
    };

    const desktop = window.matchMedia('(min-width: 768px)');
    function updateLoop() {
      cancelAnimationFrame(animationFrameId);
      if (desktop.matches && !document.hidden) animationFrameId = requestAnimationFrame(render);
    }
    updateLoop();
    desktop.addEventListener('change', updateLoop);
    document.addEventListener('visibilitychange', updateLoop);
    return () => {
      desktop.removeEventListener('change', updateLoop);
      document.removeEventListener('visibilitychange', updateLoop);
      window.removeEventListener('resize', handleResize);
      cancelAnimationFrame(animationFrameId);
    };
  }, [reducedMotion, color, speed]);

  if (reducedMotion) {
    return (
      <div className="fixed inset-0 -z-10 bg-[#000000] opacity-90 pointer-events-none" />
    );
  }

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true" className="fixed inset-0 -z-10 hidden pointer-events-none opacity-30 md:block"
    />
  );
};

export default MatrixRainBackground;
