import { Router, Request, Response } from 'express';
import blackjackRouter from './blackjack/blackjack.router';
import rouletteRouter from './roulette/roulette.router';
import slotsRouter from './slots/slots.router';
import minesRouter from './mines/mines.router';
import crashRouter from './crash/crash.router';
import plinkoRouter from './plinko/plinko.router';
import { requireAuth, AuthenticatedRequest } from '../auth/auth.middleware';
import prisma from '../../utils/db';
import { MinesEngine } from './mines/mines.engine';
import { CrashEngine } from './crash/crash.engine';
import { hashSeed, verifyProvablyFair } from '../../utils/rng';
import { getLiveFeed } from '../../utils/liveFeed';
import { getIO } from '../../utils/socket';
import { JackpotService, prizeFor } from './slots/jackpot.service';

import { realBettingEnabled } from '../nano/cashier';

const router = Router();

router.use((req, res, next) => {
  if (req.method === 'POST' && req.body?.mode === 'REAL' && !realBettingEnabled()) {
    return res.status(403).json({ error: 'Modo real indisponível durante a homologação.' });
  }
  return next();
});

router.use('/blackjack', blackjackRouter);
router.use('/roulette', rouletteRouter);
router.use('/slots', slotsRouter);
router.use('/mines', minesRouter);
router.use('/crash', crashRouter);
router.use('/plinko', plinkoRouter);

/**
 * Public Live Feed of recent casino rounds
 */
router.get('/live-feed', (req: Request, res: Response) => {
  const limit = parseInt(req.query.limit as string) || 20;
  return res.json({ feed: getLiveFeed(limit) });
});

/**
 * Public pulse of the house: connections, 24h volume and the biggest wins of the day.
 * Cached for 15s so the side panels of every visitor share one set of queries.
 */
let pulseCache: { at: number; data: unknown } | null = null;
router.get('/pulse', async (_req: Request, res: Response) => {
  try {
    if (pulseCache && Date.now() - pulseCache.at < 15000) return res.json(pulseCache.data);
    const since = new Date(Date.now() - 86400000);
    const [totals, top, jackpotDemo, jackpotReal] = await Promise.all([
      prisma.gameRound.aggregate({
        where: { createdAt: { gte: since } },
        _count: { _all: true },
        _sum: { betAmount: true, winAmount: true },
      }),
      prisma.gameRound.findMany({
        where: { createdAt: { gte: since }, winAmount: { gt: 0 } },
        orderBy: { winAmount: 'desc' },
        take: 5,
        select: {
          id: true, betAmount: true, winAmount: true, createdAt: true,
          session: { select: { gameType: true, variant: true, mode: true, user: { select: { username: true } } } },
        },
      }),
      JackpotService.getPot('DEMO'),
      JackpotService.getPot('REAL'),
    ]);
    const data = {
      online: getIO()?.engine.clientsCount ?? 0,
      rounds24h: totals._count._all,
      wageredCents24h: Number(totals._sum.betAmount ?? 0n),
      paidCents24h: Number(totals._sum.winAmount ?? 0n),
      jackpotCents: { DEMO: prizeFor(jackpotDemo), REAL: prizeFor(jackpotReal) },
      topWins: top.map((r) => ({
        id: r.id,
        username: r.session.user.username,
        gameType: r.session.gameType,
        variant: r.session.variant,
        mode: r.session.mode,
        betCents: Number(r.betAmount),
        winCents: Number(r.winAmount),
        createdAt: r.createdAt,
      })),
    };
    pulseCache = { at: Date.now(), data };
    return res.json(data);
  } catch (err: any) {
    return res.status(500).json({ error: 'Pulso indisponível.' });
  }
});

/**
 * Aggregated personal telemetry stats for authenticated user
 */
router.get('/stats/me', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.userId;
    const rounds = await prisma.gameRound.findMany({
      where: {
        session: { userId },
      },
      include: {
        session: {
          select: { gameType: true },
        },
      },
    });

    const totalRounds = rounds.length;
    let wins = 0;
    let totalWageredCents = 0;
    let totalWonCents = 0;
    let biggestWinCents = 0;
    let biggestMultiplier = 0;
    const gameCounts: Record<string, number> = {};

    for (const r of rounds) {
      const bet = Number(r.betAmount);
      const win = Number(r.winAmount);
      totalWageredCents += bet;
      totalWonCents += win;
      if (win > 0) wins++;
      if (win > biggestWinCents) biggestWinCents = win;
      if (bet > 0) {
        const mult = win / bet;
        if (mult > biggestMultiplier) biggestMultiplier = mult;
      }
      const gType = r.session?.gameType || 'UNKNOWN';
      gameCounts[gType] = (gameCounts[gType] || 0) + 1;
    }

    let favoriteGame = 'BLACKJACK';
    let maxCount = 0;
    for (const [game, count] of Object.entries(gameCounts)) {
      if (count > maxCount) {
        maxCount = count;
        favoriteGame = game;
      }
    }

    const winRatePercent =
      totalRounds > 0 ? parseFloat(((wins / totalRounds) * 100).toFixed(1)) : 0;

    return res.json({
      stats: {
        totalRounds,
        wins,
        winRatePercent,
        totalWageredCents,
        totalWonCents,
        netProfitCents: totalWonCents - totalWageredCents,
        biggestWinCents,
        biggestMultiplier: parseFloat(biggestMultiplier.toFixed(2)),
        favoriteGame,
      },
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

/**
 * Public Provably Fair Cryptographic Verifier
 */
router.post('/verify-fair', (req: Request, res: Response) => {
  try {
    const { serverSeed, clientSeed = 'matrix-default', nonce = 0, rngVersion, mineCount } = req.body;
    if (!serverSeed || typeof serverSeed !== 'string') {
      return res.status(400).json({ error: 'serverSeed is required' });
    }
    const cleanServerSeed = serverSeed.trim();
    const cleanClientSeed = String(clientSeed || 'matrix-default').trim();
    const cleanNonce = Number(nonce) || 0;

    const validMineCount = Number.isInteger(mineCount) && mineCount >= 1 && mineCount <= 24;
    const minePositions = rngVersion === 'mines-hmac-shuffle-v1' && validMineCount
      ? MinesEngine.generateMinePositions(cleanServerSeed, cleanClientSeed, mineCount) : undefined;
    const capMatch = /^crash-cap-v1-(\d{1,5})$/.exec(String(rngVersion));
    const cap = capMatch ? Number(capMatch[1]) : 10000;
    const crashPoint = rngVersion === 'crash-hmac-v1' || (capMatch && cap >= 2 && cap <= 10000)
      ? CrashEngine.generateCrashPoint(cleanServerSeed, cleanClientSeed, cap) : undefined;

    return res.json({
      minePositions,
      crashPoint,
      serverSeedHash: hashSeed(cleanServerSeed),
      hmacSha256: verifyProvablyFair(cleanServerSeed, cleanClientSeed, cleanNonce),
      verified: true,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

/**
 * O snapshot gravado da rodada guarda, para auditoria, o pote interno do jackpot, a contribuição do giro
 * e a parcela da casa. O jogador recebe só o que lhe diz respeito: se acertou e quanto ganhou.
 */
function playerRoundData(roundData: unknown): unknown {
  if (!roundData || typeof roundData !== 'object' || Array.isArray(roundData) || !('jackpot' in roundData)) return roundData;
  const jackpot = (roundData as { jackpot?: { isHit?: boolean; playerPrizeCents?: number } }).jackpot;
  return {
    ...roundData,
    jackpot: jackpot?.isHit ? { isHit: true, playerPrizeCents: jackpot.playerPrizeCents } : { isHit: false },
  };
}

/**
 * User game round history
 */
router.get('/history', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit), 10) || 30));
    const mode = req.query.mode === 'DEMO' || req.query.mode === 'REAL' ? req.query.mode : undefined;
    const gameType = typeof req.query.game === 'string' ? req.query.game : undefined;
    const days = req.query.days === '7' ? 7 : req.query.days === '30' ? 30 : undefined;
    const rounds = await prisma.gameRound.findMany({
      where: {
        session: {
          userId: req.user!.userId,
          mode,
          gameType,
        },
        createdAt: days ? { gte: new Date(Date.now() - days * 86400000) } : undefined,
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: {
        session: {
          select: {
            gameType: true,
            variant: true,
            mode: true,
          },
        },
      },
    });

    return res.json({
      rounds: rounds.map((r) => ({
        id: r.id,
        sessionId: r.sessionId,
        gameType: r.session.gameType,
        variant: r.session.variant,
        mode: r.session.mode,
        betAmount: Number(r.betAmount),
        winAmount: Number(r.winAmount),
        betFormatted: (Number(r.betAmount) / 100).toFixed(2),
        winFormatted: (Number(r.winAmount) / 100).toFixed(2),
        roundData: playerRoundData(r.roundData),
        serverSeed: r.serverSeed,
        serverSeedHash: hashSeed(r.serverSeed),
        clientSeed: r.clientSeed,
        createdAt: r.createdAt,
      })),
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

export default router;
