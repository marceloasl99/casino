'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import apiRequest, { ApiError } from '../../lib/api';
import { useCasinoStore } from '../../lib/store';
import { useCountdown } from '../../lib/useCountdown';
import { useI18n } from '../../lib/i18n/I18nProvider';
import CodeInput from './CodeInput';

type Order = {
  requestId: string;
  amount: string;
  destination: string;
  status: string;
  block?: string;
  payoutMode?: string;
  rejectedReason?: string | null;
  createdAt?: string;
  auditedAt?: string | null;
};

type Issued = { sentTo: string; expiresInSeconds: number; resendInSeconds: number; delivery: 'email' | 'outbox' };

type Account = {
  network: string;
  payoutMode?: 'COLD_WALLET' | 'HOT_WALLET';
  processingWindowHours?: number;
  address: string;
  balance: string;
  receivable: string;
  demoBalanceFormatted: string;
  realBalanceFormatted: string;
  mxcPerXno: string | null;
  withdrawals: Order[];
};

const actionClass =
  'focus-ring min-h-10 rounded-lg border border-emerald-700 bg-emerald-950/60 px-4 text-xs sm:text-sm font-semibold text-[#7afaa1] hover:bg-emerald-900/60 transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-1.5';
const fieldClass =
  'focus-ring mt-1 min-h-11 w-full rounded-lg border border-emerald-800 bg-black/80 px-3.5 text-center font-mono text-sm text-white placeholder:text-neutral-600';

const MXC_PER_XNO = 1000;

function xnoToCents(xnoStr: string): number | null {
  const v = parseFloat(xnoStr.replace(',', '.'));
  if (isNaN(v) || v <= 0) return null;
  return Math.floor(v * MXC_PER_XNO * 100);
}

export default function NanoCashier({ token }: { token: string }) {
  const fetchWallet = useCasinoStore((s) => s.fetchWallet);
  const realBalance = useCasinoStore((s) => s.realBalance);
  const demoBalance = useCasinoStore((s) => s.demoBalance);
  const { t, formatNumber } = useI18n();
  const [network, setNetwork] = useState('');
  const [simulator, setSimulator] = useState(false);
  const [account, setAccount] = useState<Account>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [amount, setAmount] = useState('');
  const [destination, setDestination] = useState('');
  const [review, setReview] = useState<Order>();
  const [copied, setCopied] = useState(false);
  const [emailVerified, setEmailVerified] = useState(true);
  const [codeStep, setCodeStep] = useState<Issued | null>(null);
  const [code, setCode] = useState('');
  const resend = useCountdown();
  const fetchErrorRef = useRef(t.wallet.fetchError);
  fetchErrorRef.current = t.wallet.fetchError;

  const mxcCentsToXno = (cents: number): string => {
    if (!cents || cents <= 0) return '0 XNO';
    const xno = cents / (MXC_PER_XNO * 100);
    return `${formatNumber(xno, { minimumFractionDigits: 3, maximumFractionDigits: 6 })} XNO`;
  };

  const post = (path: string, data = {}) =>
    apiRequest('/wallet/nano/' + path, { method: 'POST', body: JSON.stringify({ ...data, network }) }, token);

  useEffect(() => {
    let current = true;
    apiRequest('/wallet/nano/status', {}, token)
      .then(async (data) => {
        if (!current) return;
        const net = data.network || '';
        setNetwork(net);
        setSimulator(Boolean(data.simulator));
        const verified = data.emailVerified !== false;
        setEmailVerified(verified);
        if (net && verified) {
          setBusy(true);
          try {
            const acc = await apiRequest(
              '/wallet/nano/account',
              { method: 'POST', body: JSON.stringify({ network: net }) },
              token
            );
            if (current) {
              setAccount(acc);
              await fetchWallet();
            }
          } catch (e) {
            if (current) setError(e instanceof Error ? e.message : fetchErrorRef.current);
          } finally {
            if (current) setBusy(false);
          }
        }
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [token, fetchWallet]);

  async function refresh(receive = false) {
    setBusy(true);
    setError('');
    try {
      setAccount(await post(receive ? 'receive' : 'account'));
      await fetchWallet();
    } catch (e) {
      setError(e instanceof Error ? e.message : t.wallet.fetchError);
    } finally {
      setBusy(false);
    }
  }

  async function simulate() {
    setBusy(true);
    setError('');
    try {
      setAccount(await post('simulate-deposit', { amount: '10' }));
      await fetchWallet();
    } catch (e) {
      setError(e instanceof Error ? e.message : t.wallet.simulateError);
    } finally {
      setBusy(false);
    }
  }

  async function requestCode(order: Order) {
    setBusy(true);
    setError('');
    try {
      const issued: Issued = await post('withdraw/code', order);
      setCodeStep(issued);
      setCode('');
      resend.start(issued.resendInSeconds);
    } catch (e) {
      setError(e instanceof Error ? e.message : t.wallet.codeError);
      if (e instanceof ApiError && typeof e.data.retryInSeconds === 'number') resend.start(e.data.retryInSeconds);
    } finally {
      setBusy(false);
    }
  }

  async function send(order: Order, emailCode?: string) {
    setBusy(true);
    setError('');
    try {
      await post('withdraw', emailCode ? { ...order, code: emailCode } : order);
      setAccount(await post('account'));
      await fetchWallet();
      setReview(undefined);
      setCodeStep(null);
      setCode('');
      setAmount('');
      setDestination('');
    } catch (e) {
      setError(e instanceof Error ? e.message : t.wallet.withdrawUpdateError);
      setCode('');
      const typo = e instanceof ApiError && (e.data.code === 'CODE_WRONG' || e.data.code === 'CODE_FORMAT');
      if (!typo) setCodeStep(null);
      try {
        setAccount(await post('account'));
        await fetchWallet();
      } catch {
        /* Keep original order for retry. */
      }
    } finally {
      setBusy(false);
    }
  }

  if (!network) return null;
  if (!emailVerified) {
    return (
      <section className="space-y-3 rounded-2xl border border-emerald-800 bg-[#0a1510] p-5 text-center">
        <h2 className="text-lg font-bold text-white">{t.wallet.emailLockedTitle}</h2>
        <p className="mx-auto max-w-md text-sm text-[#c5d3ca]">
          {t.wallet.emailLockedDesc}
        </p>
        <div className="flex justify-center pt-1">
          <Link href="/conta" className={actionClass}>{t.wallet.confirmEmailCta}</Link>
        </div>
      </section>
    );
  }

  const pendingHot = account?.withdrawals.find((item) => item.status === 'PENDING' || item.status === 'BROADCAST');
  const pendingAudit = account?.withdrawals.find((item) => item.status === 'PENDING_AUDIT');
  const isLive = network !== 'dev';
  const mxcBalance = isLive ? realBalance : demoBalance;
  const withdrawMxcCost = xnoToCents(amount);

  const statusLabels: Record<string, string> = {
    CONFIRMED: t.wallet.statusConfirmed,
    PENDING_AUDIT: t.wallet.statusPendingAudit,
    BROADCAST: t.wallet.statusBroadcast,
    PENDING: t.wallet.statusPending,
    REJECTED: t.wallet.statusRejected,
  };

  return (
    <section className="space-y-4 rounded-2xl border border-emerald-800 bg-[#0a1510] p-5">
      <div className="text-center space-y-1">
        <h2 className="text-lg font-bold text-white">
          {t.wallet.nanoTitle} · <span className="text-[#7afaa1]">{isLive ? t.wallet.mainnet : t.wallet.testnet}</span>
        </h2>
        <p className="text-xs text-[#abbeb3]">{t.wallet.zeroFeeBadge}</p>
      </div>

      {!account ? (
        <div className="flex justify-center pt-2">
          <button className={actionClass} disabled={busy} onClick={() => refresh()}>
            {busy ? t.common.loading : t.wallet.openNanoBtn}
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl border border-emerald-900/80 bg-[#071009] p-4 text-center space-y-1.5">
              <p className="text-xs uppercase tracking-wider text-[#6b8c7a] font-semibold">
                {t.wallet.chainBalanceLabel}
              </p>
              <p className="break-all text-2xl sm:text-3xl font-bold tabular-nums text-[#7afaa1]">
                {account.balance} <span className="text-sm font-sans font-medium text-emerald-400">XNO</span>
              </p>
              <p className="text-xs text-[#abbeb3] tabular-nums font-mono">
                ≈ {formatNumber(Number(account.balance || '0') * MXC_PER_XNO, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MXC
              </p>
            </div>

            <div className="rounded-xl border border-emerald-900/80 bg-[#071009] p-4 text-center space-y-1.5">
              <p className="text-xs uppercase tracking-wider text-[#6b8c7a] font-semibold">
                {isLive ? t.wallet.mxcBalanceLabelReal : t.wallet.mxcBalanceLabelDemo}
              </p>
              <p className="break-all text-2xl sm:text-3xl font-bold tabular-nums text-white">
                {isLive ? account.realBalanceFormatted : account.demoBalanceFormatted}{' '}
                <span className="text-sm font-sans font-medium text-[#7afaa1]">MXC</span>
              </p>
              <div className="flex justify-center">
                <span className="font-mono text-xs tabular-nums text-[#7afaa1] bg-emerald-950/80 border border-emerald-800/60 px-3 py-0.5 rounded-full">
                  ≈ {mxcCentsToXno(mxcBalance)}
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-emerald-800/80 bg-[#071009] p-4 text-center space-y-3">
            <p className="text-xs uppercase tracking-wider text-[#6b8c7a] font-semibold">
              {isLive ? t.wallet.depositAddressLabelLive : t.wallet.depositAddressLabelDev}
            </p>
            <div className="rounded-lg border border-emerald-900/80 bg-black/60 p-3.5">
              <p className="font-mono text-xs sm:text-sm text-[#7afaa1] break-all select-all text-center leading-relaxed">
                {account.address}
              </p>
            </div>
            <div className="flex justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(account.address);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                className="focus-ring inline-flex items-center gap-1.5 rounded-lg border border-emerald-700 bg-emerald-950/80 px-4 py-2 text-xs font-semibold text-[#7afaa1] hover:bg-emerald-900/60 transition-colors"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
                  <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
                </svg>
                {copied ? t.wallet.addressCopied : t.wallet.copyAddress}
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-emerald-950 bg-[#071009] p-3.5 text-center space-y-2">
            <p className="text-xs uppercase tracking-wider text-[#6b8c7a] font-semibold">
              {t.wallet.pendingBlocksLabel}
            </p>
            <p className="text-sm text-white">
              {t.wallet.receivableLabel} <strong className="text-[#7afaa1] font-mono">{account.receivable} XNO</strong>
              {Number(account.receivable || '0') > 0 && (
                <span className="ml-1.5 text-xs text-[#abbeb3] font-mono">
                  (≈ {formatNumber(Number(account.receivable) * MXC_PER_XNO, { minimumFractionDigits: 2 })} MXC)
                </span>
              )}
            </p>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <button disabled={busy} className={actionClass} onClick={() => refresh(true)}>
                {busy ? t.wallet.processing : t.wallet.receiveAndRefresh}
              </button>
              {simulator && (
                <button
                  disabled={busy}
                  type="button"
                  className={`${actionClass} border-amber-600/70 text-amber-300 hover:bg-amber-950/40`}
                  onClick={simulate}
                >
                  {t.wallet.simulateDeposit}
                </button>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-amber-500/45 bg-amber-950/20 p-3.5 text-left space-y-1">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-300 uppercase tracking-wider">
              <ShieldCheck size={15} aria-hidden="true" />
              <span>{t.wallet.coldBannerTitle}</span>
            </div>
            <p className="text-xs text-[#d6e2da] leading-relaxed">{t.wallet.coldBannerBody}</p>
          </div>

          {pendingAudit && (
            <div className="rounded-lg border border-cyan-700/60 bg-cyan-950/25 p-3 text-center text-xs text-cyan-200">
              {t.wallet.pendingAuditNotice}
            </div>
          )}

          <form
            className="rounded-xl border border-emerald-900 bg-[#071009] p-4 text-center space-y-3.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!/^\d{1,9}([.,]\d{1,30})?$/.test(amount) || Number(amount.split(/[.,]/)[0]) < 10) {
                setError(t.wallet.minAmountErr);
                return;
              }
              setError('');
              const requestId = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
                byte.toString(16).padStart(2, '0')
              ).join('');
              setReview({ requestId, amount, destination: destination.trim(), status: 'PENDING' });
            }}
          >
            <div className="space-y-0.5">
              <h3 className="font-bold text-white text-base">{t.wallet.withdrawHeading}</h3>
              <p className="text-xs text-[#abbeb3]">{t.wallet.withdrawSub}</p>
            </div>

            <div className="max-w-md mx-auto space-y-3 text-left">
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#6b8c7a]">
                {t.wallet.destLabel}
                <input
                  className={fieldClass}
                  value={destination}
                  placeholder={t.wallet.destPlaceholder}
                  required
                  pattern="nano_[13][13456789abcdefghijkmnopqrstuwxyz]{59}"
                  disabled={busy || !!review || !!pendingHot}
                  onChange={(e) => setDestination(e.target.value)}
                />
              </label>

              <label className="block text-xs font-semibold uppercase tracking-wider text-[#6b8c7a]">
                {t.wallet.amountLabel}
                <input
                  className={fieldClass}
                  inputMode="decimal"
                  placeholder="10.0"
                  required
                  disabled={busy || !!review || !!pendingHot}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
                {withdrawMxcCost !== null && withdrawMxcCost > 0 && (
                  <span className="mt-1.5 block text-center text-xs font-mono text-[#abbeb3]">
                    ≈ {formatNumber(withdrawMxcCost / 100, { minimumFractionDigits: 2 })} {t.wallet.willDebitSuffix}
                    {mxcBalance > 0 && withdrawMxcCost > mxcBalance && (
                      <span className="ml-1 text-rose-400 font-semibold">{t.wallet.insufficientBalance}</span>
                    )}
                  </span>
                )}
              </label>
            </div>

            {!review && !pendingHot && (
              <div className="pt-1">
                <button disabled={busy} className={actionClass}>
                  {t.wallet.reviewWithdrawBtn}
                </button>
              </div>
            )}
          </form>

          {review && !pendingHot && !codeStep && (
            <div className="rounded-xl border border-emerald-700 bg-emerald-950/40 p-4 text-center space-y-2.5">
              <p className="text-sm text-white">
                {t.wallet.confirmSendTitle} <strong className="text-[#7afaa1] font-mono text-base">{review.amount} XNO</strong>
              </p>
              <p className="text-xs font-mono text-[#abbeb3] break-all max-w-md mx-auto">
                {t.wallet.destPrefix} {review.destination}
              </p>
              <p className="text-xs text-[#abbeb3]">
                {t.wallet.equalsPrefix} {formatNumber((parseFloat(review.amount.replace(',', '.')) || 0) * MXC_PER_XNO, { minimumFractionDigits: 2 })} MXC
              </p>
              <p className="text-xs text-[#abbeb3]">{t.wallet.authCodeHint}</p>
              <div className="flex flex-wrap justify-center gap-2.5 pt-1">
                <button disabled={busy || resend.left > 0} className={actionClass} onClick={() => requestCode(review)}>
                  {busy ? t.wallet.sending : resend.left > 0 ? `${t.wallet.resendInPrefix} ${resend.left} s` : t.wallet.sendCodeBtn}
                </button>
                <button
                  disabled={busy}
                  className={`${actionClass} border-neutral-700 text-neutral-300 hover:bg-neutral-800/60`}
                  onClick={() => setReview(undefined)}
                >
                  {t.common.back}
                </button>
              </div>
            </div>
          )}

          {review && !pendingHot && codeStep && (
            <form
              className="rounded-xl border border-emerald-700 bg-emerald-950/40 p-4 text-center space-y-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                void send(review, code);
              }}
            >
              <p className="text-sm text-white">
                {t.wallet.codeSentTo} <strong className="text-[#7afaa1]">{codeStep.sentTo}</strong>
              </p>
              <p className="mx-auto max-w-md text-xs text-[#abbeb3]">
                {t.wallet.codeValidInfo1} <strong className="font-mono text-white">{review.amount} XNO</strong> {t.wallet.codeValidInfo2}{' '}
                {Math.round(codeStep.expiresInSeconds / 60)} {t.wallet.minutesUnit}.
              </p>
              <p className="text-xs font-mono text-[#abbeb3] break-all max-w-md mx-auto">{t.wallet.destPrefix} {review.destination}</p>
              {codeStep.delivery === 'outbox' && (
                <p className="text-xs text-amber-200">{t.wallet.outboxNotice}</p>
              )}
              <div className="flex flex-col items-center gap-1.5 pt-1">
                <label htmlFor="withdraw-code" className="text-xs font-semibold uppercase tracking-wider text-[#6b8c7a]">
                  {t.wallet.codeReceivedLabel}
                </label>
                <CodeInput id="withdraw-code" value={code} onChange={setCode} disabled={busy} autoFocus />
              </div>
              <div className="flex flex-wrap justify-center gap-2.5 pt-1">
                <button type="submit" disabled={busy || code.length !== 6} className={actionClass}>
                  {busy ? t.wallet.sending : t.wallet.confirmWithdrawBtn}
                </button>
                <button type="button" disabled={busy || resend.left > 0} className={actionClass} onClick={() => requestCode(review)}>
                  {resend.left > 0 ? `${t.wallet.resendWaitPrefix} ${resend.left} s` : t.wallet.resendCodeBtn}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className={`${actionClass} border-neutral-700 text-neutral-300 hover:bg-neutral-800/60`}
                  onClick={() => {
                    setCodeStep(null);
                    setCode('');
                  }}
                >
                  {t.common.back}
                </button>
              </div>
            </form>
          )}

          {pendingHot?.status === 'PENDING' && (
            <div className="text-center pt-1">
              <button disabled={busy} className={actionClass} onClick={() => send(pendingHot)}>
                {t.wallet.resumePendingBtn}
              </button>
            </div>
          )}

          {account.withdrawals.length > 0 && (
            <div className="rounded-xl border border-emerald-950 bg-[#071009] p-4 space-y-2.5">
              <p className="text-xs uppercase tracking-wider text-[#6b8c7a] font-semibold text-center">
                {t.wallet.recentWithdrawalsTitle}
              </p>
              <ul aria-label={t.wallet.recentWithdrawalsTitle} className="space-y-2.5 text-xs divide-y divide-emerald-950/60">
                {account.withdrawals.map((item) => (
                  <li key={item.requestId} className="pt-2.5 first:pt-0 space-y-1">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                      <span className="font-mono text-[#7afaa1] font-semibold">
                        {item.amount} XNO
                        <span className="ml-1 text-[#abbeb3] font-normal">
                          (≈ {formatNumber((parseFloat(item.amount) || 0) * MXC_PER_XNO, { minimumFractionDigits: 2 })} MXC)
                        </span>
                      </span>
                      <span className={
                        item.status === 'CONFIRMED' ? 'text-[#7afaa1]'
                          : item.status === 'REJECTED' ? 'text-rose-300'
                          : item.status === 'PENDING_AUDIT' ? 'text-cyan-300'
                          : 'text-neutral-300'
                      }>
                        {statusLabels[item.status] || item.status}
                      </span>
                    </div>
                    {item.rejectedReason && (
                      <p className="text-[11px] text-rose-300/90">
                        {t.wallet.reasonPrefix} {item.rejectedReason}
                      </p>
                    )}
                    {item.block && (
                      <p className="text-[11px] font-mono text-[#8ea69a] break-all">
                        {t.wallet.txPrefix} {item.block}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {error && (
        <div className="rounded-lg border border-rose-900/60 bg-rose-950/30 p-3 text-center">
          <p role="alert" className="text-xs text-rose-300">
            {error}
          </p>
        </div>
      )}
    </section>
  );
}
