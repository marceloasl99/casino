import type { Prisma } from '@prisma/client';
import prisma from '../../utils/db';

export const REFILL_AMOUNT_CENTS = 1000000n; // 10,000.00 MXC
const REFILL_COOLDOWN_MS = 60 * 1000; // 1 minute cooldown between refills

export class WalletService {
  static async lockWallet(tx: Prisma.TransactionClient, userId: string) {
    await tx.$queryRaw`SELECT "id" FROM "Wallet" WHERE "userId" = ${userId} FOR UPDATE`;
  }

  /**
   * Retrieves current wallet balances for a user.
   */
  static async getWallet(userId: string) {
    const wallet = await prisma.wallet.findUnique({
      where: { userId },
    });
    if (!wallet) {
      throw new Error('Wallet not found');
    }
    return wallet;
  }

  /**
   * Refills the user's DEMO balance back to 10,000.00 MXC (1,000,000 cents).
   */
  static async refillDemo(userId: string) {
    return prisma.$transaction(async (tx) => {
      await WalletService.lockWallet(tx, userId);
      const wallet = await tx.wallet.findUnique({
        where: { userId },
      });
      if (!wallet) throw new Error('Wallet not found');

      const now = new Date();
      if (wallet.lastDemoRefillAt) {
        const diff = now.getTime() - new Date(wallet.lastDemoRefillAt).getTime();
        if (diff < REFILL_COOLDOWN_MS && wallet.demoBalance > 50000n) { // Allow immediate refill if balance is under 500 MXC
          const remainingSeconds = Math.ceil((REFILL_COOLDOWN_MS - diff) / 1000);
          throw new Error(`Demo refill cooldown active. Please wait ${remainingSeconds}s.`);
        }
      }

      const balanceBefore = wallet.demoBalance;
      const targetBalance = REFILL_AMOUNT_CENTS;
      // If balance is already higher than 10,000 MXC, add 1,000 MXC bonus, else reset up to 10,000 MXC
      const delta = targetBalance > balanceBefore ? targetBalance - balanceBefore : 100000n;
      const balanceAfter = balanceBefore + delta;

      const updatedWallet = await tx.wallet.update({
        where: { userId },
        data: {
          demoBalance: balanceAfter,
          lastDemoRefillAt: now,
        },
      });

      await tx.creditLedger.create({
        data: {
          userId,
          eventType: 'DEMO_DAILY_REFILL',
          amountDelta: delta,
          balanceBefore,
          balanceAfter,
          mode: 'DEMO',
        },
      });

      return updatedWallet;
    });
  }

  /**
   * Atomically deducts a stake for a game.
   */
  static async deductStake(
    tx: any,
    userId: string,
    mode: 'DEMO' | 'REAL',
    amountCents: bigint,
    gameSessionId?: string
  ): Promise<{ balanceBefore: bigint; balanceAfter: bigint }> {
    if (amountCents <= 0n) {
      throw new Error('Stake amount must be strictly positive');
    }

    await WalletService.lockWallet(tx, userId);
    const wallet = await tx.wallet.findUnique({
      where: { userId },
    });
    if (!wallet) throw new Error('Wallet not found');

    const balanceBefore = mode === 'REAL' ? wallet.realBalance : wallet.demoBalance;
    if (balanceBefore < amountCents) {
      throw new Error(`Insufficient ${mode} funds. Current balance: ${(Number(balanceBefore) / 100).toFixed(2)} MXC, Required: ${(Number(amountCents) / 100).toFixed(2)} MXC`);
    }

    const balanceAfter = balanceBefore - amountCents;

    if (mode === 'REAL') {
      await tx.wallet.update({
        where: { userId },
        data: { realBalance: balanceAfter },
      });
    } else {
      await tx.wallet.update({
        where: { userId },
        data: { demoBalance: balanceAfter },
      });
    }

    await tx.creditLedger.create({
      data: {
        userId,
        gameSessionId: gameSessionId || null,
        eventType: 'GAME_STAKE',
        amountDelta: -amountCents,
        balanceBefore,
        balanceAfter,
        mode,
      },
    });

    return { balanceBefore, balanceAfter };
  }

  /**
   * Atomically credits winnings from a game.
   */
  static async creditWin(
    tx: any,
    userId: string,
    mode: 'DEMO' | 'REAL',
    amountCents: bigint,
    gameSessionId?: string
  ): Promise<{ balanceBefore: bigint; balanceAfter: bigint }> {
    if (amountCents <= 0n) {
      // Nothing to credit
      await WalletService.lockWallet(tx, userId);
      const wallet = await tx.wallet.findUnique({ where: { userId } });
      const current = mode === 'REAL' ? wallet.realBalance : wallet.demoBalance;
      return { balanceBefore: current, balanceAfter: current };
    }

    await WalletService.lockWallet(tx, userId);
    const wallet = await tx.wallet.findUnique({
      where: { userId },
    });
    if (!wallet) throw new Error('Wallet not found');

    const balanceBefore = mode === 'REAL' ? wallet.realBalance : wallet.demoBalance;
    const balanceAfter = balanceBefore + amountCents;

    if (mode === 'REAL') {
      await tx.wallet.update({
        where: { userId },
        data: { realBalance: balanceAfter },
      });
    } else {
      await tx.wallet.update({
        where: { userId },
        data: { demoBalance: balanceAfter },
      });
    }

    await tx.creditLedger.create({
      data: {
        userId,
        gameSessionId: gameSessionId || null,
        eventType: 'GAME_RESULT',
        amountDelta: amountCents,
        balanceBefore,
        balanceAfter,
        mode,
      },
    });

    return { balanceBefore, balanceAfter };
  }

  /**
   * Atomically credits crypto deposit to real balance.
   */
  static async creditDeposit(
    userId: string,
    amountCents: bigint,
    currency: string,
    paymentId: string
  ) {
    if (amountCents <= 0n) throw new Error('Deposit amount must be positive');

    return prisma.$transaction(async (tx) => {
      await WalletService.lockWallet(tx, userId);
      const wallet = await tx.wallet.findUnique({ where: { userId } });
      if (!wallet) throw new Error('Wallet not found');

      const balanceBefore = wallet.realBalance;
      const balanceAfter = balanceBefore + amountCents;

      const updatedWallet = await tx.wallet.update({
        where: { userId },
        data: { realBalance: balanceAfter },
      });

      await tx.creditLedger.create({
        data: {
          userId,
          eventType: 'DEPOSIT_CRYPTO',
          amountDelta: amountCents,
          balanceBefore,
          balanceAfter,
          mode: 'REAL',
        },
      });

      return updatedWallet;
    });
  }

  /**
   * Retrieves transaction ledger history.
   */
  static async getLedgerHistory(userId: string, limit = 50, mode?: 'DEMO' | 'REAL', days?: number) {
    return prisma.creditLedger.findMany({
      where: { userId, mode, createdAt: days ? { gte: new Date(Date.now() - days * 86400000) } : undefined },
      orderBy: { createdAt: 'desc' },
      take: Math.min(limit, 100),
    });
  }

  /**
   * Admin manual balance adjustment.
   */
  static async adminAdjust(userId: string, mode: 'DEMO' | 'REAL', deltaCents: bigint, reason: string) {
    return prisma.$transaction(async (tx) => {
      await WalletService.lockWallet(tx, userId);
      const wallet = await tx.wallet.findUnique({ where: { userId } });
      if (!wallet) throw new Error('Target user wallet not found');

      const balanceBefore = mode === 'REAL' ? wallet.realBalance : wallet.demoBalance;
      const balanceAfter = balanceBefore + deltaCents;
      if (balanceAfter < 0n) throw new Error('Adjustment would result in negative balance');

      if (mode === 'REAL') {
        await tx.wallet.update({ where: { userId }, data: { realBalance: balanceAfter } });
      } else {
        await tx.wallet.update({ where: { userId }, data: { demoBalance: balanceAfter } });
      }

      const ledger = await tx.creditLedger.create({
        data: {
          userId,
          eventType: 'ADMIN_TEST_ADJUSTMENT',
          amountDelta: deltaCents,
          balanceBefore,
          balanceAfter,
          mode,
        },
      });

      return { balanceAfter, ledger };
    });
  }
}
