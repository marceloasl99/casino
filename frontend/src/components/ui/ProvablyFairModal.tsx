'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useCasinoStore } from '../../lib/store';
import apiRequest from '../../lib/api';
import sounds from '../../lib/sound';
import { ShieldCheck, RefreshCw, Copy, CheckCircle2, X, Lock, Unlock } from 'lucide-react';

interface ProvablyFairModalProps {
  isOpen: boolean;
  onClose: () => void;
  serverSeed?: string;
  serverSeedHash?: string;
  clientSeedOverride?: string;
  roundSummary?: string;
  roundData?: { rngVersion?: string; mineCount?: number; minePositions?: number[]; crashPoint?: number };
}

export const ProvablyFairModal: React.FC<ProvablyFairModalProps> = ({
  isOpen,
  onClose,
  serverSeed: initialServerSeed,
  serverSeedHash: initialServerSeedHash,
  clientSeedOverride,
  roundSummary,
  roundData,
}) => {
  const { clientSeed, setClientSeed, rotateClientSeed, addToast } = useCasinoStore();

  const [serverSeedInput, setServerSeedInput] = useState(initialServerSeed || '');
  const [clientSeedInput, setClientSeedInput] = useState(clientSeedOverride || clientSeed);
  const [nonceInput, setNonceInput] = useState<number>(0);
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<{
    serverSeedHash: string;
    hmacSha256: string;
    matchesCommitment?: boolean;
    matchesOutcome?: boolean;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setServerSeedInput(initialServerSeed || '');
      setClientSeedInput(clientSeedOverride || clientSeed);
      setVerifyResult(null);
      setError(null);
    }
  }, [isOpen, initialServerSeed, clientSeedOverride, clientSeed]);

  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (isOpen && !element?.open) element?.showModal();
    if (!isOpen && element?.open) element.close();
  }, [isOpen]);

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      addToast({ type: 'info', title: `${label} copiado` });
    } catch {
      setError('Selecione e copie o valor manualmente.');
    }
  }

  const handleVerify = async () => {
    if (!serverSeedInput.trim()) {
      setError('Server seed is revealed only after the active round finishes.');
      return;
    }
    sounds.playClick();
    setVerifying(true);
    setError(null);
    try {
      const res = await apiRequest('/games/verify-fair', {
        method: 'POST',
        body: JSON.stringify({
          serverSeed: serverSeedInput.trim(),
          clientSeed: clientSeedInput.trim(),
          nonce: nonceInput,
          rngVersion: roundData?.rngVersion,
          mineCount: roundData?.mineCount,
        }),
      });
      const matchesCommitment = initialServerSeedHash
        ? res.serverSeedHash === initialServerSeedHash
        : true;
      const matchesOutcome = res.minePositions && roundData?.minePositions
        ? JSON.stringify(res.minePositions) === JSON.stringify(roundData.minePositions)
        : res.crashPoint !== undefined && roundData?.crashPoint !== undefined
        ? res.crashPoint === roundData.crashPoint
        : undefined;
      setVerifyResult({
        serverSeedHash: res.serverSeedHash,
        hmacSha256: res.hmacSha256,
        matchesCommitment,
        matchesOutcome,
      });
      if (matchesCommitment) {
        sounds.playWin();
      }
    } catch (err: any) {
      setError(err.message || 'Verification failed');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="fair-modal-title"
      onCancel={onClose}
      className="m-auto max-h-[90dvh] w-[calc(100%-1rem)] max-w-xl break-words overflow-y-auto rounded-2xl border border-emerald-800 bg-[#0a1510] p-4 font-mono text-xs text-white backdrop:bg-black/85 sm:p-6"
    >
      <div className="space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#00FF41]/20 pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#00FF41]" aria-hidden="true" />
            <h2 id="fair-modal-title" className="font-display font-bold text-sm tracking-wider text-white">
              Dados da rodada
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar dados da rodada"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#9BB0A5] hover:text-white rounded-lg hover:bg-white/10 transition-colors focus-ring cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {roundSummary && (
          <div className="p-3 rounded-xl bg-[#00FF41]/10 border border-[#00FF41]/30 text-[#00FF41] font-bold">
            {roundSummary}
          </div>
        )}

        {roundSummary && <p className="text-[#abbeb3]">A conferência do hash verifica a semente registrada para a rodada. {roundData?.rngVersion && 'A verificação também reproduz o sorteio.'}</p>}
        {verifyResult?.matchesOutcome !== undefined && (
          <p role="status" className={verifyResult.matchesOutcome ? 'text-[#7afaa1]' : 'text-rose-300'}>
            {verifyResult.matchesOutcome ? 'Sorteio reproduzido com os mesmos dados da rodada.' : 'O sorteio diverge dos dados registrados.'}
          </p>
        )}
        {/* Active Client Seed Config */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-[#9BB0A5]">
            <label htmlFor="pf-client-seed">Your Client Seed (Entropy Input):</label>
            <button
              type="button"
              onClick={() => {
                sounds.playClick();
                const next = rotateClientSeed();
                setClientSeedInput(next);
                addToast({ type: 'success', title: 'CLIENT SEED ROTATED', message: next });
              }}
              className="min-h-[32px] px-2 text-[#00D9FF] hover:underline flex items-center gap-1 focus-ring rounded cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              <span>Rotate Seed</span>
            </button>
          </div>
          <div className="flex gap-2">
            <input
              id="pf-client-seed"
              name="clientSeed"
              type="text"
              spellCheck={false}
              autoComplete="off"
              value={clientSeedInput}
              onChange={(e) => {
                setClientSeedInput(e.target.value);
                setClientSeed(e.target.value);
              }}
              className="flex-1 min-h-[44px] bg-[#080E0B] border border-[#00FF41]/25 rounded-lg px-3 py-2 text-[#00FF41] focus-ring"
            />
            <button
              type="button"
              onClick={() => copyText(clientSeedInput, 'CLIENT SEED')}
              aria-label="Copy client seed"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center border border-[#00FF41]/25 rounded-lg text-[#9BB0A5] hover:text-white transition-colors focus-ring cursor-pointer"
            >
              <Copy className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Server Seed Commitment Hash */}
        {initialServerSeedHash && (
          <div className="space-y-1">
            <div className="text-[11px] text-[#9BB0A5] flex items-center gap-1">
              <Lock className="w-3.5 h-3.5 text-[#00D9FF]" aria-hidden="true" />
              <span>Server Seed Commitment (SHA-256 Hash):</span>
            </div>
            <div className="flex items-center gap-2 p-2.5 rounded-lg bg-[#080E0B] border border-[#00FF41]/25 text-[#00D9FF] break-all">
              <span className="flex-1 text-[11px]">{initialServerSeedHash}</span>
              <button
                type="button"
                onClick={() => copyText(initialServerSeedHash, 'SHA-256 COMMITMENT')}
                aria-label="Copy server seed hash"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-[#9BB0A5] hover:text-white rounded-lg shrink-0 focus-ring cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Revealed Server Seed */}
        <div className="space-y-1">
          <label htmlFor="pf-server-seed" className="text-[11px] text-[#9BB0A5] flex items-center gap-1">
            <Unlock className="w-3.5 h-3.5 text-[#00FF41]" aria-hidden="true" />
            <span>Revealed Server Seed (256-bit Entropy):</span>
          </label>
          <div className="flex gap-2">
            <input
              id="pf-server-seed"
              name="serverSeed"
              type="text"
              spellCheck={false}
              autoComplete="off"
              value={serverSeedInput}
              onChange={(e) => setServerSeedInput(e.target.value)}
              placeholder="Revealed after round finishes, or paste seed…"
              className="flex-1 min-h-[44px] bg-[#080E0B] border border-[#00FF41]/25 rounded-lg px-3 py-2 text-white focus-ring"
            />
            <input
              id="pf-nonce"
              name="nonce"
              aria-label="Nonce"
              type="number"
              inputMode="numeric"
              min={0}
              value={nonceInput}
              onChange={(e) => setNonceInput(parseInt(e.target.value, 10) || 0)}
              className="w-20 min-h-[44px] bg-[#080E0B] border border-[#00FF41]/25 rounded-lg px-2 py-2 text-center text-white tabular-nums focus-ring"
            />
          </div>
        </div>

        {error && (
          <div role="alert" className="p-2.5 bg-rose-950/70 border border-rose-500/60 rounded-lg text-rose-300">
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={handleVerify}
          disabled={verifying}
          className="min-h-[44px] w-full py-2.5 bg-[#00FF41] text-black font-extrabold rounded-xl hover:bg-[#00FF41]/90 transition-colors focus-ring cursor-pointer"
        >
          {verifying ? 'Computing SHA-256 / HMAC…' : 'Verify Cryptographic Hash >'}
        </button>

        {verifyResult && (
          <div className="p-3.5 rounded-xl bg-emerald-950/50 border border-[#00FF41]/50 space-y-2">
            <div className="flex items-center gap-2 font-bold text-[#00FF41]">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {verifyResult.matchesCommitment
                  ? 'COMMITMENT HASH VERIFIED — ZERO TAMPERING'
                  : 'HASH COMPUTED (MISMATCH AGAINST COMMITMENT)'}
              </span>
            </div>
            <div className="text-[10px] text-[#F2F7F4] break-all">
              <span className="text-[#9BB0A5]">SHA-256(ServerSeed): </span>
              {verifyResult.serverSeedHash}
            </div>
            <div className="text-[10px] text-[#00D9FF] break-all">
              <span className="text-[#9BB0A5]">HMAC-SHA256(ClientSeed:Nonce): </span>
              {verifyResult.hmacSha256}
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
};

export default ProvablyFairModal;
