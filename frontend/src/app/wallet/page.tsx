'use client';

import { useState } from 'react';
import Link from 'next/link';
import ExchangeRate from '../../components/ui/ExchangeRate';
import NanoCashier from '../../components/ui/NanoCashier';
import { useCasinoStore } from '../../lib/store';
import apiRequest from '../../lib/api';
import { formatMxc } from '../../lib/format';

/** Taxa fixa: 1 XNO = 1000 MXC = 100000 centavos */
const MXC_PER_XNO = 1000;

function mxcCentsToXno(cents: number): string {
  if (!cents || cents <= 0) return '0 XNO';
  const xno = cents / (MXC_PER_XNO * 100);
  return xno.toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 6 }) + ' XNO';
}

function WalletHeader() {
  return <header className="wallet-mast">
    <h1 className="font-display text-3xl font-bold text-white">Carteira</h1>
    <p className="mt-5 text-sm text-[#edcf85]">MatriX Coin</p>
    <p className="text-xl font-bold text-white"><ExchangeRate /></p>
  </header>;
}

export default function WalletPage() {
  const { token, demoBalance, realBalance, mode, setMode, realBettingEnabled, fetchWallet } = useCasinoStore();
  const network = useCasinoStore((s) => s.cryptoNetwork);
  const isRealMode = realBettingEnabled || mode === 'REAL';
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  async function refill() {
    if (busy) return;
    setBusy(true);
    try {
      await apiRequest('/wallet/refill-demo', { method: 'POST' });
      await fetchWallet();
      setNotice('Saldo de treino recarregado.');
    } catch {
      setNotice('Não foi possível recarregar agora. Confira o saldo e tente novamente em instantes.');
    } finally {
      setBusy(false);
    }
  }

  if (isRealMode) {
    return (
      <section className="mx-auto max-w-2xl space-y-5">
        <WalletHeader />
        <div className="space-y-3 rounded-2xl border border-emerald-800 bg-[#0a1510] p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-bold">Saldo real disponível</h2>
            {token && (
              <span className="font-mono text-xs tabular-nums text-[#7afaa1] bg-emerald-950/70 border border-emerald-800/60 px-2.5 py-0.5 rounded">
                ≈ {mxcCentsToXno(realBalance)}
              </span>
            )}
          </div>
          {token ? (
            <>
              <p className="break-words text-2xl font-bold tabular-nums text-[#7afaa1]">{formatMxc(realBalance)}</p>
              <p className="text-sm text-[#abbeb3]">Saldo em MXC para apostas em modo real, convertido automaticamente dos seus depósitos em Nano (XNO).</p>
              <div className="flex flex-wrap items-center gap-3">
                <Link href="/history?view=ledger" className="focus-ring inline-flex min-h-11 items-center px-2 text-sm font-semibold text-[#7afaa1]">Ver extrato</Link>
              </div>
            </>
          ) : <Link href="/login?next=/wallet" className="focus-ring inline-flex min-h-11 items-center text-sm font-semibold text-[#7afaa1]">Entre para acessar sua carteira</Link>}
        </div>
        {token && <NanoCashier key={token + network} token={token} />}
        {token && (
          <details className="rounded-xl border border-emerald-950 bg-[#07100c] p-4 text-sm text-[#abbeb3]">
            <summary className="cursor-pointer font-semibold text-[#7afaa1]">Modo de treino gratuito (créditos virtuais)</summary>
            <div className="mt-3 space-y-3">
              <p>Saldo virtual de treino: <strong className="tabular-nums text-white">{formatMxc(demoBalance)}</strong></p>
              <p className="text-sm text-[#abbeb3] tabular-nums">≈ {mxcCentsToXno(demoBalance)}</p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => setMode(mode === 'REAL' ? 'DEMO' : 'REAL')}
                  className="focus-ring min-h-11 rounded-lg border border-emerald-700 px-4 font-semibold text-[#7afaa1]"
                >
                  {mode === 'REAL' ? 'Alternar para treino virtual' : 'Voltar para saldo real'}
                </button>
                <button
                  type="button"
                  onClick={refill}
                  disabled={busy}
                  className="focus-ring min-h-11 rounded-lg border border-emerald-800 px-4 font-semibold disabled:opacity-50"
                >
                  {busy ? 'Recarregando…' : 'Recarregar créditos de treino'}
                </button>
              </div>
              {notice && <p role="status" className="text-sm text-[#abbeb3]">{notice}</p>}
            </div>
          </details>
        )}
        <p className="text-sm text-[#abbeb3]">
          {mode === 'REAL'
            ? 'Modo real ativo: suas apostas nos jogos utilizam o saldo real em MXC.'
            : 'Modo de treino ativo: suas apostas atuais utilizam créditos virtuais.'}
        </p>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-2xl space-y-5">
      <WalletHeader />
      <div className="space-y-3 rounded-2xl border border-emerald-800 bg-[#0a1510] p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-bold">Saldo de demonstração</h2>
          {token && (
            <span className="font-mono text-xs tabular-nums text-[#7afaa1] bg-emerald-950/70 border border-emerald-800/60 px-2.5 py-0.5 rounded">
              ≈ {mxcCentsToXno(demoBalance)}
            </span>
          )}
        </div>
        {token ? (
          <>
            <p className="break-words text-2xl font-bold tabular-nums text-[#7afaa1]">{formatMxc(demoBalance)}</p>
            <p className="text-sm text-[#abbeb3]">Créditos virtuais para jogar em demonstração.</p>
            <div className="flex flex-wrap gap-3">
              <button onClick={refill} type="button" disabled={busy}
                className="focus-ring min-h-11 rounded-lg bg-[#00ff41] px-4 font-bold text-[#04120a] disabled:opacity-50">
                {busy ? 'Recarregando…' : 'Recarregar saldo demo'}
              </button>
              <Link href="/history?view=ledger" className="focus-ring inline-flex min-h-11 items-center px-2 text-sm font-semibold text-[#7afaa1]">Ver extrato</Link>
            </div>
            {notice && <p role="status" className="text-sm text-[#abbeb3]">{notice}</p>}
          </>
        ) : <Link href="/login?next=/wallet" className="focus-ring inline-flex min-h-11 items-center text-sm font-semibold text-[#7afaa1]">Entre para consultar o saldo</Link>}
      </div>
      {token && <NanoCashier key={token + network} token={token} />}
      {token && network !== 'dev' && realBalance !== 0 && (
        <div className="space-y-3 rounded-xl border border-emerald-900 bg-[#0a1510] p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-bold">Saldo real registrado</h2>
            <span className="font-mono text-xs tabular-nums text-[#7afaa1] bg-emerald-950/70 border border-emerald-800/60 px-2.5 py-0.5 rounded">
              ≈ {mxcCentsToXno(realBalance)}
            </span>
          </div>
          <p className="mt-2 break-words text-xl font-bold tabular-nums text-[#7afaa1]">{formatMxc(realBalance)}</p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setMode('REAL')}
              className="focus-ring min-h-11 rounded-lg border border-emerald-700 px-4 font-semibold text-[#7afaa1]"
            >
              Jogar com saldo real
            </button>
          </div>
        </div>
      )}
      <p className="text-sm text-[#abbeb3]">As apostas usam créditos de demonstração durante a homologação.</p>
    </section>
  );
}
