import { Router, Response } from 'express';
import type { Prisma } from '@prisma/client';
import { gameOdds } from '../../../config/gameOdds';
import { BlackjackEngine, BlackjackState, Card } from './blackjack.engine';
import { requireAuth, AuthenticatedRequest } from '../../auth/auth.middleware';
import { WalletService } from '../../wallet/wallet.service';
import { BankService, BankLimitError } from '../../bank/bank.service';
import prisma from '../../../utils/db';
import { publishRoundByUserId } from '../../../utils/liveFeed';

const router = Router();

interface ActiveBlackjackSession {
  state: BlackjackState;
  shoe: Card[];
  userId: string;
}
const activeSessions = new Map<string, ActiveBlackjackSession>();

/** A mão desta sessão ainda está em andamento na memória deste processo? Usado pela recuperação de rodadas interrompidas. */
export function isBlackjackSessionLive(sessionId: string) {
  for (const session of activeSessions.values()) if (session.state.sessionId === sessionId) return true;
  return false;
}

/**
 * Start/Deal a new Blackjack round.
 */
router.post('/deal', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.userId;
    const { mode = 'DEMO', variant = 'classic', betsCents, clientSeed } = req.body;

    // Guard against silently abandoning an active in-progress hand
    const existing = activeSessions.get(userId);
    if (existing && !existing.state.isGameOver) {
      return res.status(409).json({
        error: 'You already have an active Blackjack hand',
        activeSession: sanitizeForClient(existing.state),
      });
    }

    if (!Array.isArray(betsCents) || betsCents.length === 0) {
      return res.status(400).json({ error: 'betsCents must be a non-empty array of bets' });
    }

    if (variant === 'classic' || variant === 'surrender') {
      if (betsCents.length !== 1) {
        return res.status(400).json({ error: `${variant} variant only allows 1 hand bet` });
      }
    } else if (variant === 'multihand') {
      if (betsCents.length > 3) {
        return res.status(400).json({ error: 'Multi-hand allows maximum 3 hands' });
      }
    } else {
      return res.status(400).json({ error: `Invalid Blackjack variant: ${variant}` });
    }

    const sanitizedBets = betsCents.map((b: any) => Math.round(Number(b)));
    for (const b of sanitizedBets) {
      if (!Number.isFinite(b) || b <= 0) {
        return res.status(400).json({ error: 'All bets must be strictly positive' });
      }
    }

    const totalStakeCents = sanitizedBets.reduce((sum: number, b: number) => sum + b, 0);
    const normalizedMode = mode === 'REAL' ? 'REAL' : 'DEMO';
    const naturalFactor = Math.round(gameOdds.blackjack * 10) / 10;

    // Atomically create session and deduct stake so failed bets leave zero dangling sessions
    const session = await prisma.$transaction(async (tx) => {
      const created = await tx.gameSession.create({
        data: {
          userId,
          gameType: 'BLACKJACK',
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
      // Saldo real: cada mão pode devolver até aposta × fator do blackjack natural.
      if (normalizedMode === 'REAL') {
        const exposure = sanitizedBets.reduce((sum: number, bet: number) => sum + Math.floor(bet * naturalFactor) - bet, 0);
        await BankService.reserve(tx, created.id, BigInt(exposure), naturalFactor - 1, 'Total apostado');
      }

      return created;
    });

    // Start round engine
    const { state, remainingShoe } = BlackjackEngine.startRound({
      sessionId: session.id,
      variant,
      mode: normalizedMode,
      betsCents: sanitizedBets,
      clientSeed: typeof clientSeed === 'string' ? clientSeed.slice(0, 64) : undefined,
    });

    activeSessions.set(userId, {
      state,
      shoe: remainingShoe,
      userId,
    });

    if (state.isGameOver) {
      await finalizeBlackjackRound(userId, session.id, state);
      activeSessions.delete(userId);
    }

    return res.json({ session: sanitizeForClient(state) });
  } catch (err: any) {
    if (err instanceof BankLimitError) return res.status(err.status).json({ error: err.message, code: err.code, maxBetCents: err.maxBetCents });
    return res.status(400).json({ error: err.message });
  }
});

/**
 * Perform Player Action: HIT, STAND, DOUBLE, SURRENDER, SPLIT
 */
router.post('/action', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.userId;
    const { action } = req.body;

    const session = activeSessions.get(userId);
    if (!session) {
      return res.status(400).json({ error: 'No active Blackjack game found. Please deal a new hand.' });
    }

    const { state, shoe } = session;
    if (state.mode === 'REAL' && process.env.NANO_NETWORK === 'dev') return res.status(409).json({error:'Rodada real indisponível no ambiente DEV.'});

    if (action === 'hit') {
      BlackjackEngine.hit(state, shoe);
    } else if (action === 'stand') {
      BlackjackEngine.stand(state, shoe);
    } else if (action === 'double') {
      // Validate legality BEFORE deducting stake
      const check = BlackjackEngine.canDouble(state);
      if (!check.valid) {
        return res.status(400).json({ error: check.reason || 'Double down is not allowed' });
      }
      const currentHand = state.hands[state.activeHandIndex];
      const additionalStake = currentHand.betCents;
      await prisma.$transaction(async (tx) => {
        await WalletService.deductStake(
          tx,
          userId,
          state.mode,
          BigInt(additionalStake),
          state.sessionId
        );
        if (state.mode === 'REAL') await extendReserve(tx, state.sessionId, additionalStake, 'dobrar');
      });
      BlackjackEngine.double(state, shoe);
    } else if (action === 'surrender') {
      if (state.variant !== 'surrender') {
        return res.status(400).json({ error: 'Surrender is only allowed on Neo\'s Surrender table' });
      }
      BlackjackEngine.surrender(state, shoe);
    } else if (action === 'split') {
      // Validate legality BEFORE deducting stake
      const check = BlackjackEngine.canSplit(state);
      if (!check.valid) {
        return res.status(400).json({ error: check.reason || 'Split is not allowed' });
      }
      const currentHand = state.hands[state.activeHandIndex];
      const additionalStake = currentHand.betCents;
      await prisma.$transaction(async (tx) => {
        await WalletService.deductStake(
          tx,
          userId,
          state.mode,
          BigInt(additionalStake),
          state.sessionId
        );
        if (state.mode === 'REAL') await extendReserve(tx, state.sessionId, additionalStake, 'dividir');
      });
      BlackjackEngine.split(state, shoe);
    } else {
      return res.status(400).json({ error: `Unknown action: ${action}` });
    }

    if (state.isGameOver) {
      await finalizeBlackjackRound(userId, state.sessionId, state);
      activeSessions.delete(userId);
    }

    return res.json({ session: sanitizeForClient(state) });
  } catch (err: any) {
    if (err instanceof BankLimitError) return res.status(err.status).json({ error: err.message, code: err.code, maxBetCents: err.maxBetCents });
    return res.status(400).json({ error: err.message });
  }
});

/**
 * Get active session if player reloads page
 */
router.get('/current', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const session = activeSessions.get(req.user!.userId);
  if (!session) {
    return res.json({ session: null });
  }
  return res.json({ session: sanitizeForClient(session.state) });
});

/**
 * Dobrar ou dividir põe mais uma aposta na mesa, que pode render até o mesmo fator da aposta inicial.
 * A reserva da rodada cresce nesse tanto; sem saldo livre na banca, a jogada é recusada e nada é debitado.
 */
async function extendReserve(tx: Prisma.TransactionClient, sessionId: string, additionalStake: number, action: string) {
  const factor = Math.round(gameOdds.blackjack * 10) / 10;
  const current = (await tx.gameSession.findUniqueOrThrow({ where: { id: sessionId }, select: { bankReserve: true } })).bankReserve;
  try {
    await BankService.reserve(tx, sessionId, current + BigInt(Math.floor(additionalStake * factor) - additionalStake));
  } catch (error) {
    if (error instanceof BankLimitError) throw new BankLimitError(`A mesa está sem limite para ${action} agora. Continue a mão com pedir ou parar.`);
    throw error;
  }
}

/**
 * Helper to finalize round, credit winnings, log GameRound, and publish to Live Feed.
 */
async function finalizeBlackjackRound(userId: string, sessionId: string, state: BlackjackState) {
  const totalWinCents = state.hands.reduce((sum, h) => sum + h.payoutCents, 0);
  const totalBetCents = state.hands.reduce((sum, h) => sum + h.betCents, 0);

  const createdRound = await prisma.$transaction(async (tx) => {
    if (state.mode === 'REAL') await BankService.settle(tx, sessionId, BigInt(totalBetCents), BigInt(totalWinCents));
    if (totalWinCents > 0) {
      await WalletService.creditWin(
        tx,
        userId,
        state.mode,
        BigInt(totalWinCents),
        sessionId
      );
    }

    const round = await tx.gameRound.create({
      data: {
        sessionId,
        roundData: state as any,
        betAmount: BigInt(totalBetCents),
        winAmount: BigInt(totalWinCents),
        serverSeed: state.serverSeed,
        clientSeed: state.clientSeed || null,
      },
    });

    await tx.gameSession.update({
      where: { id: sessionId },
      data: { status: 'COMPLETED' },
    });

    return round;
  });

  await publishRoundByUserId({
    id: createdRound.id,
    userId,
    gameType: 'BLACKJACK',
    variant: state.variant,
    mode: state.mode,
    betCents: totalBetCents,
    winCents: totalWinCents,
    createdAt: createdRound.createdAt,
  });
}

function sanitizeForClient(state: BlackjackState) {
  return {
    sessionId: state.sessionId,
    variant: state.variant,
    mode: state.mode,
    dealerCards: state.dealerHidden ? [state.dealerCards[0], { suit: '?', value: '?', weight: 0 }] : state.dealerCards,
    dealerHidden: state.dealerHidden,
    dealerScore: state.dealerHidden ? state.dealerCards[0].weight : state.dealerScore,
    hands: state.hands,
    activeHandIndex: state.activeHandIndex,
    isGameOver: state.isGameOver,
    serverSeedHash: state.serverSeedHash,
    serverSeed: state.isGameOver ? state.serverSeed : undefined,
    clientSeed: state.clientSeed,
  };
}

export default router;
