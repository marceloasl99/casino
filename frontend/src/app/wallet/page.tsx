'use client';

import { useState } from 'react';
import Link from 'next/link';
import ExchangeRate from '../../components/ui/ExchangeRate';
import NanoCashier from '../../components/ui/NanoCashier';
import { useCasinoStore } from '../../lib/store';
import apiRequest from '../../lib/api';
import { useI18n } from '../../lib/i18n/I18nProvider';

const MXC_PER_XNO = 1000;

function WalletHeader() {
  const { t } = useI18n();
  return (
    <header className="wallet-mast text-center space-y-2 py-2">
      <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white">
        {t.wallet.titlePrefix} <span className="text-[#7afaa1]">{t.wallet.titleAccent}</span>
      </h1>
      <p className="text-xs uppercase tracking-widest text-[#edcf85] font-semibold">
        {t.wallet.officialRate}
      </p>
      <div className="inline-flex items-center gap-2 rounded-full border border-emerald-800/80 bg-emerald-950/70 px-4 py-1.5 shadow-sm">
        <span className="text-sm font-bold text-white font-mono">
          <ExchangeRate />
        </span>
      </div>
    </header>
  );
}

export default function WalletPage() {
  const { token, demoBalance, realBalance, mode, setMode, realBettingEnabled, fetchWallet } = useCasinoStore();
  const network = useCasinoStore((s) => s.cryptoNetwork);
  const { t, formatMxc, formatNumber } = useI18n();
  const isRealMode = realBettingEnabled || mode === 'REAL';
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const mxcCentsToXno = (cents: number): string => {
    if (!cents || cents <= 0) return '0 XNO';
    const xno = cents / (MXC_PER_XNO * 100);
    return `${formatNumber(xno, { minimumFractionDigits: 3, maximumFractionDigits: 6 })} XNO`;
  };

  async function refill() {
    if (busy) return;
    setBusy(true);
    try {
      await apiRequest('/wallet/refill-demo', { method: 'POST' });
      await fetchWallet();
      setNotice(t.wallet.refillSuccess);
    } catch {
      setNotice(t.wallet.refillError);
    } finally {
      setBusy(false);
    }
  }

  if (isRealMode) {
    return (
      <section className="mx-auto max-w-2xl space-y-6">
        <WalletHeader />

        <div className="rounded-2xl border border-emerald-800 bg-[#0a1510] p-6 text-center space-y-3 shadow-lg">
          <p className="text-xs uppercase tracking-wider text-[#6b8c7a] font-semibold">
            {t.wallet.realBalanceHeading}
          </p>

          {token ? (
            <>
              <p className="break-words text-3xl sm:text-4xl font-bold tabular-nums text-[#7afaa1] font-display">
                {formatMxc(realBalance)}
              </p>
              <div className="flex justify-center">
                <span className="font-mono text-xs tabular-nums text-[#7afaa1] bg-emerald-950/80 border border-emerald-800/60 px-3 py-1 rounded-full shadow-sm">
                  ≈ {mxcCentsToXno(realBalance)}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-[#abbeb3] max-w-md mx-auto leading-relaxed">
                {t.wallet.realBalanceNote}
              </p>
              <div className="flex justify-center pt-1">
                <Link
                  href="/history?view=ledger"
                  className="focus-ring inline-flex min-h-10 items-center justify-center rounded-lg border border-emerald-800/80 bg-emerald-950/50 px-4 text-xs font-semibold text-[#7afaa1] hover:bg-emerald-900/40 transition-colors"
                >
                  {t.wallet.viewFullLedger}
                </Link>
              </div>
            </>
          ) : (
            <div className="pt-2">
              <Link
                href="/login?next=/wallet"
                className="focus-ring inline-flex min-h-11 items-center justify-center rounded-lg bg-emerald-600 px-5 text-sm font-semibold text-black hover:bg-emerald-500 transition-colors"
              >
                {t.wallet.signInWallet}
              </Link>
            </div>
          )}
        </div>

        {token && <NanoCashier key={token + network} token={token} />}

        {token && (
          <details className="rounded-xl border border-emerald-950 bg-[#07100c] p-4 text-center text-sm text-[#abbeb3]">
            <summary className="cursor-pointer font-semibold text-[#7afaa1] hover:text-white transition-colors">
              {t.wallet.demoSectionSummary}
            </summary>
            <div className="mt-3.5 space-y-3 max-w-md mx-auto">
              <p>
                {t.wallet.demoSectionBalance}{' '}
                <strong className="tabular-nums text-white font-mono text-base">{formatMxc(demoBalance)}</strong>
              </p>
              <div className="flex justify-center">
                <span className="font-mono text-xs tabular-nums text-[#abbeb3] bg-emerald-950/40 border border-emerald-900/50 px-2.5 py-0.5 rounded">
                  ≈ {mxcCentsToXno(demoBalance)}
                </span>
              </div>
              <div className="flex flex-wrap justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setMode(mode === 'REAL' ? 'DEMO' : 'REAL')}
                  className="focus-ring min-h-10 rounded-lg border border-emerald-700 bg-emerald-950/60 px-4 text-xs font-semibold text-[#7afaa1] hover:bg-emerald-900/60 transition-colors"
                >
                  {mode === 'REAL' ? t.wallet.switchToDemo : t.wallet.switchToReal}
                </button>
                <button
                  type="button"
                  onClick={refill}
                  disabled={busy}
                  className="focus-ring min-h-10 rounded-lg border border-emerald-800 bg-black/60 px-4 text-xs font-semibold text-neutral-300 hover:text-white transition-colors disabled:opacity-50"
                >
                  {busy ? t.wallet.refilling : t.wallet.refillDemo}
                </button>
              </div>
              {notice && <p role="status" className="text-xs text-[#7afaa1]">{notice}</p>}
            </div>
          </details>
        )}

        <p className="text-xs text-center text-[#6b8c7a]">
          {mode === 'REAL' ? t.wallet.modeStatusReal : t.wallet.modeStatusDemo}
        </p>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-2xl space-y-6">
      <WalletHeader />

      <div className="rounded-2xl border border-emerald-800 bg-[#0a1510] p-6 text-center space-y-3 shadow-lg">
        <p className="text-xs uppercase tracking-wider text-[#6b8c7a] font-semibold">
          {t.wallet.demoBalanceHeading}
        </p>

        {token ? (
          <>
            <p className="break-words text-3xl sm:text-4xl font-bold tabular-nums text-[#7afaa1] font-display">
              {formatMxc(demoBalance)}
            </p>
            <div className="flex justify-center">
              <span className="font-mono text-xs tabular-nums text-[#7afaa1] bg-emerald-950/80 border border-emerald-800/60 px-3 py-1 rounded-full shadow-sm">
                ≈ {mxcCentsToXno(demoBalance)}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[#abbeb3] max-w-md mx-auto leading-relaxed">
              {t.wallet.demoBalanceNote}
            </p>
            <div className="flex flex-wrap justify-center gap-3 pt-1">
              <button
                onClick={refill}
                type="button"
                disabled={busy}
                className="focus-ring min-h-10 rounded-lg bg-[#00ff41] px-5 text-sm font-bold text-[#04120a] hover:bg-emerald-400 disabled:opacity-50 transition-colors"
              >
                {busy ? t.wallet.refilling : t.wallet.refillDemoBtn}
              </button>
              <Link
                href="/history?view=ledger"
                className="focus-ring inline-flex min-h-10 items-center px-4 rounded-lg border border-emerald-800/80 bg-emerald-950/50 text-xs font-semibold text-[#7afaa1] hover:bg-emerald-900/40 transition-colors"
              >
                {t.wallet.viewLedgerShort}
              </Link>
            </div>
            {notice && <p role="status" className="text-xs text-[#7afaa1]">{notice}</p>}
          </>
        ) : (
          <div className="pt-2">
            <Link
              href="/login?next=/wallet"
              className="focus-ring inline-flex min-h-11 items-center justify-center rounded-lg bg-emerald-600 px-5 text-sm font-semibold text-black hover:bg-emerald-500 transition-colors"
            >
              {t.wallet.signInToViewBalance}
            </Link>
          </div>
        )}
      </div>

      {token && <NanoCashier key={token + network} token={token} />}

      {token && network !== 'dev' && realBalance !== 0 && (
        <div className="rounded-xl border border-emerald-900 bg-[#0a1510] p-5 text-center space-y-2.5">
          <p className="text-xs uppercase tracking-wider text-[#6b8c7a] font-semibold">
            {t.wallet.recordedRealHeading}
          </p>
          <p className="break-words text-2xl font-bold tabular-nums text-[#7afaa1]">
            {formatMxc(realBalance)}
          </p>
          <div className="flex justify-center">
            <span className="font-mono text-xs tabular-nums text-[#7afaa1] bg-emerald-950/80 border border-emerald-800/60 px-3 py-0.5 rounded-full">
              ≈ {mxcCentsToXno(realBalance)}
            </span>
          </div>
          <div className="flex justify-center pt-2">
            <button
              type="button"
              onClick={() => setMode('REAL')}
              className="focus-ring min-h-10 rounded-lg border border-emerald-700 bg-emerald-950/70 px-4 text-xs font-semibold text-[#7afaa1] hover:bg-emerald-900/60 transition-colors"
            >
              {t.wallet.playRealBtn}
            </button>
          </div>
        </div>
      )}

      <p className="text-xs text-center text-[#6b8c7a]">
        {t.wallet.homologationNote}
      </p>
    </section>
  );
}
