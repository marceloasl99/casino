'use client';

import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useCasinoStore } from '../../lib/store';
import { CheckCircle2, AlertTriangle, Info, Trophy, X } from 'lucide-react';

export const ToastContainer: React.FC = () => {
  const toasts = useCasinoStore((s) => s.toasts);
  const removeToast = useCasinoStore((s) => s.removeToast);

  const getStyle = (type: string) => {
    switch (type) {
      case 'win':
        return {
          border: 'border-[#00FF41]/70 bg-[#05140b]/95 shadow-neon-green',
          icon: <Trophy className="w-4 h-4 text-[#F5B800]" aria-hidden="true" />,
          title: 'text-[#00FF41]',
        };
      case 'success':
        return {
          border: 'border-[#00D9FF]/70 bg-[#041219]/95 shadow-neon-cyan',
          icon: <CheckCircle2 className="w-4 h-4 text-[#00D9FF]" aria-hidden="true" />,
          title: 'text-[#00D9FF]',
        };
      case 'error':
        return {
          border: 'border-rose-500/80 bg-[#1c070d]/95 shadow-neon-red',
          icon: <AlertTriangle className="w-4 h-4 text-rose-400" aria-hidden="true" />,
          title: 'text-rose-300',
        };
      case 'info':
      default:
        return {
          border: 'border-[#00FF41]/30 bg-[#080E0B]/95',
          icon: <Info className="w-4 h-4 text-[#00FF41]" aria-hidden="true" />,
          title: 'text-white',
        };
    }
  };

  return (
    <div
      role="region"
      aria-live="polite"
      aria-label="Notifications"
      className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-5 right-3 sm:right-5 z-50 flex flex-col gap-2 w-[calc(100%-1.5rem)] max-w-sm pointer-events-none"
    >
      <AnimatePresence>
        {toasts.map((toast) => {
          const st = getStyle(toast.type);
          return (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, x: 32, scale: 0.96 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 32, scale: 0.94 }}
              transition={{ duration: 0.2 }}
              className={`pointer-events-auto rounded-xl border ${st.border} p-3.5 font-mono text-xs backdrop-blur-md`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="mt-0.5 shrink-0">{st.icon}</div>
                  <div className="min-w-0">
                    <div className={`font-bold tracking-wider ${st.title}`}>{toast.title}</div>
                    {toast.message && (
                      <div className="text-[#9BB0A5] mt-0.5 leading-snug break-words">{toast.message}</div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => removeToast(toast.id)}
                  className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-[#9BB0A5] hover:text-white transition-colors focus-ring cursor-pointer shrink-0"
                  aria-label="Dismiss notification"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};

export default ToastContainer;
