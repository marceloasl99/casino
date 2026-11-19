'use client';

import { useEffect, useState } from 'react';
import apiRequest from '../../lib/api';
import { useCasinoStore } from '../../lib/store';

type Order = { requestId: string; amount: string; destination: string; status: string; block?: string };
type Account = { network: string; address: string; balance: string; receivable: string; demoBalanceFormatted: string; realBalanceFormatted: string; mxcPerXno: string | null; withdrawals: Order[] };
const actionClass = 'focus-ring min-h-11 rounded-lg border border-emerald-700 px-3 font-semibold disabled:opacity-50';
const fieldClass = 'focus-ring mt-1 min-h-11 w-full rounded-lg border border-emerald-800 bg-black px-3';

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
  const demoBalance = useCasinoStore((s) => s.demoBalance);  const [network, setNetwork] = useState('');
  const [simulator, setSimulator] = useState(false);
  const [account, setAccount] = useState<Account>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [amount, setAmount] = useState('');
  const [destination, setDestination] = useState('');
  const [review, setReview] = useState<Order>();
  const post = (path: string, data = {}) => apiRequest('/wallet/nano/' + path, { method: 'POST', body: JSON.stringify({ ...data, network }) }, token);
  useEffect(() => {
    let current = true;
    apiRequest('/wallet/nano/status', {}, token).then(async data => {
      if (!current) return;
      const net = data.network || '';
      setNetwork(net);
      setSimulator(Boolean(data.simulator));
      if (net) {
        setBusy(true);
        try {
          const acc = await apiRequest('/wallet/nano/account', { method: 'POST', body: JSON.stringify({network: net}) }, token);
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
    }).catch(() => {});
    return () => { current = false; };
  }, [token, fetchWallet]);

  async function refresh(receive = false) {
    setBusy(true); setError('');
    try {
      setAccount(await post(receive ? 'receive' : 'account'));
      await fetchWallet();
    } catch (e) { setError(e instanceof Error ? e.message : 'Falha ao consultar a carteira.'); }
    finally { setBusy(false); }
  }
  async function simulate() {
    setBusy(true); setError('');
    try {
      setAccount(await post('simulate-deposit', { amount: '10' }));
      await fetchWallet();
    } catch (e) { setError(e instanceof Error ? e.message : 'Falha ao simular depósito.'); }
    finally { setBusy(false); }
  }
  async function send(order: Order) {
    setBusy(true); setError('');
    try {
      await post('withdraw', order);
      setAccount(await post('account'));
      await fetchWallet();
      setReview(undefined); setAmount(''); setDestination('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Atualize a situação do saque.');
      try { setAccount(await post('account')); await fetchWallet(); } catch { /* Keep the original order for retry. */ }
    } finally { setBusy(false); }
  }
  if (!network) return null;
  const pending = account?.withdrawals.find(item => item.status !== 'CONFIRMED');
  const isLive = network !== 'dev';
  const mxcBalance = isLive
    ? realBalance
    : demoBalance;
  const withdrawMxcCost = xnoToCents(amount);
  return <section className="space-y-4 rounded-xl border border-emerald-800 bg-[#0a1510] p-4">
    <h2 className="font-bold">Carteira Nano · {isLive ? 'XNO' : 'rede de testes'}</h2>
    <p className="text-sm text-[#abbeb3]">Taxa de rede de 0 XNO. O saldo desta carteira é denominado em Nano.</p>
    {!account ? <button className={actionClass} disabled={busy} onClick={() => refresh()}>Abrir carteira Nano</button> : <>
      {/* Saldo na blockchain */}
      <div className="rounded-lg border border-emerald-900 bg-[#071009] px-4 py-3 space-y-1">
        <p className="text-xs text-[#6b8c7a] uppercase tracking-wider">Saldo Nano confirmado (blockchain)</p>
        <p className="break-all text-xl font-bold tabular-nums text-[#7afaa1]">{account.balance} XNO</p>
        <p className="text-sm text-[#abbeb3] tabular-nums">
          ≈ {Number(account.balance || '0').toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} × 1.000 MXC/XNO
        </p>
      </div>

      {/* Saldo MXC disponível com conversão reversa */}
      <div className="rounded-lg border border-emerald-900 bg-[#071009] px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-[#6b8c7a] uppercase tracking-wider">Saldo {isLive ? 'real' : 'de teste'} em MXC</p>
          <span className="font-mono text-xs tabular-nums text-[#7afaa1] bg-emerald-950/70 border border-emerald-800/60 px-2 py-0.5 rounded">
            ≈ {mxcCentsToXno(mxcBalance)}
          </span>
        </div>
        <div className="mt-1 flex items-baseline justify-between gap-3">
          <p className="break-all text-2xl font-bold tabular-nums text-white">
            {isLive ? account.realBalanceFormatted : account.demoBalanceFormatted} <span className="text-sm font-semibold text-[#7afaa1]">MXC</span>
          </p>
        </div>
      </div>

      <label className="block text-sm">Endereço para depósito na rede {isLive ? 'Nano' : 'Nano de testes'}
        <textarea readOnly rows={2} className={fieldClass} value={account.address} onFocus={e => e.target.select()} /></label>
      <p className="break-all text-sm">A receber · <span className="font-semibold text-[#7afaa1]">{account.receivable} XNO</span>
        {Number(account.receivable || '0') > 0 && (
          <span className="ml-2 text-[#abbeb3]">(≈ {(Number(account.receivable) * MXC_PER_XNO).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} MXC)</span>
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <button disabled={busy} className={actionClass} onClick={() => refresh(true)}>Receber e atualizar saldo</button>
        {simulator && (
          <button disabled={busy} type="button" className={actionClass} onClick={simulate}>
            Simular depósito (+10 XNO)
          </button>
        )}
      </div>
      <form className="space-y-3 border-t border-emerald-900 pt-3" onSubmit={e => {
        e.preventDefault();
        if (!/^\d{1,9}([.,]\d{1,30})?$/.test(amount) || Number(amount.split(/[.,]/)[0]) < 10) {
          setError('Informe um valor de pelo menos 10 XNO.'); return;
        }
        setError('');
        const requestId = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
        setReview({ requestId, amount, destination: destination.trim(), status: 'PENDING' });
      }}>
        <h3 className="font-bold">Sacar XNO</h3>
        <label className="block text-sm">Endereço Nano de destino<input className={fieldClass} value={destination}
          required pattern="nano_[13][13456789abcdefghijkmnopqrstuwxyz]{59}" disabled={busy || !!review || !!pending} onChange={e => setDestination(e.target.value)} /></label>
        <label className="block text-sm">
          Valor em XNO (mínimo de 10 XNO)
          <input className={fieldClass} inputMode="decimal" required
            disabled={busy || !!review || !!pending} value={amount} onChange={e => setAmount(e.target.value)} />
          {withdrawMxcCost !== null && withdrawMxcCost > 0 && (
            <span className="mt-1 block text-xs text-[#abbeb3]">
              ≈ {(withdrawMxcCost / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} MXC serão debitados do seu saldo
              {mxcBalance > 0 && withdrawMxcCost > mxcBalance && (
                <span className="ml-1 text-rose-400 font-semibold">· saldo insuficiente</span>
              )}
            </span>
          )}
        </label>
        {!review && !pending && <button disabled={busy} className={actionClass}>Revisar saque</button>}
      </form>
      {review && !pending && <div className="space-y-2">
        <p className="break-all">Enviar <strong>{review.amount} XNO</strong> para {review.destination}?</p>
        <p className="text-sm text-[#abbeb3]">
          Equivale a ≈ {((parseFloat(review.amount) || 0) * MXC_PER_XNO).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} MXC
        </p>
        <button disabled={busy} className={actionClass} onClick={() => send(review)}>Confirmar envio</button>{' '}
        <button disabled={busy} className={actionClass} onClick={() => setReview(undefined)}>Voltar</button>
      </div>}
      {pending?.status === 'PENDING' && <button disabled={busy} className={actionClass} onClick={() => send(pending)}>Retomar o mesmo saque</button>}
      {account.withdrawals.length > 0 && <ul aria-label="Saques recentes" className="space-y-2 text-sm">
        {account.withdrawals.map(item => <li key={item.requestId} className="break-all">{item.amount} XNO
          <span className="ml-1 text-[#abbeb3]">(≈ {((parseFloat(item.amount) || 0) * MXC_PER_XNO).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} MXC)</span>
          {' · '}{({
            CONFIRMED: 'Confirmado', BROADCAST: 'Enviado, aguardando confirmação', PENDING: 'Aguardando envio'
          } as Record<string,string>)[item.status]}<br />{item.destination}{item.block && <details><summary>Bloco da transação</summary>{item.block}</details>}</li>)}
      </ul>}
    </>}
    {error && <p role="alert" className="text-rose-300">{error}</p>}
  </section>;
}
