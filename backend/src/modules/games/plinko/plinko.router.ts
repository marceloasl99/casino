import { Router, Response } from 'express';
import { PlinkoEngine, PLINKO_PAYOUTS, PlinkoRows, PlinkoRisk } from './plinko.engine';
import { requireAuth, AuthenticatedRequest } from '../../auth/auth.middleware';
import { WalletService } from '../../wallet/wallet.service';
import prisma from '../../../utils/db';
import { publishLiveRound } from '../../../utils/liveFeed';
import { BankService, BankLimitError } from '../../bank/bank.service';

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
    // Tabela conferida antes de qualquer débito: fileiras ou risco inválidos não custam a aposta.
    const table = PLINKO_PAYOUTS[Number(rows)]?.[risk as PlinkoRisk];
    if (!table) return res.status(400).json({ error: 'Escolha 8, 12 ou 16 fileiras e risco baixo, médio ou alto.' });
    const real = mode === 'REAL';
    const topMultiplier = Math.max(...table);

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
      // Saldo real: o maior prêmio da tabela precisa caber no saldo de prêmios da banca.
      if (real) await BankService.reserve(tx, created.id, BigInt(Math.max(0, Math.floor(betAmount * topMultiplier) - betAmount)), topMultiplier - 1);
      return created;
    });

    const result = PlinkoEngine.drop({
      betCents: betAmount,
      rows: Number(rows) as PlinkoRows,
      risk: risk as PlinkoRisk,
      clientSeed,
    });

    await prisma.$transaction(async (tx) => {
      if (real) await BankService.settle(tx, session.id, BigInt(betAmount), BigInt(result.payoutCents));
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
    if (err instanceof BankLimitError) return res.status(err.status).json({ error: err.message, code: err.code, maxBetCents: err.maxBetCents });
    return res.status(400).json({ error: err.message });
  }
});

export default router;
