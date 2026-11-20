import { Router, Response } from 'express';
import { PlinkoEngine, PLINKO_PAYOUTS, PlinkoRows, PlinkoRisk } from './plinko.engine';
import { requireAuth, AuthenticatedRequest } from '../../auth/auth.middleware';
import { WalletService } from '../../wallet/wallet.service';
import prisma from '../../../utils/db';
import { publishLiveRound } from '../../../utils/liveFeed';

const router = Router();

/**
 * Return configs and payout matrices
 */
router.get('/configs', (req, res: Response) => {
  return res.json({ payouts: PLINKO_PAYOUTS, configs: PLINKO_PAYOUTS });
});

/**
 * Drop a Katakana Plinko particle
 */
router.post('/drop', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.userId;
    const { mode = 'DEMO', betCents, rows = 12, risk = 'medium', clientSeed } = req.body;

    const betAmount = Math.round(Number(betCents));
    if (!betAmount || betAmount <= 0) {
      return res.status(400).json({ error: 'Bet amount must be strictly positive' });
    }

    // Sessão e débito na mesma transação: sem saldo, nada fica gravado.
    const session = await prisma.$transaction(async (tx) => {
      const created = await tx.gameSession.create({
        data: {
          userId,
          gameType: 'PLINKO',
          variant: `${rows}_${risk}`,
          mode: mode === 'REAL' ? 'REAL' : 'DEMO',
          status: 'ACTIVE',
        },
      });
      await WalletService.deductStake(tx, userId, mode === 'REAL' ? 'REAL' : 'DEMO', BigInt(betAmount), created.id);
      return created;
    });

    const result = PlinkoEngine.drop({
      betCents: betAmount,
      rows: Number(rows) as PlinkoRows,
      risk: risk as PlinkoRisk,
      clientSeed,
    });

    await prisma.$transaction(async (tx) => {
      if (result.payoutCents > 0) {
        await WalletService.creditWin(
          tx,
          userId,
          mode === 'REAL' ? 'REAL' : 'DEMO',
          BigInt(result.payoutCents),
          session.id
        );
      }

      await tx.gameRound.create({
        data: {
          sessionId: session.id,
          roundData: {
            rows: result.rows,
            risk: result.risk,
            path: result.path,
            slotIndex: result.slotIndex,
            multiplier: result.multiplier,
            payoutCents: result.payoutCents,
          } as any,
          betAmount: BigInt(betAmount),
          winAmount: BigInt(result.payoutCents),
          serverSeed: result.serverSeed,
          clientSeed: result.clientSeed,
        },
      });

      await tx.gameSession.update({
        where: { id: session.id },
        data: { status: 'COMPLETED' },
      });
    });

    publishLiveRound({
      id: session.id,
      username: req.user!.username,
      gameType: 'PLINKO',
      variant: `${rows}R_${risk.toUpperCase()}`,
      mode: mode === 'REAL' ? 'REAL' : 'DEMO',
      betCents: betAmount,
      winCents: result.payoutCents,
      multiplier: result.multiplier,
      createdAt: new Date().toISOString(),
    });

    return res.json({
      sessionId: session.id,
      mode,
      result,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

export default router;
