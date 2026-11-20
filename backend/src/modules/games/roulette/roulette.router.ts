import { Router, Response } from 'express';
import { RouletteEngine, RouletteVariant, RouletteBet } from './roulette.engine';
import { requireAuth, AuthenticatedRequest } from '../../auth/auth.middleware';
import { WalletService } from '../../wallet/wallet.service';
import { BankService, BankLimitError } from '../../bank/bank.service';
import prisma from '../../../utils/db';
import { publishRoundByUserId } from '../../../utils/liveFeed';

const router = Router();

router.post('/spin', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.userId;
    const { mode = 'DEMO', variant = 'european', bets, clientSeed } = req.body;

    if (!Array.isArray(bets) || bets.length === 0) {
      return res.status(400).json({ error: 'At least one bet is required' });
    }

    const sanitizedBets: RouletteBet[] = bets.map((b: any) => ({
      type: b.type,
      value: b.value,
      amountCents: Math.round(Number(b.amountCents)),
    }));

    // Strictly validate bets BEFORE touching DB or wallet
    RouletteEngine.validateBets(variant as RouletteVariant, sanitizedBets);

    const totalStakeCents = sanitizedBets.reduce((sum, b) => sum + b.amountCents, 0);
    const normalizedMode = mode === 'REAL' ? 'REAL' : 'DEMO';
    // Saldo real: o melhor número possível para estas apostas define quanto a banca precisa ter reservado.
    const exposureCents = normalizedMode === 'REAL'
      ? Math.max(0, RouletteEngine.maxWinCents(variant as RouletteVariant, sanitizedBets) - totalStakeCents)
      : 0;

    // Atomically create session and deduct stake
    const session = await prisma.$transaction(async (tx) => {
      const created = await tx.gameSession.create({
        data: {
          userId,
          gameType: 'ROULETTE',
          variant,
          mode: normalizedMode,
          status: 'ACTIVE',
        },
      });

      await WalletService.deductStake(
        tx,
        userId,
        normalizedMode,
        BigInt(totalStakeCents),
        created.id
      );
      if (normalizedMode === 'REAL') {
        await BankService.reserve(tx, created.id, BigInt(exposureCents), exposureCents / totalStakeCents, 'Total apostado');
      }

      return created;
    });

    // Execute cryptographic spin
    const spinResult = RouletteEngine.spin(variant as RouletteVariant, sanitizedBets);

    // Credit winnings and save game round
    const createdRound = await prisma.$transaction(async (tx) => {
      if (normalizedMode === 'REAL') {
        await BankService.settle(tx, session.id, BigInt(spinResult.totalBetCents), BigInt(spinResult.totalWinCents));
      }
      if (spinResult.totalWinCents > 0) {
        await WalletService.creditWin(
          tx,
          userId,
          normalizedMode,
          BigInt(spinResult.totalWinCents),
          session.id
        );
      }

      const round = await tx.gameRound.create({
        data: {
          sessionId: session.id,
          roundData: spinResult as any,
          betAmount: BigInt(spinResult.totalBetCents),
          winAmount: BigInt(spinResult.totalWinCents),
          serverSeed: spinResult.serverSeed,
          clientSeed: typeof clientSeed === 'string' ? clientSeed.slice(0, 64) : null,
        },
      });

      await tx.gameSession.update({
        where: { id: session.id },
        data: { status: 'COMPLETED' },
      });

      return round;
    });

    await publishRoundByUserId({
      id: createdRound.id,
      userId,
      gameType: 'ROULETTE',
      variant,
      mode: normalizedMode,
      betCents: spinResult.totalBetCents,
      winCents: spinResult.totalWinCents,
      createdAt: createdRound.createdAt,
    });

    return res.json({
      sessionId: session.id,
      variant,
      mode: normalizedMode,
      spinResult,
    });
  } catch (err: any) {
    if (err instanceof BankLimitError) return res.status(err.status).json({ error: err.message, code: err.code, maxBetCents: err.maxBetCents });
    return res.status(400).json({ error: err.message });
  }
});

export default router;
