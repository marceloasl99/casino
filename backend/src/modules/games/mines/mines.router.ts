import { Router, Response } from 'express';
import { Prisma } from '@prisma/client';
import { MinesEngine, MinesState } from './mines.engine';
import { requireAuth, AuthenticatedRequest } from '../../auth/auth.middleware';
import { WalletService } from '../../wallet/wallet.service';
import { BankService, BankLimitError } from '../../bank/bank.service';
import prisma from '../../../utils/db';
import { publishRoundByUserId } from '../../../utils/liveFeed';

const router = Router();
function asState(value: Prisma.JsonValue | null | undefined) {
  return (value as unknown as MinesState | null) ?? null;
}

function sanitizeForClient(state: MinesState) {
  return {
    sessionId: state.sessionId,
    variant: state.variant,
    mode: state.mode,
    betCents: state.betCents,
    mineCount: state.mineCount,
    revealedTiles: state.revealedTiles,
    hitMineTile: state.hitMineTile,
    currentMultiplier: state.currentMultiplier,
    nextMultiplier: state.nextMultiplier,
    payoutCents: state.payoutCents,
    status: state.status,
    isGameOver: state.isGameOver,
    serverSeedHash: state.serverSeedHash,
    clientSeed: state.clientSeed,
    rngVersion: state.rngVersion,
    // Strictly hide minePositions and serverSeed until the round ends!
    minePositions: state.isGameOver ? state.minePositions : undefined,
    serverSeed: state.isGameOver ? state.serverSeed : undefined,
  };
}

function serialize(state: MinesState): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(state));
}

router.post('/start', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.userId;
    const { variant = 'sentinel', betCents, mineCount = 3, clientSeed, requestId, mode } = req.body;
    const normalizedMode: 'DEMO' | 'REAL' = mode === 'REAL' ? 'REAL' : 'DEMO';
    const betAmount = Number(betCents);
    const parsedMines = Number(mineCount);
    if (!Number.isSafeInteger(betAmount) || betAmount <= 0 || betAmount > 100_000_000) {
      return res.status(400).json({ error: 'Valor de aposta inválido.' });
    }
    if (!Number.isInteger(parsedMines) || parsedMines < 1 || parsedMines > 24) {
      return res.status(400).json({ error: 'Escolha entre 1 e 24 minas.' });
    }
    if (requestId !== undefined && (typeof requestId !== 'string' || !/^[0-9a-f]{32}$/.test(requestId))) {
      return res.status(400).json({ error: 'Identificador de aposta inválido.' });
    }

    const outcome = await prisma.$transaction(async (tx) => {
      await WalletService.lockWallet(tx, userId);
      if (requestId) {
        const previous = await tx.gameSession.findFirst({
          where: { id: requestId, userId, gameType: 'MINES', mode: normalizedMode },
        });
        const state = asState(previous?.state);
        if (state) return { state, conflict: false };
      }

      const existing = await tx.gameSession.findFirst({
        where: { userId, gameType: 'MINES', mode: normalizedMode, status: 'ACTIVE', state: { not: Prisma.DbNull } },
      });
      const active = asState(existing?.state);
      if (active) return { state: active, conflict: true };

      const session = await tx.gameSession.create({
        data: { id: requestId, userId, gameType: 'MINES', variant: String(variant), mode: normalizedMode, status: 'ACTIVE' },
      });
      const state = MinesEngine.startRound({
        sessionId: session.id,
        variant: session.variant,
        mode: normalizedMode,
        betCents: betAmount,
        mineCount: parsedMines,
        clientSeed: typeof clientSeed === 'string' ? clientSeed.trim().slice(0, 64) || undefined : undefined,
      });
      await WalletService.deductStake(tx, userId, normalizedMode, BigInt(betAmount), session.id);
      // Saldo real: a banca reserva o prêmio da primeira casa. Cada casa seguinte amplia a reserva antes de abrir.
      if (normalizedMode === 'REAL') {
        await BankService.reserve(tx, session.id, BigInt(Math.max(0, Math.floor(betAmount * state.nextMultiplier) - betAmount)), state.nextMultiplier - 1);
      }
      await tx.gameSession.update({ where: { id: session.id }, data: { state: serialize(state) } });
      return { state, conflict: false };
    });

    if (outcome.conflict) {
      return res.status(409).json({ error: 'Você já tem uma rodada de Mines em andamento.', activeSession: sanitizeForClient(outcome.state) });
    }
    return res.json({ session: sanitizeForClient(outcome.state) });
  } catch (err: any) {
    if (err instanceof BankLimitError) return res.status(err.status).json({ error: err.message, code: err.code, maxBetCents: err.maxBetCents });
    return res.status(400).json({ error: err.message });
  }
});

async function play(req: AuthenticatedRequest, res: Response) {
  try {
    const userId = req.user!.userId;
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined;
    const normalizedMode: 'DEMO' | 'REAL' = req.body?.mode === 'REAL' ? 'REAL' : 'DEMO';
    const { state, round } = await prisma.$transaction(async (tx) => {
      await WalletService.lockWallet(tx, userId);
      const session = await tx.gameSession.findFirst({
        where: {
          userId,
          gameType: 'MINES',
          ...(sessionId ? { id: sessionId } : { mode: normalizedMode, status: 'ACTIVE' }),
          state: { not: Prisma.DbNull },
        },
      });
      const state = asState(session?.state);
      if (!state) throw new Error('Rodada de Mines não encontrada.');
      if (state.mode === 'REAL' && process.env.NANO_NETWORK === 'dev') throw new Error('Rodada real indisponível no ambiente DEV.');
      if (state.isGameOver) return { state };

      if (req.path === '/reveal') {
        const tileIndex = Number(req.body?.tileIndex);
        if (state.revealedTiles.includes(tileIndex)) return { state };
        if (state.mode === 'REAL') {
          // Antes de abrir: o prêmio da próxima casa precisa caber na banca. Se não couber, a rodada para de
          // crescer e o jogador retira o que já acumulou (que está reservado). As minas não mudam de lugar.
          try {
            await BankService.reserve(tx, state.sessionId, BigInt(Math.max(0, Math.floor(state.betCents * state.nextMultiplier) - state.betCents)));
          } catch (error) {
            if (!(error instanceof BankLimitError)) throw error;
            throw new BankLimitError(`Esta rodada chegou ao prêmio máximo da mesa no momento. Retire para receber ${(state.payoutCents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} MXC.`);
          }
        }
        MinesEngine.revealTile(state, tileIndex);
      } else {
        MinesEngine.cashout(state);
      }
      await tx.gameSession.update({
        where: { id: state.sessionId },
        data: { state: serialize(state), status: state.isGameOver ? 'COMPLETED' : 'ACTIVE' },
      });
      if (!state.isGameOver) return { state };
      if (state.mode === 'REAL') await BankService.settle(tx, state.sessionId, BigInt(state.betCents), BigInt(state.payoutCents));
      await WalletService.creditWin(tx, userId, state.mode, BigInt(state.payoutCents), state.sessionId);
      const round = await tx.gameRound.create({
        data: {
          sessionId: state.sessionId,
          roundData: serialize(state),
          betAmount: BigInt(state.betCents),
          winAmount: BigInt(state.payoutCents),
          serverSeed: state.serverSeed,
          clientSeed: state.clientSeed,
        },
      });
      return { state, round };
    });
    if (round) {
      void publishRoundByUserId({
        id: round.id, userId, gameType: 'MINES', variant: state.variant, mode: state.mode,
        betCents: state.betCents, winCents: state.payoutCents, createdAt: round.createdAt,
      }).catch(console.error);
    }
    return res.json({ session: sanitizeForClient(state) });
  } catch (err: any) {
    if (err instanceof BankLimitError) return res.status(err.status).json({ error: err.message, code: err.code, maxBetCents: err.maxBetCents });
    return res.status(400).json({ error: err.message });
  }
}

router.post('/reveal', requireAuth, play);
router.post('/cashout', requireAuth, play);

router.get('/current', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = typeof req.query.sessionId === 'string' ? req.query.sessionId : undefined;
    const normalizedMode: 'DEMO' | 'REAL' = req.query.mode === 'REAL' ? 'REAL' : 'DEMO';
    const found = await prisma.gameSession.findFirst({
      where: {
        userId: req.user!.userId,
        gameType: 'MINES',
        ...(id ? { id } : { mode: normalizedMode, status: 'ACTIVE' }),
        state: { not: Prisma.DbNull },
      },
    });
    const state = asState(found?.state);
    return res.json({ session: state ? sanitizeForClient(state) : null });
  } catch {
    return res.status(503).json({ error: 'Não foi possível consultar a rodada.' });
  }
});

export default router;
