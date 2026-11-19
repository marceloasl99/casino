import prisma from '../../utils/db';
import { WalletService } from '../wallet/wallet.service';

export class AdminService {
  static async getSystemStats() {
    const totalUsers = await prisma.user.count();
    const totalSessions = await prisma.gameSession.count();
    const totalRounds = await prisma.gameRound.count();
    const pendingInvoicesCount = await prisma.cryptoInvoice.count({
      where: { status: 'PENDING' },
    });

    const stakesAggregate = await prisma.creditLedger.aggregate({
      where: { mode: 'REAL', eventType: 'GAME_STAKE' },
      _sum: { amountDelta: true },
    });

    const winsAggregate = await prisma.creditLedger.aggregate({
      where: { mode: 'REAL', eventType: 'GAME_RESULT' },
      _sum: { amountDelta: true },
    });

    const depositsAggregate = await prisma.creditLedger.aggregate({
      where: { mode: 'REAL', eventType: 'DEPOSIT_CRYPTO' },
      _sum: { amountDelta: true },
    });

    const withdrawalsAggregate = await prisma.creditLedger.aggregate({
      where: { mode: 'REAL', eventType: 'WITHDRAW_CRYPTO' },
      _sum: { amountDelta: true },
    });

    const pendingNanoWithdrawalsCount = await prisma.nanoWithdrawal.count({
      where: { network: 'live', confirmed: false },
    });

    const totalStakedCents = Math.abs(Number(stakesAggregate._sum.amountDelta || 0n));
    const totalWonCents = Number(winsAggregate._sum.amountDelta || 0n);
    const houseProfitCents = totalStakedCents - totalWonCents;
    const rtp = totalStakedCents > 0 ? (totalWonCents / totalStakedCents) * 100 : 96.0;

    // Aggregate per-game breakdown across GameRound -> GameSession
    const allRounds = await prisma.gameRound.findMany({
      where: {session: {mode: 'REAL'}},
      select: {
        betAmount: true,
        winAmount: true,
        session: {
          select: { gameType: true },
        },
      },
    });

    const gameTypes = ['BLACKJACK', 'ROULETTE', 'SLOTS', 'MINES'];
    const breakdownMap = new Map<string, { rounds: number; stakedCents: number; wonCents: number }>();
    for (const gt of gameTypes) {
      breakdownMap.set(gt, { rounds: 0, stakedCents: 0, wonCents: 0 });
    }

    for (const r of allRounds) {
      const gt = r.session?.gameType || 'OTHER';
      if (!breakdownMap.has(gt)) {
        breakdownMap.set(gt, { rounds: 0, stakedCents: 0, wonCents: 0 });
      }
      const entry = breakdownMap.get(gt)!;
      entry.rounds += 1;
      entry.stakedCents += Number(r.betAmount);
      entry.wonCents += Number(r.winAmount);
    }

    const gameBreakdown = Array.from(breakdownMap.entries()).map(([gameType, stats]) => {
      const gameRtp =
        stats.stakedCents > 0 ? ((stats.wonCents / stats.stakedCents) * 100).toFixed(2) : '0.00';
      return {
        gameType,
        rounds: stats.rounds,
        stakedMxc: (stats.stakedCents / 100).toFixed(2),
        wonMxc: (stats.wonCents / 100).toFixed(2),
        rtpPercent: gameRtp,
      };
    });

    return {
      totalUsers,
      totalSessions,
      totalRounds,
      pendingInvoicesCount,
      totalStakedMxc: (totalStakedCents / 100).toFixed(2),
      totalWonMxc: (totalWonCents / 100).toFixed(2),
      houseProfitMxc: (houseProfitCents / 100).toFixed(2),
      actualRtpPercent: rtp.toFixed(2),
      totalDepositedMxc: (Number(depositsAggregate._sum.amountDelta || 0n) / 100).toFixed(2),
      totalWithdrawnMxc: (Math.abs(Number(withdrawalsAggregate._sum.amountDelta || 0n)) / 100).toFixed(2),
      pendingNanoWithdrawalsCount,
      gameBreakdown,
    };
  }

  static async listUsers(limit = 50) {
    return prisma.user.findMany({
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        wallets: true,
      },
    });
  }

  static async adjustBalance(params: {
    targetUserId: string;
    mode: 'DEMO' | 'REAL';
    deltaCents: number;
    reason: string;
  }) {
    return WalletService.adminAdjust(
      params.targetUserId,
      params.mode,
      BigInt(params.deltaCents),
      params.reason
    );
  }

  static async getAuditRounds(limit = 50) {
    return prisma.gameRound.findMany({
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        session: {
          include: {
            user: {
              select: { id: true, username: true },
            },
          },
        },
      },
    });
  }

  static async getInvoices(limit = 50) {
    const invoices = await prisma.cryptoInvoice.findMany({
      take: limit,
      orderBy: { createdAt: 'desc' },
    });

    const userIds = Array.from(new Set(invoices.map((i) => i.userId)));
    const users = await prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, username: true },
    });
    const userMap = new Map(users.map((u) => [u.id, u.username]));

    return invoices.map((inv) => ({
      ...inv,
      username: userMap.get(inv.userId) || 'unknown',
      amountMxcFormatted: (Number(inv.amountMxc) / 100).toFixed(2),
    }));
  }
}
