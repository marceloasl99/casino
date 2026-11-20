import { Router, Response } from 'express';
import { SlotsEngine, SlotMachineType, SLOT_CONFIGS } from './slots.engine';
import { JackpotService, prizeFor } from './jackpot.service';
import { requireAuth, AuthenticatedRequest } from '../../auth/auth.middleware';
import { WalletService } from '../../wallet/wallet.service';
import { BankService, BankLimitError } from '../../bank/bank.service';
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
 * Prêmio do jackpot progressivo em jogo. Só o valor que o vencedor recebe é público.
 */
router.get('/jackpot', async (req, res: Response) => {
  try {
    const mode = req.query.mode === 'REAL' ? 'REAL' : 'DEMO';
    const info = await JackpotService.getPublicInfo(mode);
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

    // Saldo real: a banca reserva o maior prêmio do giro antes de aceitá-lo. Em giro pago, a parcela do
    // jackpot sai da aposta para o pote, então também entra na conta do que a rodada pode custar.
    const real = normalizedMode === 'REAL';
    const maxWinCents = SlotsEngine.maxWinCents(machine as SlotMachineType, effectiveBetAmount);
    const realContribution = real && !usedFreeSpin ? JackpotService.contributionFor(effectiveBetAmount) : 0;
    const exposureCents = Math.max(0, maxWinCents + realContribution - (usedFreeSpin ? 0 : effectiveBetAmount));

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
      if (real) {
        try {
          await BankService.reserve(tx, created.id, BigInt(exposureCents), usedFreeSpin ? undefined : exposureCents / effectiveBetAmount);
        } catch (error) {
          if (usedFreeSpin && error instanceof BankLimitError) {
            throw new BankLimitError('A mesa está sem limite para pagar prêmios neste momento. Suas rodadas grátis continuam guardadas: tente de novo daqui a pouco.');
          }
          throw error;
        }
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
    // DEMO: o pote vive no Redis. REAL: o pote vive na banca e é atualizado na transação que fecha o giro.
    let jackpotContribution = 0;
    let currentJackpotPot = 0;
    if (real) {
      jackpotContribution = realContribution;
    } else if (!usedFreeSpin) {
      const contrib = await JackpotService.contribute(normalizedMode, effectiveBetAmount);
      jackpotContribution = contrib.contributionCents;
      currentJackpotPot = contrib.newPotCents;
    } else {
      currentJackpotPot = await JackpotService.getPot(normalizedMode);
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

    if (isJackpotWin && !real) {
      const claim = await JackpotService.claimJackpot(normalizedMode);
      jackpotWinDetails = {
        totalPotCents: claim.totalPotCents,
        playerPrizeCents: claim.playerPrizeCents,
        casinoShareCents: claim.casinoShareCents,
      };
      // Soma o prêmio do jackpot ao retorno do giro
      spinResult.totalWinCents += claim.playerPrizeCents;
      currentJackpotPot = claim.newPotCents;
    }

    // Credit win and persist round
    const createdRound = await prisma.$transaction(async (tx) => {
      if (real) {
        // O prêmio comum sai do saldo de prêmios; o do jackpot sai do pote, que só tem contribuições de giros.
        const closed = await BankService.settle(
          tx, session.id, BigInt(usedFreeSpin ? 0 : effectiveBetAmount), BigInt(spinResult.totalWinCents),
          usedFreeSpin ? undefined : { contribution: BigInt(realContribution), hit: isJackpotWin },
        );
        currentJackpotPot = Number(closed.jackpotPot);
        if (isJackpotWin) {
          const playerPrizeCents = Number(closed.jackpotPrize);
          jackpotWinDetails = {
            totalPotCents: Number(closed.potBefore),
            playerPrizeCents,
            casinoShareCents: Number(closed.potBefore) - playerPrizeCents,
          };
          spinResult.totalWinCents += playerPrizeCents;
        }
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

    if (real) {
      await JackpotService.setPot('REAL', currentJackpotPot);
      if (jackpotWinDetails) JackpotService.announceWin('REAL', jackpotWinDetails.playerPrizeCents, currentJackpotPot);
    }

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
      // Para o jogador: se acertou, quanto recebeu, e o prêmio que fica em jogo. O pote interno,
      // a contribuição do giro e a parcela da casa ficam só no registro de auditoria da rodada.
      jackpot: jackpotWinDetails
        ? { isHit: true, playerPrizeCents: jackpotWinDetails.playerPrizeCents, jackpotCents: prizeFor(currentJackpotPot) }
        : { isHit: false, jackpotCents: prizeFor(currentJackpotPot) },
    });
  } catch (err: any) {
    if (err instanceof BankLimitError) return res.status(err.status).json({ error: err.message, code: err.code, maxBetCents: err.maxBetCents });
    return res.status(400).json({ error: err.message });
  }
});

export default router;
