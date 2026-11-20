'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import apiRequest, { ApiError } from '../../lib/api';
import { useCasinoStore } from '../../lib/store';
import { useCountdown } from '../../lib/useCountdown';
import CodeInput from './CodeInput';

type Order = { requestId: string; amount: string; destination: string; status: string; block?: string };
/** Resposta do servidor ao enviar o código de saque para o e-mail da conta. */
type Issued = { sentTo: string; expiresInSeconds: number; resendInSeconds: number; delivery: 'email' | 'outbox' };
type Account = {
  network: string;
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

/** Taxa fixa: 1 XNO = 1000 MXC = 100000 centavos */
const MXC_PER_XNO = 1000;

/** Converte centavos MXC → XNO (string formatada, ex: "1.235,500 XNO") */
function mxcCentsToXno(cents: number): string {
  if (!cents || cents <= 0) return '0 XNO';
  const xno = cents / (MXC_PER_XNO * 100);
  return xno.toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 6 }) + ' XNO';
}

/** Converte string XNO → centavos MXC */
function xnoToCents(xnoStr: string): number | null {
  const v = parseFloat(xnoStr.replace(',', '.'));
  if (isNaN(v) || v <= 0) return null;
  return Math.floor(v * MXC_PER_XNO * 100);
}

export default function NanoCashier({ token }: { token: string }) {
  const fetchWallet = useCasinoStore((s) => s.fetchWallet);
  const realBalance = useCasinoStore((s) => s.realBalance);
  const demoBalance = useCasinoStore((s) => s.demoBalance);
  const [network, setNetwork] = useState('');
  const [simulator, setSimulator] = useState(false);
  const [account, setAccount] = useState<Account>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [amount, setAmount] = useState('');
  const [destination, setDestination] = useState('');
  const [review, setReview] = useState<Order>();
  const [copied, setCopied] = useState(false);
  // O caixa só abre com o e-mail confirmado, e cada saque novo pede um código enviado para ele.
  const [emailVerified, setEmailVerified] = useState(true);
  const [codeStep, setCodeStep] = useState<Issued | null>(null);
  const [code, setCode] = useState('');
  const resend = useCountdown();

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
            if (current) setError(e instanceof Error ? e.message : 'Falha ao consultar a carteira.');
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
      setError(e instanceof Error ? e.message : 'Falha ao consultar a carteira.');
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
      setError(e instanceof Error ? e.message : 'Falha ao simular depósito.');
    } finally {
      setBusy(false);
    }
  }

  /** Pede ao servidor o código de autorização deste saque, enviado ao e-mail da conta. */
  async function requestCode(order: Order) {
    setBusy(true);
    setError('');
    try {
      const issued: Issued = await post('withdraw/code', order);
      setCodeStep(issued);
      setCode('');
      resend.start(issued.resendInSeconds);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível enviar o código.');
      if (e instanceof ApiError && typeof e.data.retryInSeconds === 'number') resend.start(e.data.retryInSeconds);
    } finally {
      setBusy(false);
    }
  }

  /** Cria o saque com o código do e-mail. Sem código, só retoma um saque que já existe no servidor. */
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
      setError(e instanceof Error ? e.message : 'Atualize a situação do saque.');
      setCode('');
      // Um erro de digitação mantém o código valendo; qualquer outra falha pede um código novo.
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
        <h2 className="text-lg font-bold text-white">Caixa fechado até a confirmação do e-mail</h2>
        <p className="mx-auto max-w-md text-sm text-[#c5d3ca]">
          Depósitos e saques em XNO abrem assim que o e-mail da conta for confirmado. É por ele que chegam os códigos que autorizam cada saque.
        </p>
        <div className="flex justify-center pt-1">
          <Link href="/conta" className={actionClass}>Confirmar e-mail em Minha conta</Link>
        </div>
      </section>
    );
  }
  const pending = account?.withdrawals.find((item) => item.status !== 'CONFIRMED');
  const isLive = network !== 'dev';
  const mxcBalance = isLive ? realBalance : demoBalance;
  const withdrawMxcCost = xnoToCents(amount);

  return (
    <section className="space-y-4 rounded-2xl border border-emerald-800 bg-[#0a1510] p-5">
      <div className="text-center space-y-1">
        <h2 className="text-lg font-bold text-white">
          Carteira Nano · <span className="text-[#7afaa1]">{isLive ? 'Rede Mainnet (XNO)' : 'Rede de Testes'}</span>
        </h2>
        <p className="text-xs text-[#abbeb3]">Taxa de rede zero (0 XNO) · Transações quase instantâneas</p>
      </div>

      {!account ? (
        <div className="flex justify-center pt-2">
          <button className={actionClass} disabled={busy} onClick={() => refresh()}>
            {busy ? 'Carregando…' : 'Abrir carteira Nano'}
          </button>
        </div>
      ) : (
        <>
          {/* Grid de Saldos Centralizados */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Saldo na blockchain */}
            <div className="rounded-xl border border-emerald-900/80 bg-[#071009] p-4 text-center space-y-1.5">
              <p className="text-xs uppercase tracking-wider text-[#6b8c7a] font-semibold">
                Saldo Nano confirmado (blockchain)
              </p>
              <p className="break-all text-2xl sm:text-3xl font-bold tabular-nums text-[#7afaa1]">
                {account.balance} <span className="text-sm font-sans font-medium text-emerald-400">XNO</span>
              </p>
              <p className="text-xs text-[#abbeb3] tabular-nums font-mono">
                ≈ {(Number(account.balance || '0') * MXC_PER_XNO).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MXC
              </p>
            </div>

            {/* Saldo em MXC */}
            <div className="rounded-xl border border-emerald-900/80 bg-[#071009] p-4 text-center space-y-1.5">
              <p className="text-xs uppercase tracking-wider text-[#6b8c7a] font-semibold">
                Saldo {isLive ? 'real' : 'de teste'} em MXC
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

          {/* Endereço para Depósito Centralizado */}
          <div className="rounded-xl border border-emerald-800/80 bg-[#071009] p-4 text-center space-y-3">
            <p className="text-xs uppercase tracking-wider text-[#6b8c7a] font-semibold">
              Endereço para depósito na rede {isLive ? 'Nano (XNO)' : 'Nano de testes'}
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
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
                  <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
                </svg>
                {copied ? '✓ Endereço copiado!' : 'Copiar endereço'}
              </button>
            </div>
          </div>

          {/* Bloco de Recebimento Centralizado */}
          <div className="rounded-xl border border-emerald-950 bg-[#071009] p-3.5 text-center space-y-2">
            <p className="text-xs uppercase tracking-wider text-[#6b8c7a] font-semibold">
              Blocos pendentes na rede
            </p>
            <p className="text-sm text-white">
              A receber: <strong className="text-[#7afaa1] font-mono">{account.receivable} XNO</strong>
              {Number(account.receivable || '0') > 0 && (
                <span className="ml-1.5 text-xs text-[#abbeb3] font-mono">
                  (≈ {(Number(account.receivable) * MXC_PER_XNO).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}{' '}
                  MXC)
                </span>
              )}
            </p>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <button disabled={busy} className={actionClass} onClick={() => refresh(true)}>
                {busy ? 'Processando…' : '🔄 Receber e atualizar saldo'}
              </button>
              {simulator && (
                <button
                  disabled={busy}
                  type="button"
                  className={`${actionClass} border-amber-600/70 text-amber-300 hover:bg-amber-950/40`}
                  onClick={simulate}
                >
                  🧪 Simular depósito (+10 XNO)
                </button>
              )}
            </div>
          </div>

          {/* Formulário de Saque Organizado e Centralizado */}
          <form
            className="rounded-xl border border-emerald-900 bg-[#071009] p-4 text-center space-y-3.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!/^\d{1,9}([.,]\d{1,30})?$/.test(amount) || Number(amount.split(/[.,]/)[0]) < 10) {
                setError('Informe um valor de pelo menos 10 XNO.');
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
              <h3 className="font-bold text-white text-base">Sacar XNO</h3>
              <p className="text-xs text-[#abbeb3]">Transferência direta para seu endereço pessoal Nano</p>
            </div>

            <div className="max-w-md mx-auto space-y-3 text-left">
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#6b8c7a]">
                Endereço Nano de destino
                <input
                  className={fieldClass}
                  value={destination}
                  placeholder="nano_1... ou nano_3..."
                  required
                  pattern="nano_[13][13456789abcdefghijkmnopqrstuwxyz]{59}"
                  disabled={busy || !!review || !!pending}
                  onChange={(e) => setDestination(e.target.value)}
                />
              </label>

              <label className="block text-xs font-semibold uppercase tracking-wider text-[#6b8c7a]">
                Valor em XNO (mínimo de 10 XNO)
                <input
                  className={fieldClass}
                  inputMode="decimal"
                  placeholder="10.0"
                  required
                  disabled={busy || !!review || !!pending}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
                {withdrawMxcCost !== null && withdrawMxcCost > 0 && (
                  <span className="mt-1.5 block text-center text-xs font-mono text-[#abbeb3]">
                    ≈ {(withdrawMxcCost / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} MXC serão
                    debitados
                    {mxcBalance > 0 && withdrawMxcCost > mxcBalance && (
                      <span className="ml-1 text-rose-400 font-semibold">· saldo insuficiente</span>
                    )}
                  </span>
                )}
              </label>
            </div>

            {!review && !pending && (
              <div className="pt-1">
                <button disabled={busy} className={actionClass}>
                  Revisar saque →
                </button>
              </div>
            )}
          </form>

          {/* Revisão de Saque */}
          {review && !pending && !codeStep && (
            <div className="rounded-xl border border-emerald-700 bg-emerald-950/40 p-4 text-center space-y-2.5">
              <p className="text-sm text-white">
                Confirmar envio de <strong className="text-[#7afaa1] font-mono text-base">{review.amount} XNO</strong>
              </p>
              <p className="text-xs font-mono text-[#abbeb3] break-all max-w-md mx-auto">
                Destino: {review.destination}
              </p>
              <p className="text-xs text-[#abbeb3]">
                Equivale a ≈{' '}
                {((parseFloat(review.amount) || 0) * MXC_PER_XNO).toLocaleString('pt-BR', {
                  minimumFractionDigits: 2,
                })}{' '}
                MXC
              </p>
              <p className="text-xs text-[#abbeb3]">Para autorizar, enviamos um código de 6 números ao e-mail da sua conta.</p>
              <div className="flex flex-wrap justify-center gap-2.5 pt-1">
                <button disabled={busy || resend.left > 0} className={actionClass} onClick={() => requestCode(review)}>
                  {busy ? 'Enviando…' : resend.left > 0 ? `Enviar código em ${resend.left} s` : 'Enviar código por e-mail'}
                </button>
                <button
                  disabled={busy}
                  className={`${actionClass} border-neutral-700 text-neutral-300 hover:bg-neutral-800/60`}
                  onClick={() => setReview(undefined)}
                >
                  Voltar
                </button>
              </div>
            </div>
          )}

          {/* Código de autorização do saque, recebido por e-mail */}
          {review && !pending && codeStep && (
            <form
              className="rounded-xl border border-emerald-700 bg-emerald-950/40 p-4 text-center space-y-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                void send(review, code);
              }}
            >
              <p className="text-sm text-white">
                Enviamos um código para <strong className="text-[#7afaa1]">{codeStep.sentTo}</strong>
              </p>
              <p className="mx-auto max-w-md text-xs text-[#abbeb3]">
                Ele autoriza só este saque de <strong className="font-mono text-white">{review.amount} XNO</strong> e vale por{' '}
                {Math.round(codeStep.expiresInSeconds / 60)} minutos.
              </p>
              <p className="text-xs font-mono text-[#abbeb3] break-all max-w-md mx-auto">Destino: {review.destination}</p>
              {codeStep.delivery === 'outbox' && (
                <p className="text-xs text-amber-200">Este ambiente não envia e-mails. O código está na caixa de saída do painel de gestão.</p>
              )}
              <div className="flex flex-col items-center gap-1.5 pt-1">
                <label htmlFor="withdraw-code" className="text-xs font-semibold uppercase tracking-wider text-[#6b8c7a]">
                  Código recebido por e-mail
                </label>
                <CodeInput id="withdraw-code" value={code} onChange={setCode} disabled={busy} autoFocus />
              </div>
              <div className="flex flex-wrap justify-center gap-2.5 pt-1">
                <button type="submit" disabled={busy || code.length !== 6} className={actionClass}>
                  {busy ? 'Enviando…' : '✓ Confirmar saque'}
                </button>
                <button type="button" disabled={busy || resend.left > 0} className={actionClass} onClick={() => requestCode(review)}>
                  {resend.left > 0 ? `Reenviar em ${resend.left} s` : 'Reenviar código'}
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
                  Voltar
                </button>
              </div>
            </form>
          )}

          {pending?.status === 'PENDING' && (
            <div className="text-center pt-1">
              <button disabled={busy} className={actionClass} onClick={() => send(pending)}>
                Retomar saque pendente
              </button>
            </div>
          )}

          {/* Histórico Recente de Saques */}
          {account.withdrawals.length > 0 && (
            <div className="rounded-xl border border-emerald-950 bg-[#071009] p-4 space-y-2.5">
              <p className="text-xs uppercase tracking-wider text-[#6b8c7a] font-semibold text-center">
                Saques recentes
              </p>
              <ul aria-label="Saques recentes" className="space-y-2 text-xs divide-y divide-emerald-950/60">
                {account.withdrawals.map((item) => (
                  <li
                    key={item.requestId}
                    className="pt-2 first:pt-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1"
                  >
                    <span className="font-mono text-[#7afaa1] font-semibold">
                      {item.amount} XNO
                      <span className="ml-1 text-[#abbeb3] font-normal">
                        (≈{' '}
                        {((parseFloat(item.amount) || 0) * MXC_PER_XNO).toLocaleString('pt-BR', {
                          minimumFractionDigits: 2,
                        })}{' '}
                        MXC)
                      </span>
                    </span>
                    <span className="text-neutral-400">
                      {({
                        CONFIRMED: '✅ Confirmado',
                        BROADCAST: '📡 Enviado, aguardando',
                        PENDING: '⏳ Aguardando envio',
                      } as Record<string, string>)[item.status] || item.status}
                    </span>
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
