import { createHash } from 'node:crypto';
import type { Request } from 'express';
import prisma from '../../utils/db';
import { WalletService } from '../wallet/wallet.service';
import { emitWalletUpdate } from '../../utils/liveFeed';
import { adminActor, recordAdminAction } from '../admin/audit';
import { sendEmail } from '../email/mailer';
import { noticeEmail } from '../email/templates';
import { centsFor, coldWalletAddress, configuredNetwork, formatXno } from './cashier';

const UNITS = 10n ** 30n;
const HEX_64 = /^[0-9A-Fa-f]{64}$/;

const fmtCents = (cents: bigint) => {
  const neg = cents < 0n;
  const abs = neg ? -cents : cents;
  return `${neg ? '-' : ''}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
};

const centsToNumber = (cents: bigint) => Number(cents) / 100;

function parseDayRange(dateStr?: string) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const start = new Date(`${dateStr}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime())) return null;
  const end = new Date(start.getTime() + 86400_000);
  return { start, end, dateStr };
}

function resolveWithdrawalStatus(row: { status?: string; confirmed: boolean; block: string | null }) {
  if (row.status && row.status !== 'PENDING') return row.status;
  return row.confirmed ? 'CONFIRMED' : row.block ? 'BROADCAST' : 'PENDING_AUDIT';
}

function summarizeOutcome(gameType: string, variant: string, roundData: unknown, betCents: bigint, winCents: bigint): string {
  const d = (roundData && typeof roundData === 'object' ? roundData : {}) as Record<string, any>;
  const gt = gameType.toUpperCase();
  const net = winCents - betCents;
  const multStr = typeof d.multiplier === 'number'
    ? `${d.multiplier}x`
    : betCents > 0n ? `${(Number(winCents) / Number(betCents)).toFixed(2)}x` : '0.00x';

  if (gt === 'ROULETTE') {
    const num = d.winningNumber ?? d.resultNumber ?? d.outcome?.number;
    const color = d.winningColor ?? d.resultColor ?? d.outcome?.color;
    return `${variant}: #${num ?? '?'} (${color || '?'}) · mult ${multStr} · net ${fmtCents(net)} MXC`;
  }
  if (gt === 'MINES') {
    const bombs = d.mineCount ?? '?';
    const picked = Array.isArray(d.revealedPositions) ? d.revealedPositions.length : Array.isArray(d.pickedPositions) ? d.pickedPositions.length : '?';
    const co = d.cashedOutMultiplier ? `cashout ${d.cashedOutMultiplier}x` : (winCents > 0n ? `won ${multStr}` : 'hit mine');
    return `${bombs} mines, ${picked} revealed · ${co}`;
  }
  if (gt === 'CRASH') {
    const cp = d.crashPoint ?? '?';
    const co = d.cashedOutMultiplier ? `cashed out @ ${d.cashedOutMultiplier}x` : `crashed @ ${cp}x`;
    return `crashPt ${cp}x · ${co}`;
  }
  if (gt === 'PLINKO') {
    return `${d.rows ?? variant} rows (${d.risk || '?'}) · bucket ${d.slotIndex ?? '?'} (${multStr})`;
  }
  if (gt === 'BLACKJACK') {
    const status = d.outcome || d.status || (winCents > betCents ? 'WIN' : winCents === betCents ? 'PUSH' : 'LOSS');
    return `${variant} · ${String(status)} · payout ${fmtCents(winCents)} MXC`;
  }
  if (gt === 'SLOTS') {
    return `${variant} · mult ${multStr}${d.freeSpinsAwarded ? ` (+${d.freeSpinsAwarded} FS)` : ''}`;
  }
  return `${gt}/${variant} · mult ${multStr}`;
}

async function buildUserAuditProfile(userId: string, network: string, requestedRow: {
  id: string;
  requestId: string;
  source: string;
  destination: string;
  amountRaw: string;
  debitedCents: bigint;
  status: string;
  payoutMode: string;
  block: string | null;
  confirmed: boolean;
  auditedBy: string | null;
  auditedAt: Date | null;
  auditNote: string | null;
  rejectedReason: string | null;
  createdAt: Date;
}) {
  const [user, wallet, nanoAcc, deposits, allWithdrawals, allRealRounds, allRealLedger] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, username: true, email: true, emailVerifiedAt: true, status: true, blockedReason: true, createdAt: true, lastLoginAt: true },
    }),
    prisma.wallet.findUnique({ where: { userId } }),
    prisma.nanoAccount.findUnique({ where: { userId_network: { userId, network } } }),
    prisma.nanoDeposit.findMany({ where: { userId, network }, orderBy: { createdAt: 'desc' } }),
    prisma.nanoWithdrawal.findMany({ where: { userId, network }, orderBy: { createdAt: 'desc' } }),
    prisma.gameRound.findMany({
      where: { session: { userId, mode: 'REAL' } },
      orderBy: { createdAt: 'desc' },
      include: { session: { select: { gameType: true, variant: true, mode: true } } },
    }),
    prisma.creditLedger.findMany({
      where: { userId, mode: 'REAL' },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  const totalDepositedRaw = deposits.reduce((acc, d) => acc + BigInt(d.amountRaw), 0n);
  const totalDepositedCents = deposits.reduce((acc, d) => acc + d.creditedCents, 0n);

  const manualEntries = allRealLedger.filter((l) => l.eventType === 'ADMIN_TEST_ADJUSTMENT' || l.eventType === 'WITHDRAW_REFUND');
  const totalManualCents = manualEntries.reduce((acc, l) => acc + l.amountDelta, 0n);

  const otherConfirmedWithdrawals = allWithdrawals.filter((w) => w.id !== requestedRow.id && (w.confirmed || resolveWithdrawalStatus(w) === 'CONFIRMED'));
  const prevOutRaw = otherConfirmedWithdrawals.reduce((acc, w) => acc + BigInt(w.amountRaw), 0n);
  const prevOutCents = otherConfirmedWithdrawals.reduce(
    (acc, w) => acc + (w.debitedCents > 0n ? w.debitedCents : centsFor(w.amountRaw, 'ceil')),
    0n,
  );

  // Also sum pending/non-rejected OTHER withdrawals so math reconciliation stays exact if a user had multiple cycles
  const otherPendingWithdrawals = allWithdrawals.filter(
    (w) => w.id !== requestedRow.id && !w.confirmed && resolveWithdrawalStatus(w) !== 'REJECTED',
  );
  const otherPendingCents = otherPendingWithdrawals.reduce(
    (acc, w) => acc + (w.debitedCents > 0n ? w.debitedCents : centsFor(w.amountRaw, 'ceil')),
    0n,
  );

  const requestedCents = requestedRow.debitedCents > 0n ? requestedRow.debitedCents : centsFor(requestedRow.amountRaw, 'ceil');

  let totalWageredCents = 0n;
  let totalWonCents = 0n;
  const gameMap = new Map<string, { rounds: number; stakedCents: bigint; wonCents: bigint; maxWinCents: bigint; maxMult: number }>();

  const mappedRounds = allRealRounds.map((r) => {
    totalWageredCents += r.betAmount;
    totalWonCents += r.winAmount;
    const netCents = r.winAmount - r.betAmount;
    const mult = r.betAmount > 0n ? Number(r.winAmount) / Number(r.betAmount) : 0;

    const gt = r.session.gameType;
    const g = gameMap.get(gt) || { rounds: 0, stakedCents: 0n, wonCents: 0n, maxWinCents: 0n, maxMult: 0 };
    g.rounds += 1;
    g.stakedCents += r.betAmount;
    g.wonCents += r.winAmount;
    if (r.winAmount > g.maxWinCents) g.maxWinCents = r.winAmount;
    if (mult > g.maxMult) g.maxMult = mult;
    gameMap.set(gt, g);

    return {
      roundId: r.id,
      sessionId: r.sessionId,
      createdAt: r.createdAt.toISOString(),
      gameType: gt,
      variant: r.session.variant,
      betMxc: fmtCents(r.betAmount),
      winMxc: fmtCents(r.winAmount),
      netMxc: fmtCents(netCents),
      betCentsNum: Number(r.betAmount),
      winCentsNum: Number(r.winAmount),
      multiplier: Number(mult.toFixed(4)),
      outcomeSummary: summarizeOutcome(gt, r.session.variant, r.roundData, r.betAmount, r.winAmount),
      serverSeed: r.serverSeed,
      clientSeed: r.clientSeed || null,
    };
  });

  const netGamingCents = totalWonCents - totalWageredCents;
  const playerRtpPercent = totalWageredCents > 0n ? Number(((Number(totalWonCents) / Number(totalWageredCents)) * 100).toFixed(2)) : 0;
  const currentRealCents = wallet?.realBalance ?? 0n;

  // Accounting identity (for non-rejected request):
  // deposited + manualAdjustments + netGamingProfit - previousConfirmedOut - otherPendingOut - currentRequested = remainingBalance (unless rejected & already refunded inside totalManualCents)
  const effectiveRequestedOutCents = resolveWithdrawalStatus(requestedRow) === 'REJECTED' ? 0n : requestedCents;
  const expectedRemainingCents = totalDepositedCents + totalManualCents + netGamingCents - prevOutCents - otherPendingCents - effectiveRequestedOutCents;
  const mathDeltaCents = currentRealCents - expectedRemainingCents;

  const byGame = Array.from(gameMap.entries()).map(([gameType, st]) => ({
    gameType,
    rounds: st.rounds,
    stakedMxc: fmtCents(st.stakedCents),
    wonMxc: fmtCents(st.wonCents),
    netMxc: fmtCents(st.wonCents - st.stakedCents),
    rtpPercent: st.stakedCents > 0n ? Number(((Number(st.wonCents) / Number(st.stakedCents)) * 100).toFixed(2)) : 0,
    maxWinMxc: fmtCents(st.maxWinCents),
    maxMultiplier: Number(st.maxMult.toFixed(2)),
  }));

  const biggestWins = [...mappedRounds]
    .filter((r) => r.winCentsNum > 0)
    .sort((a, b) => b.winCentsNum - a.winCentsNum)
    .slice(0, 15)
    .map(({ betCentsNum: _b, winCentsNum: _w, ...rest }) => rest);

  const riskFlags: string[] = [];
  if (deposits.length === 0) riskFlags.push('NO_CRYPTO_DEPOSIT');
  if (manualEntries.some((m) => m.eventType === 'ADMIN_TEST_ADJUSTMENT' && m.amountDelta > 0n)) {
    riskFlags.push('MANUAL_ADMIN_CREDITS');
  }
  const absDelta = mathDeltaCents < 0n ? -mathDeltaCents : mathDeltaCents;
  if (absDelta > 5n) riskFlags.push('MATH_RECONCILIATION_MISMATCH');
  if (allRealRounds.length > 0 && playerRtpPercent > 150) riskFlags.push('HIGH_RTP_OVER_150');
  if (totalDepositedRaw > 0n && BigInt(requestedRow.amountRaw) > totalDepositedRaw * 5n) {
    riskFlags.push('CASHOUT_EXCEEDS_5X_CASHIN');
  }
  const accountAgeHours = user ? Math.floor((Date.now() - user.createdAt.getTime()) / 3600_000) : 0;
  if (accountAgeHours < 24) riskFlags.push('NEW_ACCOUNT_UNDER_24H');
  if (!user?.emailVerifiedAt) riskFlags.push('EMAIL_UNVERIFIED');
  if (user?.status === 'BLOCKED') riskFlags.push('ACCOUNT_BLOCKED');

  return {
    withdrawal: {
      id: requestedRow.id,
      requestId: requestedRow.requestId,
      requestedAt: requestedRow.createdAt.toISOString(),
      status: resolveWithdrawalStatus(requestedRow),
      payoutMode: requestedRow.payoutMode || 'COLD_WALLET',
      destination: requestedRow.destination,
      amountXno: formatXno(requestedRow.amountRaw),
      amountRaw: requestedRow.amountRaw,
      amountMxc: fmtCents(requestedCents),
      debitedCents: requestedCents.toString(),
      nanoPaymentUri: `nano:${requestedRow.destination}?amount=${requestedRow.amountRaw}`,
      txHash: requestedRow.block || null,
      auditedBy: requestedRow.auditedBy || null,
      auditedAt: requestedRow.auditedAt ? requestedRow.auditedAt.toISOString() : null,
      auditNote: requestedRow.auditNote || null,
      rejectedReason: requestedRow.rejectedReason || null,
    },
    user: {
      id: user?.id || userId,
      username: user?.username || 'unknown',
      email: user?.email || null,
      emailVerified: Boolean(user?.emailVerifiedAt),
      status: user?.status || 'UNKNOWN',
      blockedReason: user?.blockedReason || null,
      createdAt: user?.createdAt.toISOString() || null,
      lastLoginAt: user?.lastLoginAt ? user.lastLoginAt.toISOString() : null,
      accountAgeHours,
      depositAddress: nanoAcc?.address || requestedRow.source,
      currentRealBalanceMxc: fmtCents(currentRealCents),
      currentRealBalanceXno: (Number(currentRealCents) / 100000).toFixed(4),
      currentDemoBalanceMxc: fmtCents(wallet?.demoBalance ?? 0n),
    },
    cashIn: {
      deposits: deposits.map((d) => ({
        id: d.id,
        block: d.block,
        amountXno: formatXno(d.amountRaw),
        creditedMxc: fmtCents(d.creditedCents),
        createdAt: d.createdAt.toISOString(),
      })),
      manualAdjustments: manualEntries.map((m) => ({
        id: m.id,
        eventType: m.eventType,
        deltaMxc: fmtCents(m.amountDelta),
        balanceAfterMxc: fmtCents(m.balanceAfter),
        createdAt: m.createdAt.toISOString(),
      })),
      totals: {
        depositsCount: deposits.length,
        totalDepositedXno: formatXno(totalDepositedRaw.toString()),
        totalDepositedMxc: fmtCents(totalDepositedCents),
        totalManualCreditsMxc: fmtCents(totalManualCents),
        previousConfirmedCashoutsCount: otherConfirmedWithdrawals.length,
        previousConfirmedCashoutsXno: formatXno(prevOutRaw.toString()),
        previousConfirmedCashoutsMxc: fmtCents(prevOutCents),
      },
    },
    howEarned: {
      reconciliation: {
        totalDepositedMxc: centsToNumber(totalDepositedCents),
        totalManualCreditsMxc: centsToNumber(totalManualCents),
        totalWageredRealMxc: centsToNumber(totalWageredCents),
        totalWonRealMxc: centsToNumber(totalWonCents),
        netGamingProfitMxc: centsToNumber(netGamingCents),
        playerRtpPercent,
        previousCashoutsMxc: centsToNumber(prevOutCents),
        otherPendingCashoutsMxc: centsToNumber(otherPendingCents),
        requestedCashoutMxc: centsToNumber(requestedCents),
        remainingRealBalanceMxc: centsToNumber(currentRealCents),
        mathCheckDeltaMxc: centsToNumber(mathDeltaCents),
      },
      byGame,
      biggestWins,
      totalRealRoundsCount: mappedRounds.length,
      roundsTruncated: mappedRounds.length > 500,
      rounds: mappedRounds.slice(0, 500).map(({ betCentsNum: _b, winCentsNum: _w, ...rest }) => rest),
      totalRealLedgerCount: allRealLedger.length,
      ledger: allRealLedger.slice(0, 500).map((l) => ({
        id: l.id,
        eventType: l.eventType,
        deltaMxc: fmtCents(l.amountDelta),
        balanceBeforeMxc: fmtCents(l.balanceBefore),
        balanceAfterMxc: fmtCents(l.balanceAfter),
        createdAt: l.createdAt.toISOString(),
      })),
    },
    riskFlags,
  };
}

export async function listCashouts(options: { status?: string; date?: string; network?: string } = {}) {
  const network = options.network || configuredNetwork() || 'live';
  const day = parseDayRange(options.date);
  const where: any = { network };
  if (options.status && options.status !== 'ALL') {
    where.status = options.status;
  }
  if (day) {
    where.createdAt = { gte: day.start, lt: day.end };
  }

  const rows = await prisma.nanoWithdrawal.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: 200,
    include: { account: { select: { user: { select: { id: true, username: true, email: true } } } } },
  });

  if (!rows.length) return [];
  const userIds = Array.from(new Set(rows.map((r) => r.userId)));

  const [deposits, roundSums] = await Promise.all([
    prisma.nanoDeposit.groupBy({
      by: ['userId'],
      where: { network, userId: { in: userIds } },
      _sum: { creditedCents: true },
      _count: { id: true },
    }),
    prisma.gameSession.findMany({
      where: { userId: { in: userIds }, mode: 'REAL' },
      select: {
        userId: true,
        rounds: { select: { betAmount: true, winAmount: true } },
      },
    }),
  ]);

  const depMap = new Map(deposits.map((d) => [d.userId, { cents: d._sum.creditedCents ?? 0n, count: d._count.id }]));
  const gameNetMap = new Map<string, bigint>();
  for (const s of roundSums) {
    let cur = gameNetMap.get(s.userId) ?? 0n;
    for (const r of s.rounds) cur += r.winAmount - r.betAmount;
    gameNetMap.set(s.userId, cur);
  }

  return rows.map((row) => {
    const dep = depMap.get(row.userId) ?? { cents: 0n, count: 0 };
    const net = gameNetMap.get(row.userId) ?? 0n;
    const status = resolveWithdrawalStatus(row);
    const debit = row.debitedCents > 0n ? row.debitedCents : centsFor(row.amountRaw, 'ceil');
    const flags: string[] = [];
    if (dep.count === 0) flags.push('NO_CRYPTO_DEPOSIT');
    if (dep.cents > 0n && debit > dep.cents * 5n) flags.push('CASHOUT_EXCEEDS_5X_CASHIN');
    return {
      id: row.id,
      userId: row.userId,
      username: row.account?.user?.username || 'unknown',
      email: row.account?.user?.email || null,
      requestId: row.requestId,
      destination: row.destination,
      amountXno: formatXno(row.amountRaw),
      amountMxc: fmtCents(debit),
      cashInMxc: fmtCents(dep.cents),
      cashInCount: dep.count,
      gamingNetMxc: fmtCents(net),
      status,
      payoutMode: row.payoutMode || 'COLD_WALLET',
      block: row.block,
      confirmed: row.confirmed,
      auditedBy: row.auditedBy,
      auditedAt: row.auditedAt,
      rejectedReason: row.rejectedReason,
      flags,
      createdAt: row.createdAt,
    };
  });
}

export async function buildDailyCashoutExport(options: {
  date?: string;
  includeAllPending?: boolean;
  network?: string;
  actor: string;
}) {
  const network = options.network || configuredNetwork() || 'live';
  const day = parseDayRange(options.date);
  const where: any = { network };

  if (options.includeAllPending) {
    where.confirmed = false;
    where.status = { in: ['PENDING_AUDIT', 'PENDING'] };
  } else if (day) {
    where.createdAt = { gte: day.start, lt: day.end };
  } else {
    where.confirmed = false;
    where.status = { in: ['PENDING_AUDIT', 'PENDING'] };
  }

  const rows = await prisma.nanoWithdrawal.findMany({
    where,
    orderBy: { createdAt: 'asc' },
  });

  const batchId = `BATCH-${(day?.dateStr || new Date().toISOString().slice(0, 10))}-${Date.now().toString(36).toUpperCase()}`;

  const items = await Promise.all(
    rows.map((row) => buildUserAuditProfile(row.userId, network, row)),
  );

  // Mark pending audit rows with this batchId for traceability (best-effort)
  const pendingIds = rows.filter((r) => !r.confirmed && resolveWithdrawalStatus(r) === 'PENDING_AUDIT').map((r) => r.id);
  if (pendingIds.length) {
    await prisma.nanoWithdrawal.updateMany({
      where: { id: { in: pendingIds } },
      data: { batchId },
    }).catch(() => undefined);
  }

  const totalRaw = rows.reduce((acc, r) => acc + BigInt(r.amountRaw), 0n);
  const totalCents = rows.reduce((acc, r) => acc + (r.debitedCents > 0n ? r.debitedCents : centsFor(r.amountRaw, 'ceil')), 0n);
  const pendingCount = rows.filter((r) => !r.confirmed && resolveWithdrawalStatus(r) === 'PENDING_AUDIT').length;
  const flaggedCount = items.filter((it) => it.riskFlags.length > 0).length;

  const integritySha256 = createHash('sha256').update(JSON.stringify(items)).digest('hex');

  return {
    schemaVersion: 'matrix-cold-cashout-v1',
    batchId,
    generatedAt: new Date().toISOString(),
    generatedBy: options.actor,
    dateFilter: day?.dateStr || 'ALL_PENDING',
    network,
    payoutPolicy: 'COLD_WALLET_24H_AUDIT',
    coldWalletAddress: coldWalletAddress() || null,
    summary: {
      totalItems: items.length,
      pendingCount,
      totalAmountXno: formatXno(totalRaw.toString()),
      totalAmountRaw: totalRaw.toString(),
      totalAmountMxc: fmtCents(totalCents),
      flaggedCount,
    },
    integritySha256,
    items,
  };
}

export async function approveCashout(params: {
  withdrawalId: string;
  txHash: string;
  note?: string;
  actor: string;
  req?: Request;
}) {
  const cleanHash = String(params.txHash || '').trim().toUpperCase();
  if (!HEX_64.test(cleanHash)) {
    throw new Error('TX Hash inválido: informe os 64 caracteres hexadecimais da transação Nano.');
  }
  const existing = await prisma.nanoWithdrawal.findUnique({ where: { id: params.withdrawalId } });
  if (!existing) throw new Error('Solicitação de saque não encontrada.');

  const curStatus = resolveWithdrawalStatus(existing);
  if (existing.confirmed || curStatus === 'CONFIRMED') {
    if (existing.block?.toUpperCase() === cleanHash) return { alreadyConfirmed: true, withdrawal: existing };
    throw new Error('Este saque já foi confirmado com outro TX Hash.');
  }
  if (curStatus === 'REJECTED') {
    throw new Error('Este saque já foi recusado e estornado.');
  }

  const dupHash = await prisma.nanoWithdrawal.findFirst({
    where: { network: existing.network, block: cleanHash, id: { not: existing.id } },
    select: { id: true },
  });
  if (dupHash) throw new Error('Este TX Hash já foi vinculado a outro saque.');

  const updated = await prisma.nanoWithdrawal.update({
    where: { id: existing.id },
    data: {
      status: 'CONFIRMED',
      confirmed: true,
      block: cleanHash,
      auditedBy: params.actor,
      auditedAt: new Date(),
      auditNote: params.note?.trim().slice(0, 300) || existing.auditNote,
    },
  });

  if (params.req) {
    await recordAdminAction(params.req, 'CASHOUT_APPROVED', existing.userId, {
      withdrawalId: existing.id,
      amountXno: formatXno(existing.amountRaw),
      block: cleanHash,
    });
  }

  // Notificação por e-mail (best-effort)
  const user = await prisma.user.findUnique({ where: { id: existing.userId }, select: { id: true, username: true, email: true } });
  if (user?.email) {
    const mail = noticeEmail('WITHDRAW_APPROVED', user.username, '', {
      amountXno: formatXno(existing.amountRaw),
      destination: existing.destination,
      block: cleanHash,
    });
    await sendEmail({ to: user.email, userId: user.id, purpose: 'WITHDRAW_APPROVED', ...mail }).catch(() => undefined);
  }

  return { alreadyConfirmed: false, withdrawal: updated };
}

export async function rejectCashout(params: {
  withdrawalId: string;
  reason: string;
  actor: string;
  req?: Request;
}) {
  const reason = String(params.reason || '').trim().slice(0, 300);
  if (!reason) throw new Error('Informe o motivo da recusa do saque.');

  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "NanoWithdrawal" WHERE id = ${params.withdrawalId} FOR UPDATE`;
    const row = await tx.nanoWithdrawal.findUnique({ where: { id: params.withdrawalId } });
    if (!row) throw new Error('Solicitação de saque não encontrada.');
    const curStatus = resolveWithdrawalStatus(row);
    if (row.confirmed || curStatus === 'CONFIRMED') throw new Error('Saque já confirmado não pode ser recusado.');
    if (curStatus === 'REJECTED') return { alreadyRejected: true, row, refundCents: 0n };

    const refundCents = row.debitedCents > 0n ? row.debitedCents : centsFor(row.amountRaw, 'ceil');
    const updated = await tx.nanoWithdrawal.update({
      where: { id: row.id },
      data: {
        status: 'REJECTED',
        confirmed: false,
        rejectedReason: reason,
        auditedBy: params.actor,
        auditedAt: new Date(),
      },
    });

    const mode = row.network === 'dev' ? 'DEMO' : 'REAL';
    const balanceKey = mode === 'DEMO' ? 'demoBalance' : 'realBalance';
    await WalletService.lockWallet(tx, row.userId);
    const wallet = await tx.wallet.findUnique({ where: { userId: row.userId } });
    if (!wallet) throw new Error('Carteira do usuário não encontrada.');
    const balanceBefore = wallet[balanceKey];
    const balanceAfter = balanceBefore + refundCents;
    await tx.wallet.update({ where: { userId: row.userId }, data: { [balanceKey]: balanceAfter } });
    await tx.creditLedger.create({
      data: {
        userId: row.userId,
        eventType: 'WITHDRAW_REFUND',
        amountDelta: refundCents,
        balanceBefore,
        balanceAfter,
        mode,
      },
    });

    return { alreadyRejected: false, row: updated, refundCents };
  }, { timeout: 16000 });

  if (!result.alreadyRejected) {
    const wallet = await WalletService.getWallet(result.row.userId);
    emitWalletUpdate(result.row.userId, wallet);
    if (params.req) {
      await recordAdminAction(params.req, 'CASHOUT_REJECTED', result.row.userId, {
        withdrawalId: result.row.id,
        amountXno: formatXno(result.row.amountRaw),
        refundMxc: fmtCents(result.refundCents),
        reason,
      });
    }
    const user = await prisma.user.findUnique({ where: { id: result.row.userId }, select: { id: true, username: true, email: true } });
    if (user?.email) {
      const mail = noticeEmail('WITHDRAW_REJECTED', user.username, '', {
        amountXno: formatXno(result.row.amountRaw),
        reason,
        refundMxc: fmtCents(result.refundCents),
      });
      await sendEmail({ to: user.email, userId: user.id, purpose: 'WITHDRAW_REJECTED', ...mail }).catch(() => undefined);
    }
  }

  return {
    alreadyRejected: result.alreadyRejected,
    withdrawal: result.row,
    refundMxc: fmtCents(result.refundCents),
  };
}

export async function importSettlement(params: {
  payload: any;
  actor: string;
  req?: Request;
}) {
  const payload = params.payload;
  if (!payload || payload.schemaVersion !== 'matrix-cold-settlement-v1' || !Array.isArray(payload.decisions)) {
    throw new Error('Arquivo settlement inválido. Use schemaVersion "matrix-cold-settlement-v1".');
  }

  let approved = 0;
  let rejected = 0;
  let skipped = 0;
  const errors: { withdrawalId: string; error: string }[] = [];

  for (const d of payload.decisions) {
    const withdrawalId = String(d?.withdrawalId || '');
    const decision = String(d?.decision || '').toUpperCase();
    if (!withdrawalId || !['APPROVE', 'REJECT'].includes(decision)) {
      skipped += 1;
      continue;
    }
    try {
      if (decision === 'APPROVE') {
        const res = await approveCashout({
          withdrawalId,
          txHash: String(d.txHash || ''),
          note: typeof d.note === 'string' ? d.note : undefined,
          actor: params.actor,
          req: params.req,
        });
        if (res.alreadyConfirmed) skipped += 1;
        else approved += 1;
      } else {
        const res = await rejectCashout({
          withdrawalId,
          reason: String(d.reason || d.note || 'Recusado na auditoria offline Cold Wallet'),
          actor: params.actor,
          req: params.req,
        });
        if (res.alreadyRejected) skipped += 1;
        else rejected += 1;
      }
    } catch (err: any) {
      errors.push({ withdrawalId, error: err?.message || 'Erro desconhecido' });
    }
  }

  if (params.req) {
    await recordAdminAction(params.req, 'CASHOUT_SETTLEMENT_IMPORTED', null, {
      batchId: payload.batchId || null,
      approved,
      rejected,
      skipped,
      errorsCount: errors.length,
    });
  }

  return {
    batchId: payload.batchId || null,
    total: payload.decisions.length,
    approved,
    rejected,
    skipped,
    errors,
  };
}
