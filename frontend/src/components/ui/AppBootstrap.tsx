'use client';

import { usePathname } from 'next/navigation';
import React, { useEffect, useRef } from 'react';
import { useReducedMotion } from '../../lib/motion';
import { useCasinoStore } from '../../lib/store';
import { connectSocket } from '../../lib/socket';
import { useLibrary } from '../../lib/library';

export const AppBootstrap: React.FC = () => {
  const pathname = usePathname();
  const initFromStorage = useCasinoStore((s) => s.initFromStorage);
  const token = useCasinoStore((s) => s.token);
  const crtEnabled = useCasinoStore((s) => s.crtEnabled);
  const reducedMotion = useReducedMotion();
  const initializedRef = useRef(false);

  useEffect(() => {
    if (!initializedRef.current) {
      initializedRef.current = true;
      initFromStorage();
      useLibrary.getState().hydrate();
    }
  }, [initFromStorage]);

  useEffect(() => {
    const socket = connectSocket(token);
    if (!socket || !token) return;
    const report = () => {
      if (socket.connected) socket.emit('presence:game', document.hidden ? null : pathname.match(/^\/games\/([^/]+)/)?.[1] ?? null);
    };
    report();
    socket.on('connect', report);
    document.addEventListener('visibilitychange', report);
    return () => {
      socket.off('connect', report);
      document.removeEventListener('visibilitychange', report);
    };
  }, [token, pathname]);

  // O CSS global lê este atributo para ligar ou desligar animações conforme a preferência do jogador e do sistema.
  useEffect(() => {
    document.documentElement.dataset.motion = reducedMotion ? 'reduced' : 'full';
  }, [reducedMotion]);

  useEffect(() => {
    const refresh = () => { if (!document.hidden) void useCasinoStore.getState().fetchServerStatus(); };
    const timer = window.setInterval(refresh, 15000);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, []);
  if (!crtEnabled || reducedMotion) return null;

  return <div className="fixed inset-0 z-30 scanlines pointer-events-none opacity-45" />;
};

export default AppBootstrap;
