'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useRef } from 'react';
import { ArrowLeftRight, Search, Settings2, Volume2, VolumeX, X } from 'lucide-react';
import { useCasinoStore } from '../../lib/store';
import { formatMxc } from '../../lib/format';

import ExchangeRate from './ExchangeRate';
import CountUp from '../fx/CountUp';

const destinations = [
  { href: '/lobby', label: 'Lobby' },
  { href: '/wallet', label: 'Carteira' },
  { href: '/history', label: 'Histórico' },
  { href: '/ranking', label: 'Ranking' },
];

export default function Navbar() {
  const dev = useCasinoStore((s) => s.cryptoNetwork === 'dev');
  const pathname = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const { token, user, logout, demoBalance, realBalance, mode, soundMuted, soundVolume, vibrationEnabled, reducedMotion, crtEnabled, musicEnabled,
    toggleMute, setVolume, toggleVibration, toggleReducedMotion, toggleCrt, toggleMusic } = useCasinoStore();
  const balance = mode === 'REAL' ? realBalance : demoBalance;

  return (
    <header className="site-top sticky top-0 z-40 border-b border-emerald-900 bg-[#08100d] pt-[env(safe-area-inset-top)]">
      {dev && <div role="status" className="dev-bar">AMBIENTE DEV · Créditos de teste sem valor real</div>}
      <div className="mx-auto flex min-h-11 max-w-7xl items-center justify-between gap-2 px-3.5 sm:px-6 lg:px-8 xl:max-w-[120rem] xl:px-4">
        <Link href="/lobby" className="focus-ring flex min-h-11 shrink-0 items-center gap-2 rounded-lg font-display text-xs font-bold text-[#7afaa1] sm:text-sm" translate="no">
          <img src="/brand/mark.svg" width="26" height="26" alt="" className="shrink-0" /><span>xCyber MatriX<small className="mobile-rate"><ExchangeRate /></small></span>
        </Link>
        <div className="desktop-rate"><ArrowLeftRight size={13} aria-hidden="true" /><ExchangeRate /><span>(MatriX Coin)</span></div>
        <nav className="hidden gap-1 md:flex" aria-label="Navegação principal">
          {destinations.map(({ href, label }) => (
            <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined}
              className="focus-ring flex min-h-11 items-center rounded-lg px-3 text-sm text-[#abbeb3] hover:text-white aria-[current=page]:bg-emerald-950 aria-[current=page]:text-[#7afaa1]">{label}</Link>
          ))}
        </nav>
        <div className="flex min-w-0 items-center justify-end gap-2">
          <button type="button" className="site-search focus-ring" aria-label="Buscar mesa ou página" aria-keyshortcuts="Control+K"
            onClick={() => window.dispatchEvent(new Event('matrix:quick-search'))}>
            <Search size={16} aria-hidden="true" /><span>Buscar</span><kbd>Ctrl K</kbd>
          </button>
          {token ? (
            <Link
              href="/wallet"
              aria-label={`Carteira de ${user?.username ?? "usuário"}, saldo ${mode === 'REAL' ? 'real' : 'demo'} ${formatMxc(balance)}`}
              className="focus-ring flex min-w-0 min-h-11 flex-col justify-center items-end rounded-lg px-1 text-xs font-semibold text-[#7afaa1]"
            >
              <span className="max-w-full truncate text-white">{user?.username}</span>
              <span className="max-w-full truncate">{mode === 'REAL' ? 'Real' : 'Demo'} · <CountUp cents={balance} format={formatMxc} duration={600} /></span>
            </Link>
          ) : (
            <Link href="/login" className="focus-ring flex min-h-11 items-center rounded-lg px-2 text-sm font-semibold text-[#7afaa1]">Entrar</Link>
          )}
          <button type="button" aria-label={soundMuted ? 'Ligar o som' : 'Desligar o som'} aria-pressed={!soundMuted} onClick={toggleMute}
            className="focus-ring hidden h-11 w-11 shrink-0 place-items-center rounded-lg border border-emerald-900 text-[#abbeb3] hover:text-white sm:grid">
            {soundMuted ? <VolumeX size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
          </button>
          <button type="button" aria-label="Conta e preferências" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}
            className="focus-ring grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-emerald-900 text-[#abbeb3]">
            <Settings2 size={18} aria-hidden="true" />
          </button>
        </div>
      </div>


      <dialog ref={dialog} aria-labelledby="preferences-title" className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-sm overflow-auto rounded-2xl border border-emerald-800 bg-[#0a1510] p-5 text-[#f2f7f4] backdrop:bg-black/80">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="preferences-title" className="font-bold">Conta e preferências</h2>
          <button type="button" aria-label="Fechar preferências" onClick={() => dialog.current?.close()} className="focus-ring grid h-11 w-11 place-items-center rounded-lg">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {token && (
          <div className="my-2 flex flex-wrap items-center gap-x-4 border-b border-emerald-900 pb-2">
            <span className="break-all text-sm">{user?.username}</span>
            <Link href="/conta" className="focus-ring inline-flex min-h-11 items-center text-sm text-[#7afaa1]" onClick={() => dialog.current?.close()}>Minha conta</Link>
            {user?.role === 'ADMIN' && <Link href="/admin.html" className="focus-ring inline-flex min-h-11 items-center text-sm text-[#7afaa1]" onClick={() => dialog.current?.close()}>Administração</Link>}
            <button type="button" onClick={() => { logout(); dialog.current?.close(); }} className="focus-ring min-h-11 text-sm text-rose-300">Sair</button>
          </div>
        )}
        <div className="grid gap-1 text-sm">
          <label className="flex min-h-11 items-center justify-between gap-3">Efeitos sonoros <input type="checkbox" checked={!soundMuted} onChange={toggleMute} className="accent-[#00ff41]" /></label>
          {!soundMuted && <label className="flex min-h-11 items-center justify-between gap-3">Volume <input type="range" min={0} max={1} step={0.05} value={soundVolume} onChange={(e) => setVolume(Number(e.target.value))} className="accent-[#00ff41]" /></label>}
          {!soundMuted && <label className="flex min-h-11 items-center justify-between gap-3">Música ambiente <input type="checkbox" checked={musicEnabled} onChange={toggleMusic} className="accent-[#00ff41]" /></label>}
          <label className="flex min-h-11 items-center justify-between gap-3">Vibração <input type="checkbox" checked={vibrationEnabled} onChange={toggleVibration} className="accent-[#00ff41]" /></label>
          <label className="flex min-h-11 items-center justify-between gap-3">Reduzir movimento <input type="checkbox" checked={reducedMotion} onChange={toggleReducedMotion} className="accent-[#00ff41]" /></label>
          <label className="flex min-h-11 items-center justify-between gap-3">Filtro CRT <input type="checkbox" checked={crtEnabled} onChange={toggleCrt} className="accent-[#00ff41]" /></label>
        </div>
      </dialog>
    </header>
  );
}
