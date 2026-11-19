'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useCasinoStore } from '../../lib/store';
import apiRequest from '../../lib/api';
import sounds from '../../lib/sound';
import {
  X,
  CheckCircle2,
  ShieldCheck,
  Zap,
  Copy,
  Receipt,
  PlusCircle,
  RefreshCw,
} from 'lucide-react';

interface DepositModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const MatrixQrSvg: React.FC<{ data: string }> = ({ data }) => {
  const cells = useMemo(() => {
    const size = 21;
    const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

    const drawFinder = (ox: number, oy: number) => {
      for (let y = 0; y < 7; y++) {
        for (let x = 0; x < 7; x++) {
          const isOuter = x === 0 || x === 6 || y === 0 || y === 6;
          const isInner = x >= 2 && x <= 4 && y >= 2 && y <= 4;
          grid[oy + y][ox + x] = isOuter || isInner;
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(size - 7, 0);
    drawFinder(0, size - 7);

    let hash = 2166136261;
    for (let i = 0; i < data.length; i++) {
      hash ^= data.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if ((x < 8 && y < 8) || (x >= size - 8 && y < 8) || (x < 8 && y >= size - 8)) continue;
        hash ^= hash << 13;
        hash ^= hash >>> 17;
        hash ^= hash << 5;
        grid[y][x] = (hash & 1) === 1;
      }
    }
    return grid;
  }, [data]);

  return (
    <svg
      viewBox="0 0 21 21"
      role="img"
      aria-label="Crypto Payment QR Matrix"
      className="w-32 h-32 mx-auto p-2 bg-black border border-[#00FF41]/40 rounded-lg"
      shapeRendering="crispEdges"
    >
      {cells.map((row, y) =>
        row.map((filled, x) =>
          filled ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="#00FF41" /> : null
        )
      )}
    </svg>
  );
};

export const DepositModal: React.FC<DepositModalProps> = ({ isOpen, onClose }) => {
  const { fetchWallet, setMode, addToast, token } = useCasinoStore();
  const [tab, setTab] = useState<'NEW' | 'HISTORY'>('NEW');
  const [currency, setCurrency] = useState<'USDT_POLYGON' | 'LTC' | 'BTC' | 'ETH' | 'BTC_LIGHTNING'>('USDT_POLYGON');
  const [amountMxc, setAmountMxc] = useState<number>(50);
  const [invoice, setInvoice] = useState<any | null>(null);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchInvoices = async () => {
    if (!token) return;
    try {
      const res = await apiRequest('/crypto/invoices');
      setInvoices(res.invoices || []);
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    if (isOpen && tab === 'HISTORY') {
      fetchInvoices();
    }
  }, [isOpen, tab]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const copyAddress = (addr: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(addr).catch(() => {});
    }
    sounds.playClick();
    addToast({ type: 'info', title: 'ADDRESS COPIED', message: addr });
  };

  const handleGenerateInvoice = async () => {
    sounds.playClick();
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest('/crypto/invoice', {
        method: 'POST',
        body: JSON.stringify({ currency, amountMxc }),
      });
      setInvoice(res);
    } catch (err: any) {
      setError(err.message || 'Invoice generation failed');
    } finally {
      setLoading(false);
    }
  };

  const handleSimulatePayment = async (paymentId: string) => {
    sounds.playClick();
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest('/crypto/simulate-payment', {
        method: 'POST',
        body: JSON.stringify({ paymentId }),
      });
      setConfirmed(true);
      sounds.playBigWin();
      await fetchWallet();
      setMode('REAL');
      addToast({
        type: 'success',
        title: 'BLOCKCHAIN CONFIRMED',
        message: `New Real Balance: ${res.newRealBalanceFormatted} MXC`,
      });
      fetchInvoices();
    } catch (err: any) {
      setError(err.message || 'Payment simulation failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/85 backdrop-blur-sm sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="deposit-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-lg cyber-panel border border-[#00FF41]/40 p-5 sm:p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 shadow-neon-green rounded-t-2xl sm:rounded-2xl max-h-[90dvh] overflow-y-auto overscroll-contain text-[#F2F7F4]"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#00FF41]/20 pb-3 mb-4">
          <div className="flex items-center space-x-2">
            <ShieldCheck className="w-5 h-5 text-[#00D9FF]" aria-hidden="true" />
            <h2 id="deposit-modal-title" className="font-display font-bold tracking-wider text-base sm:text-lg text-[#00D9FF]">
              MATRIX CRYPTO GATEWAY
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close crypto gateway"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#9BB0A5] hover:text-white rounded-lg hover:bg-white/10 transition-colors focus-ring cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-2 mb-4 font-mono text-xs border-b border-[#00FF41]/15 pb-3">
          <button
            type="button"
            onClick={() => {
              sounds.playClick();
              setTab('NEW');
            }}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-lg flex items-center gap-1.5 font-bold transition-colors focus-ring cursor-pointer ${
              tab === 'NEW'
                ? 'bg-[#00FF41]/15 text-[#00FF41] border border-[#00FF41]/50'
                : 'text-[#9BB0A5] hover:text-white border border-transparent'
            }`}
          >
            <PlusCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>New Deposit</span>
          </button>
          <button
            type="button"
            onClick={() => {
              sounds.playClick();
              setTab('HISTORY');
            }}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-lg flex items-center gap-1.5 font-bold transition-colors focus-ring cursor-pointer ${
              tab === 'HISTORY'
                ? 'bg-[#00D9FF]/15 text-[#00D9FF] border border-[#00D9FF]/50'
                : 'text-[#9BB0A5] hover:text-white border border-transparent'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Recent Invoices</span>
          </button>
        </div>

        {error && (
          <div role="alert" className="mb-4 p-3 bg-rose-950/70 border border-rose-500/60 rounded-lg text-rose-300 text-xs font-mono">
            {error}
          </div>
        )}

        {tab === 'HISTORY' ? (
          <div className="space-y-3 font-mono text-xs max-h-[380px] overflow-y-auto overscroll-contain">
            <div className="flex justify-between items-center text-[#9BB0A5]">
              <span>Last 20 Crypto Invoices</span>
              <button
                type="button"
                onClick={fetchInvoices}
                className="min-h-[36px] px-2.5 rounded hover:text-[#00FF41] flex items-center gap-1 transition-colors focus-ring cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Refresh</span>
              </button>
            </div>
            {invoices.length === 0 ? (
              <div className="p-6 text-center text-[#9BB0A5] border border-[#00FF41]/20 rounded-xl">
                No crypto invoices created yet.
              </div>
            ) : (
              invoices.map((inv) => (
                <div
                  key={inv.id}
                  className="p-3 bg-[#080E0B] border border-[#00FF41]/20 rounded-xl flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-white truncate">{inv.paymentId}</div>
                    <div className="text-[11px] text-[#9BB0A5] tabular-nums">
                      {(Number(inv.amountMxc) / 100).toFixed(2)} MXC • {inv.amountCrypto}{' '}
                      {inv.currency.replace('_', ' ')}
                    </div>
                  </div>
                  {inv.status === 'CONFIRMED' ? (
                    <span className="px-2.5 py-1 rounded bg-emerald-950 text-[#00FF41] border border-[#00FF41]/40 text-[10px] font-bold shrink-0">
                      CONFIRMED
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleSimulatePayment(inv.paymentId)}
                      disabled={loading}
                      className="min-h-[40px] px-3 rounded-lg bg-[#00D9FF] text-black font-bold text-[11px] hover:bg-[#00D9FF]/90 transition-colors focus-ring cursor-pointer shrink-0"
                    >
                      Confirm Now
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        ) : confirmed ? (
          <div className="py-8 text-center space-y-4">
            <CheckCircle2 className="w-16 h-16 text-[#00FF41] mx-auto" aria-hidden="true" />
            <div className="text-xl font-bold tracking-wider text-[#00FF41]">
              PAYMENT CONFIRMED ON BLOCKCHAIN
            </div>
            <p className="text-sm text-[#9BB0A5]">
              +{invoice?.amountMxc || amountMxc} MXC credited directly to your Real Balance.
            </p>
            <button
              type="button"
              onClick={() => {
                setConfirmed(false);
                setInvoice(null);
                onClose();
              }}
              className="min-h-[44px] mt-4 px-6 py-2.5 bg-[#00FF41] text-black font-bold tracking-wide rounded-lg hover:bg-[#00FF41]/90 transition-colors focus-ring cursor-pointer"
            >
              Return to the Matrix
            </button>
          </div>
        ) : invoice ? (
          <div className="space-y-4 text-xs font-mono">
            <div className="p-3.5 bg-[#080E0B] border border-[#00FF41]/25 rounded-xl space-y-2 tabular-nums">
              <div className="flex justify-between text-[#9BB0A5]">
                <span>Invoice ID:</span>
                <span className="text-white font-bold">{invoice.paymentId}</span>
              </div>
              <div className="flex justify-between text-[#9BB0A5]">
                <span>Amount MXC:</span>
                <span className="text-[#00FF41] font-bold">{invoice.amountMxc} MXC</span>
              </div>
              <div className="flex justify-between text-[#9BB0A5]">
                <span>Crypto Total:</span>
                <span className="text-[#00D9FF] font-bold">
                  {invoice.amountCrypto} {invoice.currency.replace('_', ' ')}
                </span>
              </div>
            </div>

            <div className="text-center p-4 bg-black/70 border border-dashed border-[#00FF41]/35 rounded-xl space-y-3">
              <MatrixQrSvg data={invoice.qrData} />
              <div className="text-[#9BB0A5]">Send exact amount to address:</div>
              <div className="flex items-center gap-2 p-2.5 bg-[#031409] rounded-lg border border-[#00FF41]/30 text-[11px] break-all select-all text-cyan-300">
                <span className="flex-1">{invoice.payAddress}</span>
                <button
                  type="button"
                  onClick={() => copyAddress(invoice.payAddress)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#00FF41] hover:bg-[#00FF41]/20 rounded-lg transition-colors focus-ring cursor-pointer shrink-0"
                  aria-label="Copy deposit address"
                >
                  <Copy className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="pt-1 flex gap-2">
              <button
                type="button"
                onClick={() => setInvoice(null)}
                className="min-h-[44px] px-4 rounded-lg border border-[#00FF41]/30 text-[#9BB0A5] hover:text-white transition-colors focus-ring cursor-pointer"
              >
                Back
              </button>
              <button
                type="button"
                onClick={() => handleSimulatePayment(invoice.paymentId)}
                disabled={loading}
                className="min-h-[44px] flex-1 flex items-center justify-center space-x-2 py-3 bg-[#00D9FF] text-black font-bold rounded-lg hover:bg-[#00D9FF]/90 transition-colors focus-ring cursor-pointer"
              >
                <Zap className="w-4 h-4" aria-hidden="true" />
                <span>{loading ? 'Broadcasting…' : 'Simulate Instant Confirmation'}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4 font-mono text-sm">
            <div>
              <div className="text-xs text-[#9BB0A5] mb-2">Choose Cryptocurrency:</div>
              <div className="grid grid-cols-2 gap-2.5">
                {[
                  { id: 'USDT_POLYGON', label: 'USDT (Polygon)', fee: 'Low Fee' },
                  { id: 'BTC_LIGHTNING', label: 'BTC Lightning', fee: 'Zero Conf' },
                  { id: 'LTC', label: 'Litecoin (LTC)', fee: 'Instant' },
                  { id: 'BTC', label: 'Bitcoin (BTC)', fee: 'Decentralized' },
                  { id: 'ETH', label: 'Ethereum (ETH)', fee: 'Smart Contract' },
                ].map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      sounds.playClick();
                      setCurrency(c.id as any);
                    }}
                    className={`min-h-[52px] p-2.5 rounded-xl border text-left transition-colors focus-ring cursor-pointer ${
                      currency === c.id
                        ? 'border-[#00FF41] bg-[#00220c] text-[#00FF41]'
                        : 'border-[#00FF41]/25 bg-[#080E0B] text-[#9BB0A5] hover:border-[#00FF41]/50'
                    }`}
                  >
                    <div className="font-bold text-xs">{c.label}</div>
                    <div className="text-[10px] text-[#9BB0A5]">{c.fee}</div>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="deposit-amount-mxc" className="block text-xs text-[#9BB0A5] mb-2">
                Amount in MatriX Credits (MXC):
              </label>
              <div className="flex items-center gap-2">
                {[20, 50, 100, 250, 500].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      sounds.playClick();
                      setAmountMxc(val);
                    }}
                    className={`min-h-[40px] flex-1 py-1.5 border rounded-lg text-xs font-bold transition-colors focus-ring cursor-pointer tabular-nums ${
                      amountMxc === val
                        ? 'border-[#00FF41] bg-[#00FF41]/20 text-[#00FF41]'
                        : 'border-[#00FF41]/25 text-[#9BB0A5] hover:text-white'
                    }`}
                  >
                    {val}
                  </button>
                ))}
              </div>
              <input
                id="deposit-amount-mxc"
                name="amountMxc"
                type="number"
                inputMode="numeric"
                min="5"
                max="10000"
                value={amountMxc}
                onChange={(e) => setAmountMxc(Math.max(1, parseInt(e.target.value, 10) || 0))}
                className="mt-2.5 w-full min-h-[44px] bg-[#080E0B] border border-[#00FF41]/40 rounded-lg px-3 py-2 text-[#00FF41] focus-ring text-right font-bold text-lg tabular-nums"
              />
            </div>

            <div className="p-3 bg-[#080E0B] border border-[#00FF41]/20 rounded-xl text-xs text-[#9BB0A5] tabular-nums">
              Conversion: <span className="text-white font-bold">{amountMxc} MXC</span> ={' '}
              <span className="text-[#00D9FF] font-bold">
                {currency === 'USDT_POLYGON'
                  ? `${amountMxc} USDT`
                  : currency === 'BTC_LIGHTNING'
                  ? `${Math.round(amountMxc * 1100)} SATS (Lightning)`
                  : currency === 'LTC'
                  ? `${(amountMxc * 0.0125).toFixed(4)} LTC`
                  : currency === 'BTC'
                  ? `${(amountMxc * 0.000011).toFixed(6)} BTC`
                  : `${(amountMxc * 0.00033).toFixed(5)} ETH`}
              </span>
            </div>

            <button
              type="button"
              onClick={handleGenerateInvoice}
              disabled={loading || amountMxc <= 0}
              className="min-h-[48px] w-full py-3 bg-[#00FF41] text-black font-bold rounded-xl hover:bg-[#00FF41]/90 transition-colors focus-ring cursor-pointer"
            >
              {loading ? 'Initializing Blockchain Invoice…' : 'Generate Crypto Invoice >'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default DepositModal;
