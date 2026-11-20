import { Router, Response } from 'express';
import { SlotsEngine, SlotMachineType, SLOT_CONFIGS } from './slots.engine';
import { JackpotService } from './jackpot.service';
import { requireAuth, AuthenticatedRequest } from '../../auth/auth.middleware';
import { WalletService } from '../../wallet/wallet.service';
import prisma from '../../../utils/db';
import redis from '../../../utils/redis';
import { publishRoundByUserId } from '../../../utils/liveFeed';

const router = Router();

interface FreeSpinState {
  remaining: number;
  betCents: number;
}

const memoryFreeSpins = new Map<string, FreeSpinState>();

async function getFreeSpins(userId: string, machine: string, mode: string): Promise<FreeSpinState> {
  const key = `freespins:${userId}:${machine}:${mode}`;
  if (redis.status === 'ready') {
    try {
      const raw = await redis.get(key);
      if (raw) return JSON.parse(raw);
      return { remaining: 0, betCents: 0 };
    } catch {
      // Fallback
    }
  }
  return memoryFreeSpins.get(key) || { remaining: 0, betCents: 0 };
}

async function setFreeSpins(
  userId: string,
  machine: string,
  mode: string,
  state: FreeSpinState
): Promise<void> {
  const key = `freespins:${userId}:${machine}:${mode}`;
  if (state.remaining <= 0) {
    memoryFreeSpins.delete(key);
    if (redis.status === 'ready') {
      try {
        await redis.del(key);
      } catch {
        // Ignore
      }
    }
    return;
  }

  memoryFreeSpins.set(key, state);
  if (redis.status === 'ready') {
    try {
      await redis.set(key, JSON.stringify(state), 'EX', 60 * 60 * 24 * 7);
    } catch {
      // Ignore
    }
  }
}

/**
 * Return machines metadata & payouts
 */
router.get('/configs', (req, res: Response) => {
  return res.json({ configs: SLOT_CONFIGS });
});

/**
 * Return current progressive jackpot info
 */
router.get('/jackpot', async (req, res: Response) => {
  try {
    const mode = req.query.mode === 'REAL' ? 'REAL' : 'DEMO';
    const info = await JackpotService.getJackpotInfo(mode);
    return res.json(info);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

/**
 * Return server-side free spins state for a machine & mode
 */
router.get('/state', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.userId;
    const machine = String(req.query.machine || 'oracle');
    const mode = req.query.mode === 'REAL' ? 'REAL' : 'DEMO';
    const state = await getFreeSpins(userId, machine, mode);
    return res.json({
      freeSpinsRemaining: state.remaining,
      freeSpinBetCents: state.betCents,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

/**
 * Spin a slot machine
 */
router.post('/spin', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.userId;
    const { machine = 'red_pill', betCents, mode = 'DEMO', clientSeed } = req.body;

    if (!SLOT_CONFIGS[machine as SlotMachineType]) {
      return res.status(400).json({ error: `Invalid slot machine type: ${machine}` });
    }

    const normalizedMode = mode === 'REAL' ? 'REAL' : 'DEMO';
    const currentFreeSpins = await getFreeSpins(userId, machine, normalizedMode);
    const usedFreeSpin = currentFreeSpins.remaining > 0;

    const requestedBet = Math.round(Number(betCents));
    const effectiveBetAmount = usedFreeSpin ? currentFreeSpins.betCents : requestedBet;

    if (!Number.isFinite(effectiveBetAmount) || effectiveBetAmount <= 0) {
      return res.status(400).json({ error: 'Bet amount must be strictly positive' });
    }

    // Atomically create session and deduct stake (if not using a server-side free spin)
    const session = await prisma.$transaction(async (tx) => {
      const created = await tx.gameSession.create({
        data: {
          userId,
          gameType: 'SLOTS',
          variant: machine,
          mode: normalizedMode,
          status: 'ACTIVE',
        },
      });

      if (!usedFreeSpin) {
        await WalletService.deductStake(
          tx,
          userId,
          normalizedMode,
          BigInt(effectiveBetAmount),
          created.id
        );
      }

      return created;
    });

    // Execute cryptographic spin
    const spinResult = SlotsEngine.spin(machine as SlotMachineType, effectiveBetAmount);

    // Update server-side free spins count
    let updatedRemaining = usedFreeSpin ? currentFreeSpins.remaining - 1 : 0;
    const lockedBetCents = usedFreeSpin ? currentFreeSpins.betCents : effectiveBetAmount;
    if (spinResult.freeSpinsWon && spinResult.freeSpinsWon > 0) {
      updatedRemaining += spinResult.freeSpinsWon;
    }

    await setFreeSpins(userId, machine, normalizedMode, {
      remaining: updatedRemaining,
      betCents: updatedRemaining > 0 ? lockedBetCents : 0,
    });

    const recordedBetCents = usedFreeSpin ? 0 : effectiveBetAmount;

    // Accumulate percentage to progressive jackpot (if not using a server-side free spin)
    let jackpotContribution = 0;
    let currentJackpotPot = 0;
    if (!usedFreeSpin) {
      const contrib = await JackpotService.contribute(normalizedMode, effectiveBetAmount);
      jackpotContribution = contrib.contributionCents;
      currentJackpotPot = contrib.newPotCents;
    } else {
      currentJackpotPot = await JackpotService.getJackpot(normalizedMode);
    }

    // Check progressive jackpot hit (very low probability: 1 in 10,000)
    const isJackpotWin =
      !usedFreeSpin &&
      JackpotService.checkJackpotHit(typeof clientSeed === 'string' ? clientSeed : undefined, normalizedMode);

    let jackpotWinDetails: {
      totalPotCents: number;
      playerPrizeCents: number;
      casinoShareCents: number;
    } | null = null;

    if (isJackpotWin) {
      const claim = await JackpotService.claimJackpot(normalizedMode);
      jackpotWinDetails = {
        totalPotCents: claim.totalPotCents,
        playerPrizeCents: claim.playerPrizeCents,
        casinoShareCents: claim.casinoShareCents,
      };
      // Credit 70% jackpot prize to player win total
      spinResult.totalWinCents += claim.playerPrizeCents;
      currentJackpotPot = claim.newPotCents;
    }

    // Credit win and persist round
    const createdRound = await prisma.$transaction(async (tx) => {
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
          roundData: {
            ...spinResult,
            usedFreeSpin,
            jackpot: jackpotWinDetails
              ? { isHit: true, ...jackpotWinDetails }
              : { isHit: false, contributionCents: jackpotContribution, currentPotCents: currentJackpotPot },
          } as any,
          betAmount: BigInt(recordedBetCents),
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
      gameType: 'SLOTS',
      variant: machine,
      mode: normalizedMode,
      betCents: recordedBetCents,
      winCents: spinResult.totalWinCents,
      createdAt: createdRound.createdAt,
    });

    return res.json({
      sessionId: session.id,
      machine,
      mode: normalizedMode,
      usedFreeSpin,
      freeSpinsRemaining: updatedRemaining,
      freeSpinBetCents: updatedRemaining > 0 ? lockedBetCents : 0,
      spinResult,
      jackpot: jackpotWinDetails
        ? {
            isHit: true,
            totalPotCents: jackpotWinDetails.totalPotCents,
            playerPrizeCents: jackpotWinDetails.playerPrizeCents,
            casinoShareCents: jackpotWinDetails.casinoShareCents,
            currentPotCents: currentJackpotPot,
          }
        : {
            isHit: false,
            currentPotCents: currentJackpotPot,
            contributionCents: jackpotContribution,
          },
    });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

export default router;
