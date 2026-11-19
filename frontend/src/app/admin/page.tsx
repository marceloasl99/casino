'use client';

import React, { useState, useEffect } from 'react';
import apiRequest from '../../lib/api';
import { useCasinoStore } from '../../lib/store';
import sounds from '../../lib/sound';
import ProvablyFairModal from '../../components/ui/ProvablyFairModal';
import {
  ShieldAlert,
  Users,
  Coins,
  TrendingUp,
  Percent,
  RefreshCw,
  PlusCircle,
  Eye,
  Search,
  CheckCircle2,
  ShieldCheck,
  BarChart3,
} from 'lucide-react';

export default function AdminPage() {
  const { user, addToast } = useCasinoStore();
  const [stats, setStats] = useState<any | null>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [rounds, setRounds] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [selectedRound, setSelectedRound] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedUser, setSelectedUser] = useState<string>('');
  const [adjustMode, setAdjustMode] = useState<'DEMO' | 'REAL'>('DEMO');
  const [adjustAmountMxc, setAdjustAmountMxc] = useState<number>(100);
  const [adjustReason, setAdjustReason] = useState<string>('Administrative manual test');
  const [adjustSuccess, setAdjustSuccess] = useState<string | null>(null);

  const fetchData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [statsRes, usersRes, roundsRes, invoicesRes] = await Promise.all([
        apiRequest('/admin/stats'),
        apiRequest('/admin/users'),
        apiRequest('/admin/rounds'),
        apiRequest('/admin/invoices'),
      ]);
      setStats(statsRes.stats);
      setUsers(usersRes.users || []);
      setRounds(roundsRes.rounds || []);
      setInvoices(invoicesRes.invoices || []);
      if (usersRes.users?.length > 0 && !selectedUser) {
        setSelectedUser(usersRes.users[0].id);
      }
    } catch (err: any) {
      setError(err.message || 'Access restricted to Matrix Administrators');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleAdjustBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    sounds.playClick();
    setAdjustSuccess(null);
    try {
      const deltaCents = Math.round(adjustAmountMxc * 100);
      const res = await apiRequest('/admin/adjust-balance', {
        method: 'POST',
        body: JSON.stringify({
          targetUserId: selectedUser,
          mode: adjustMode,
          deltaCents,
          reason: adjustReason,
        }),
      });
      setAdjustSuccess(`Successfully adjusted balance! New balance: ${res.newBalanceFormatted} MXC`);
      sounds.playWin();
      fetchData();
    } catch (err: any) {
      setError(err.message || 'Balance adjustment failed');
    }
  };

  const handleConfirmInvoice = async (paymentId: string) => {
    sounds.playClick();
    try {
      await apiRequest('/crypto/simulate-payment', {
        method: 'POST',
        body: JSON.stringify({ paymentId }),
      });
      sounds.playWin();
      addToast({ type: 'success', title: 'INVOICE CONFIRMED', message: paymentId });
      fetchData();
    } catch (err: any) {
      setError(err.message || 'Failed to confirm invoice');
    }
  };

  if (user && user.role !== 'ADMIN') {
    return (
      <div className="p-8 text-center text-rose-400 font-mono">
        ACCESS DENIED: MATRIX ROOT PRIVILEGES REQUIRED
      </div>
    );
  }

  const filteredUsers = users.filter(
    (u) => !userSearch.trim() || u.username.toLowerCase().includes(userSearch.trim().toLowerCase())
  );

  return (
    <div className="space-y-6 sm:space-y-8 font-mono text-xs">
      {/* Admin Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#00FF41]/20 pb-4">
        <div className="flex items-center space-x-2">
          <ShieldAlert className="w-6 h-6 text-[#00D9FF]" aria-hidden="true" />
          <h1 className="font-display text-lg sm:text-xl font-black text-white tracking-wider text-glow-cyan heading-balance">
            MATRIX ROOT ADMIN &amp; AUDIT
          </h1>
        </div>

        <button
          type="button"
          onClick={() => {
            sounds.playClick();
            fetchData();
          }}
          disabled={loading}
          className="min-h-[40px] px-3.5 py-1.5 border border-[#00D9FF]/40 rounded-lg text-[#00D9FF] hover:bg-[#00D9FF]/10 flex items-center space-x-1.5 transition-colors focus-ring cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{loading ? 'Refreshing…' : 'Refresh Metrics'}</span>
        </button>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-rose-950/80 border border-rose-500/70 rounded-lg text-rose-300">
          {error}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 tabular-nums">
        <div className="p-4 cyber-panel rounded-xl space-y-1">
          <div className="flex justify-between text-[#9BB0A5]">
            <span>TOTAL AVATARS</span>
            <Users className="w-4 h-4 text-[#00FF41]" aria-hidden="true" />
          </div>
          <div className="text-xl font-bold text-white">{stats?.totalUsers ?? '--'}</div>
        </div>

        <div className="p-4 cyber-panel rounded-xl space-y-1">
          <div className="flex justify-between text-[#9BB0A5]">
            <span>VOLUME STAKED</span>
            <Coins className="w-4 h-4 text-[#00D9FF]" aria-hidden="true" />
          </div>
          <div className="text-lg sm:text-xl font-bold text-[#00D9FF]">
            {stats?.totalStakedMxc ?? '0.00'} MXC
          </div>
        </div>

        <div className="p-4 cyber-panel rounded-xl space-y-1">
          <div className="flex justify-between text-[#9BB0A5]">
            <span>HOUSE NET PROFIT</span>
            <TrendingUp className="w-4 h-4 text-emerald-400" aria-hidden="true" />
          </div>
          <div className="text-lg sm:text-xl font-bold text-[#00FF41]">
            {stats?.houseProfitMxc ?? '0.00'} MXC
          </div>
        </div>

        <div className="p-4 cyber-panel rounded-xl space-y-1">
          <div className="flex justify-between text-[#9BB0A5]">
            <span>OVERALL RTP</span>
            <Percent className="w-4 h-4 text-amber-400" aria-hidden="true" />
          </div>
          <div className="text-xl font-bold text-amber-300">
            {stats?.actualRtpPercent ?? '96.00'}%
          </div>
        </div>
      </div>

      {/* Per-Game Breakdown Analytics */}
      {stats?.gameBreakdown && (
        <div className="cyber-panel rounded-xl p-4 space-y-3">
          <div className="font-bold text-white border-b border-[#00FF41]/15 pb-2 flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#00FF41]" aria-hidden="true" />
            <span>GAME SECTOR PERFORMANCE &amp; RTP</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
            {stats.gameBreakdown.map((g: any) => {
              const rtpNum = Math.min(120, Math.max(0, parseFloat(g.rtpPercent || '0')));
              return (
                <div key={g.gameType} className="p-3 bg-[#080E0B] border border-[#00FF41]/20 rounded-xl space-y-2">
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-white">{g.gameType}</span>
                    <span className="text-[10px] text-[#9BB0A5]">{g.rounds} rounds</span>
                  </div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[#9BB0A5]">Staked: {g.stakedMxc}</span>
                    <span className="text-[#00FF41]">Won: {g.wonMxc}</span>
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px]">
                      <span className="text-[#9BB0A5]">Observed RTP</span>
                      <span className="text-[#00D9FF] font-bold">{g.rtpPercent}%</span>
                    </div>
                    <div className="w-full h-1.5 bg-zinc-900 rounded-full overflow-hidden">
                      <div
                        style={{ width: `${Math.min(100, rtpNum)}%` }}
                        className="h-full bg-gradient-to-r from-[#00FF41] to-[#00D9FF]"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* User Management & Balance Adjustment Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 cyber-panel rounded-xl p-4 space-y-3">
          <div className="font-bold text-white border-b border-[#00FF41]/15 pb-2 flex flex-wrap items-center justify-between gap-2">
            <span>REGISTERED USERS ({filteredUsers.length})</span>
            <div className="relative w-full sm:w-52">
              <Search className="w-3.5 h-3.5 text-[#9BB0A5] absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="search"
                aria-label="Filter users by username"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Filter username…"
                className="w-full min-h-[38px] bg-[#080E0B] border border-[#00FF41]/25 rounded-lg pl-8 pr-2.5 py-1 text-[11px] text-[#00FF41] focus-ring"
              />
            </div>
          </div>

          {/* Mobile User Cards */}
          <div className="md:hidden space-y-2 max-h-[340px] overflow-y-auto overscroll-contain">
            {filteredUsers.map((u) => (
              <div key={u.id} className="p-3 bg-[#080E0B] border border-[#00FF41]/20 rounded-xl space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white">{u.username}</span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#00D9FF]/15 text-[#00D9FF]">
                    {u.role}
                  </span>
                </div>
                <div className="flex justify-between text-[11px] tabular-nums">
                  <span className="text-[#00FF41]">Demo: {u.demoBalanceFormatted}</span>
                  <span className="text-[#00D9FF]">Real: {u.realBalanceFormatted}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedUser(u.id)}
                  className="w-full min-h-[38px] mt-1 border border-[#00FF41]/30 rounded-lg text-[#00FF41] font-bold text-[11px] focus-ring cursor-pointer"
                >
                  Select for Adjustment
                </button>
              </div>
            ))}
          </div>

          {/* Desktop User Table */}
          <div className="hidden md:block overflow-x-auto max-h-[340px]">
            <table className="w-full text-left">
              <thead className="bg-[#080E0B] text-[#9BB0A5] text-[10px]">
                <tr>
                  <th className="p-2">USER</th>
                  <th className="p-2">ROLE</th>
                  <th className="p-2 text-right">DEMO BALANCE</th>
                  <th className="p-2 text-right">REAL BALANCE</th>
                  <th className="p-2 text-right">ACTIONS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 tabular-nums">
                {filteredUsers.map((u) => (
                  <tr key={u.id} className="hover:bg-white/[0.02]">
                    <td className="p-2 font-bold text-white">{u.username}</td>
                    <td className="p-2">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                          u.role === 'ADMIN'
                            ? 'bg-[#00D9FF]/20 text-[#00D9FF] border border-[#00D9FF]/40'
                            : 'bg-white/10 text-gray-300'
                        }`}
                      >
                        {u.role}
                      </span>
                    </td>
                    <td className="p-2 text-right text-[#00FF41]">{u.demoBalanceFormatted} MXC</td>
                    <td className="p-2 text-right text-[#00D9FF] font-bold">
                      {u.realBalanceFormatted} MXC
                    </td>
                    <td className="p-2 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedUser(u.id)}
                        className="px-2.5 py-1 border border-[#00FF41]/30 rounded text-[#F2F7F4] hover:border-[#00FF41] transition-colors focus-ring cursor-pointer"
                      >
                        Select
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Balance Adjustment Form */}
        <div className="cyber-panel rounded-xl p-4 space-y-4">
          <div className="font-bold text-white border-b border-[#00FF41]/15 pb-2 flex items-center space-x-1.5">
            <PlusCircle className="w-4 h-4 text-[#00FF41]" aria-hidden="true" />
            <span>CREDIT / ADJUST BALANCE</span>
          </div>

          {adjustSuccess && (
            <div className="p-2.5 bg-emerald-950/80 border border-emerald-500 rounded-lg text-emerald-300 text-[11px]">
              {adjustSuccess}
            </div>
          )}

          <form onSubmit={handleAdjustBalance} className="space-y-3">
            <div>
              <label htmlFor="admin-target-user" className="block text-[#9BB0A5] mb-1">
                Target Avatar
              </label>
              <select
                id="admin-target-user"
                name="targetUserId"
                value={selectedUser}
                onChange={(e) => setSelectedUser(e.target.value)}
                className="w-full min-h-[44px] bg-[#080E0B] border border-[#00FF41]/25 rounded-lg p-2 text-white focus-ring"
              >
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.username} ({u.role})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="text-[#9BB0A5] mb-1">Wallet Mode</div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAdjustMode('DEMO')}
                  className={`min-h-[40px] py-1.5 rounded-lg border transition-colors focus-ring cursor-pointer ${
                    adjustMode === 'DEMO'
                      ? 'border-[#00FF41] bg-[#00FF41]/20 text-[#00FF41] font-bold'
                      : 'border-[#00FF41]/20 text-[#9BB0A5]'
                  }`}
                >
                  DEMO
                </button>
                <button
                  type="button"
                  onClick={() => setAdjustMode('REAL')}
                  className={`min-h-[40px] py-1.5 rounded-lg border transition-colors focus-ring cursor-pointer ${
                    adjustMode === 'REAL'
                      ? 'border-[#00D9FF] bg-[#00D9FF]/20 text-[#00D9FF] font-bold'
                      : 'border-[#00FF41]/20 text-[#9BB0A5]'
                  }`}
                >
                  REAL (MATRIX)
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="admin-delta-amount" className="block text-[#9BB0A5] mb-1">
                Delta Amount (MXC)
              </label>
              <input
                id="admin-delta-amount"
                name="deltaMxc"
                type="number"
                inputMode="decimal"
                value={adjustAmountMxc}
                onChange={(e) => setAdjustAmountMxc(parseFloat(e.target.value) || 0)}
                placeholder="e.g. 500 or -50"
                className="w-full min-h-[44px] bg-[#080E0B] border border-[#00FF41]/25 rounded-lg p-2 text-white font-bold tabular-nums focus-ring"
              />
            </div>

            <div>
              <label htmlFor="admin-adjust-reason" className="block text-[#9BB0A5] mb-1">
                Audit Note
              </label>
              <input
                id="admin-adjust-reason"
                name="reason"
                type="text"
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                className="w-full min-h-[44px] bg-[#080E0B] border border-[#00FF41]/25 rounded-lg p-2 text-gray-200 focus-ring"
              />
            </div>

            <button
              type="submit"
              className="min-h-[44px] w-full py-2.5 bg-[#00FF41] text-black font-bold rounded-xl hover:bg-[#00FF41]/90 transition-colors focus-ring cursor-pointer"
            >
              {'Execute Adjustment >'}
            </button>
          </form>
        </div>
      </div>

      {/* Crypto Invoices */}
      <div className="cyber-panel rounded-xl p-4 space-y-3">
        <div className="font-bold text-white border-b border-[#00FF41]/15 pb-2 flex items-center justify-between">
          <div className="flex items-center space-x-1.5">
            <CheckCircle2 className="w-4 h-4 text-[#00FF41]" aria-hidden="true" />
            <span>CRYPTO INVOICES</span>
          </div>
          <span className="text-[#9BB0A5] text-[10px]">
            Pending: {stats?.pendingInvoicesCount ?? 0} • Listed: {invoices.length}
          </span>
        </div>

        <div className="md:hidden space-y-2 max-h-[260px] overflow-y-auto overscroll-contain">
          {invoices.map((inv) => (
            <div key={inv.id} className="p-3 bg-[#080E0B] border border-[#00FF41]/20 rounded-xl space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-white">{inv.username}</span>
                <span className="text-[10px] font-bold text-[#00FF41]">{inv.status}</span>
              </div>
              <div className="text-[11px] text-[#9BB0A5] truncate">{inv.paymentId}</div>
              <div className="flex items-center justify-between tabular-nums">
                <span className="text-[#00D9FF]">{inv.amountCrypto} {inv.currency}</span>
                <span className="text-white font-bold">{inv.amountMxcFormatted} MXC</span>
              </div>
              {inv.status === 'PENDING' && (
                <button
                  type="button"
                  onClick={() => handleConfirmInvoice(inv.paymentId)}
                  className="w-full min-h-[38px] mt-1 rounded-lg bg-[#00D9FF] text-black font-bold text-[11px] cursor-pointer"
                >
                  Confirm Payment
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="hidden md:block overflow-x-auto max-h-[260px]">
          <table className="w-full text-left">
            <thead className="bg-[#080E0B] text-[#9BB0A5] text-[10px]">
              <tr>
                <th className="p-2">PAYMENT ID</th>
                <th className="p-2">USER</th>
                <th className="p-2">CURRENCY</th>
                <th className="p-2 text-right">MXC</th>
                <th className="p-2 text-right">CRYPTO</th>
                <th className="p-2">STATUS</th>
                <th className="p-2 text-right">ACTION</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 text-[11px] tabular-nums">
              {invoices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-4 text-center text-[#9BB0A5]">
                    No crypto invoices recorded yet.
                  </td>
                </tr>
              ) : (
                invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-white/[0.02]">
                    <td className="p-2 text-gray-300 font-bold">{inv.paymentId}</td>
                    <td className="p-2 text-white">{inv.username}</td>
                    <td className="p-2 text-[#00D9FF]">{inv.currency}</td>
                    <td className="p-2 text-right text-[#00FF41]">{inv.amountMxcFormatted}</td>
                    <td className="p-2 text-right text-gray-300">{inv.amountCrypto}</td>
                    <td className="p-2">
                      <span
                        className={`px-2 py-0.5 rounded text-[9px] font-bold ${
                          inv.status === 'CONFIRMED'
                            ? 'bg-emerald-950 text-[#00FF41] border border-[#00FF41]/40'
                            : 'bg-amber-950 text-amber-300 border border-amber-500/40'
                        }`}
                      >
                        {inv.status}
                      </span>
                    </td>
                    <td className="p-2 text-right">
                      {inv.status === 'PENDING' && (
                        <button
                          type="button"
                          onClick={() => handleConfirmInvoice(inv.paymentId)}
                          className="px-2.5 py-1 rounded bg-[#00D9FF] text-black font-bold text-[10px] hover:bg-[#00D9FF]/90 transition-colors focus-ring cursor-pointer"
                        >
                          CONFIRM
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit Rounds Inspection */}
      <div className="cyber-panel rounded-xl p-4 space-y-3">
        <div className="font-bold text-white border-b border-[#00FF41]/15 pb-2 flex items-center justify-between">
          <div className="flex items-center space-x-1.5">
            <Eye className="w-4 h-4 text-[#00D9FF]" aria-hidden="true" />
            <span>GLOBAL AUDIT ROUNDS</span>
          </div>
          <span className="text-[#9BB0A5] text-[10px]">{rounds.length} Audited</span>
        </div>

        <div className="md:hidden space-y-2 max-h-[300px] overflow-y-auto overscroll-contain">
          {rounds.map((rnd) => (
            <button
              key={rnd.id}
              type="button"
              onClick={() => setSelectedRound(rnd)}
              className="w-full text-left p-3 bg-[#080E0B] border border-[#00FF41]/20 rounded-xl space-y-1 cursor-pointer focus-ring"
            >
              <div className="flex justify-between">
                <span className="font-bold text-white">{rnd.session?.user?.username}</span>
                <span className="text-[#9BB0A5] text-[10px]">{rnd.session?.gameType}</span>
              </div>
              <div className="flex justify-between tabular-nums">
                <span className="text-rose-400">Bet: {(Number(rnd.betAmount) / 100).toFixed(2)}</span>
                <span className={Number(rnd.winAmount) > 0 ? 'text-[#00FF41] font-bold' : 'text-[#9BB0A5]'}>
                  Win: {(Number(rnd.winAmount) / 100).toFixed(2)}
                </span>
              </div>
            </button>
          ))}
        </div>

        <div className="hidden md:block overflow-x-auto max-h-[300px]">
          <table className="w-full text-left">
            <thead className="bg-[#080E0B] text-[#9BB0A5] text-[10px]">
              <tr>
                <th className="p-2">ROUND ID</th>
                <th className="p-2">PLAYER</th>
                <th className="p-2">GAME / VARIANT</th>
                <th className="p-2">MODE</th>
                <th className="p-2 text-right">BET</th>
                <th className="p-2 text-right">WIN</th>
                <th className="p-2">VERIFY</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 text-[11px] tabular-nums">
              {rounds.map((rnd) => (
                <tr key={rnd.id} className="hover:bg-[#00FF41]/[0.04]">
                  <td className="p-2 text-[#9BB0A5] truncate max-w-[100px]">{rnd.id}</td>
                  <td className="p-2 font-bold text-white">{rnd.session?.user?.username}</td>
                  <td className="p-2 text-gray-300">
                    {rnd.session?.gameType} ({rnd.session?.variant})
                  </td>
                  <td className="p-2 text-[10px]">{rnd.session?.mode}</td>
                  <td className="p-2 text-right text-rose-400">
                    {(Number(rnd.betAmount) / 100).toFixed(2)} MXC
                  </td>
                  <td
                    className={`p-2 text-right font-bold ${
                      Number(rnd.winAmount) > 0 ? 'text-[#00FF41]' : 'text-[#9BB0A5]'
                    }`}
                  >
                    {(Number(rnd.winAmount) / 100).toFixed(2)} MXC
                  </td>
                  <td className="p-2">
                    <button
                      type="button"
                      onClick={() => setSelectedRound(rnd)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#00D9FF]/40 text-[#00D9FF] hover:bg-[#00D9FF]/15 text-[10px] transition-colors focus-ring cursor-pointer"
                    >
                      <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                      <span>AUDIT</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <ProvablyFairModal
        isOpen={!!selectedRound}
        onClose={() => setSelectedRound(null)}
        serverSeed={selectedRound?.serverSeed}
        clientSeedOverride={selectedRound?.clientSeed}
        roundSummary={
          selectedRound
            ? `${selectedRound.session?.user?.username} • ${selectedRound.session?.gameType} (${selectedRound.session?.variant})`
            : undefined
        }
      />
    </div>
  );
}
