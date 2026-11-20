import { Router, Response } from 'express';
import { Prisma } from '@prisma/client';
import { CrashEngine, CrashState } from './crash.engine';
import { gameOdds } from '../../../config/gameOdds';
import { requireAuth, AuthenticatedRequest } from '../../auth/auth.middleware';
import { WalletService } from '../../wallet/wallet.service';
import { BankService, BankLimitError } from '../../bank/bank.service';
import prisma from '../../../utils/db';
import { publishRoundByUserId } from '../../../utils/liveFeed';

const router = Router();

function asState(value: Prisma.JsonValue | null | undefined) {
  return (value as unknown as CrashState | null) ?? null;
}

function serialize(state: CrashState): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(state));
}

function sanitizeForClient(state: CrashState) {
  return {
    sessionId: state.sessionId,
    variant: state.variant,
    mode: state.mode,
    betCents: state.betCents,
    autoCashoutMultiplier: state.autoCashoutMultiplier,
    cashoutCapped: state.cashoutCapped,
    cashedOutMultiplier: state.cashedOutMultiplier,
    payoutCents: state.payoutCents,
    status: state.status,
    isGameOver: state.isGameOver,
    serverSeedHash: state.serverSeedHash,
    startTime: state.startTime,
    serverSeed: state.isGameOver ? state.serverSeed : undefined,
    crashPoint: state.isGameOver ? state.crashPoint : undefined,
    clientSeed: state.clientSeed,
  };
}

router.post('/start', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.userId;
    const { variant = 'bullet_time', betCents, autoCashoutMultiplier, clientSeed, mode } = req.body;
    const normalizedMode: 'DEMO' | 'REAL' = mode === 'REAL' ? 'REAL' : 'DEMO';
    const bet = Number(betCents);
    const auto = autoCashoutMultiplier === undefined ? undefined : Number(autoCashoutMultiplier);
    if (!Number.isSafeInteger(bet) || bet <= 0 || bet > 100_000_000) {
      return res.status(400).json({ error: 'Valor de aposta inválido.' });
    }
    if (auto !== undefined && (!Number.isFinite(auto) || auto < 1.01 || auto > 10000)) {
      return res.status(400).json({ error: 'Escolha um multiplicador automático entre 1,01 e 10.000.' });
    }

    const outcome = await prisma.$transaction(async (tx) => {
      await WalletService.lockWallet(tx, userId);
      const existing = await tx.gameSession.findFirst({
        where: { userId, gameType: 'CRASH', mode: normalizedMode, status: 'ACTIVE', state: { not: Prisma.DbNull } },
      });
      const active = asState(existing?.state);
      if (active) return { state: active, conflict: true };

      const session = await tx.gameSession.create({
        data: { userId, gameType: 'CRASH', variant: String(variant), mode: normalizedMode, status: 'ACTIVE' },
      });
      await WalletService.deductStake(tx, userId, normalizedMode, BigInt(bet), session.id);
      let target = auto === undefined ? undefined : Math.round(auto * 100) / 100;
      let cashoutCapped = false;
      if (normalizedMode === 'REAL') {
        // Saldo real: a rodada só pode crescer até o multiplicador que a banca consegue pagar agora.
        // Esse teto vira a retirada automática da rodada. O ponto de queda é sorteado depois, do mesmo jeito.
        const limit = await BankService.limit(tx);
        const affordable = Math.floor(((bet + Number(limit)) / bet) * 100) / 100;
        const wanted = target ?? gameOdds.crash;
        if (affordable < Math.min(wanted, 2)) throw BankService.limitError(limit, Math.min(wanted, 2) - 1);
        if (affordable < wanted) {
          target = affordable;
          cashoutCapped = true;
        }
        const top = target ?? gameOdds.crash;
        await BankService.reserve(tx, session.id, BigInt(Math.max(0, Math.floor(bet * Math.round(top * 100) / 100) - bet)), top - 1);
      }
      const state = CrashEngine.startRound({
        sessionId: session.id,
        variant: session.variant,
        mode: normalizedMode,
        betCents: bet,
        autoCashoutMultiplier: target,
        clientSeed: typeof clientSeed === 'string' ? clientSeed.trim().slice(0, 64) || undefined : undefined,
      });
      if (cashoutCapped) state.cashoutCapped = true;
      await tx.gameSession.update({ where: { id: session.id }, data: { state: serialize(state), resolveAt: CrashEngine.resolveAt(state) } });
      return { state, conflict: false };
    });
    return res.status(outcome.conflict ? 409 : 200).json({
      ...(outcome.conflict ? { error: 'Você já tem uma rodada de Crash em andamento.' } : {}),
      session: sanitizeForClient(outcome.state), serverTime: Date.now(),
    });
  } catch (err: any) {
    if (err instanceof BankLimitError) return res.status(err.status).json({ error: err.message, code: err.code, maxBetCents: err.maxBetCents });
    return res.status(400).json({ error: err.message });
  }
});

async function advanceRound(userId: string, sessionId: string | undefined, withdraw: boolean, automatic = false) {
  const { state, round } = await prisma.$transaction(async (tx) => {
    await WalletService.lockWallet(tx, userId);
    const found = await tx.gameSession.findFirst({
      where: {
        userId, gameType: 'CRASH', state: { not: Prisma.DbNull },
        ...(sessionId ? { id: sessionId } : { status: 'ACTIVE' }),
      },
    });
    const state = asState(found?.state);
    if (!state || state.isGameOver) return { state };
    if (!automatic && state.mode === 'REAL' && process.env.NANO_NETWORK === 'dev') throw new Error('Rodada real indisponível no ambiente DEV.');
    CrashEngine.advance(state, Date.now(), withdraw);
    if (!state.isGameOver) return { state };

    if (state.mode === 'REAL') await BankService.settle(tx, state.sessionId, BigInt(state.betCents), BigInt(state.payoutCents));
    await WalletService.creditWin(tx, userId, state.mode, BigInt(state.payoutCents), state.sessionId);
    const round = await tx.gameRound.create({
      data: {
        sessionId: state.sessionId, roundData: serialize(state),
        betAmount: BigInt(state.betCents), winAmount: BigInt(state.payoutCents),
        serverSeed: state.serverSeed, clientSeed: state.clientSeed,
      },
    });
    await tx.gameSession.update({
      where: { id: state.sessionId },
      data: { status: 'COMPLETED', state: serialize(state), resolveAt: null },
    });
    return { state, round };
  });
  if (state && round) {
    void publishRoundByUserId({
      id: round.id, userId, gameType: 'CRASH', variant: state.variant, mode: state.mode,
      betCents: state.betCents, winCents: state.payoutCents, createdAt: round.createdAt,
    }).catch(console.error);
  }
  return state;
}

export async function settleDueCrashRounds() {
  const due = await prisma.gameSession.findMany({
    where: { gameType: 'CRASH', status: 'ACTIVE', resolveAt: { lte: new Date() } },
    orderBy: { resolveAt: 'asc' },
    take: 25,
    select: { id: true, userId: true },
  });
  for (const { id, userId } of due) {
    await advanceRound(userId, id, false, true).catch(console.error);
  }
}

async function syncRound(req: AuthenticatedRequest, res: Response) {
  try {
    const id = typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined;
    const state = await advanceRound(req.user!.userId, id, req.path === '/cashout');
    return res.json({ session: state ? sanitizeForClient(state) : null, serverTime: Date.now() });
  } catch {
    return res.status(503).json({ error: 'Não foi possível confirmar o estado da rodada.' });
  }
}

router.post('/cashout', requireAuth, syncRound);
router.post('/sync', requireAuth, syncRound);
router.post('/crash-out', requireAuth, syncRound);

router.get('/current', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = typeof req.query.sessionId === 'string' ? req.query.sessionId : undefined;
    const normalizedMode: 'DEMO' | 'REAL' = req.query.mode === 'REAL' ? 'REAL' : 'DEMO';
    const found = await prisma.gameSession.findFirst({
      where: {
        userId: req.user!.userId,
        gameType: 'CRASH',
        state: { not: Prisma.DbNull },
        ...(id ? { id } : { mode: normalizedMode }),
      },
      orderBy: { createdAt: 'desc' },
    });
    const state = asState(found?.state);
    return res.json({ session: state ? sanitizeForClient(state) : null, serverTime: Date.now() });
  } catch {
    return res.status(503).json({ error: 'Não foi possível consultar a rodada.' });
  }
});

/**
 * Recent crash multipliers history
 */
router.get('/history', async (req, res: Response) => {
  try {
    const rounds = await prisma.gameRound.findMany({
      where: {
        session: { gameType: 'CRASH' },
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true,
        roundData: true,
        winAmount: true,
        createdAt: true,
      },
    });

    const multipliers = rounds.map((r: any) => ({
      id: r.id,
      crashPoint: r.roundData?.crashPoint || 1.0,
      won: Number(r.winAmount) > 0,
      createdAt: r.createdAt,
    }));

    return res.json({ history: multipliers });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

export default router;
