import { Router, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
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
 * Estatísticas pessoais do jogador, agregadas no banco: totais, quebra por jogo e resultado diário dos últimos 30 dias.
 * `mode=DEMO|REAL` restringe a um saldo; sem o parâmetro, soma os dois.
 */
router.get('/stats/me', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.userId;
    const mode = req.query.mode === 'DEMO' || req.query.mode === 'REAL' ? req.query.mode : null;
    const byMode = mode ? Prisma.sql`AND s."mode" = ${mode}` : Prisma.empty;

    const [games, daily] = await Promise.all([
      prisma.$queryRaw<{ gameType: string; rounds: number; wins: number; wagered: bigint; won: bigint; biggest: bigint; best: number | null }[]>`
        SELECT s."gameType",
               COUNT(*)::int AS rounds,
               COUNT(*) FILTER (WHERE r."winAmount" > 0)::int AS wins,
               COALESCE(SUM(r."betAmount"), 0)::bigint AS wagered,
               COALESCE(SUM(r."winAmount"), 0)::bigint AS won,
               COALESCE(MAX(r."winAmount"), 0)::bigint AS biggest,
               MAX(CASE WHEN r."betAmount" > 0 THEN r."winAmount"::float8 / r."betAmount" END) AS best
        FROM "GameRound" r JOIN "GameSession" s ON s."id" = r."sessionId"
        WHERE s."userId" = ${userId} ${byMode}
        GROUP BY s."gameType"
        ORDER BY rounds DESC`,
      prisma.$queryRaw<{ day: Date; rounds: number; net: bigint }[]>`
        SELECT date_trunc('day', r."createdAt") AS day,
               COUNT(*)::int AS rounds,
               COALESCE(SUM(r."winAmount" - r."betAmount"), 0)::bigint AS net
        FROM "GameRound" r JOIN "GameSession" s ON s."id" = r."sessionId"
        WHERE s."userId" = ${userId} ${byMode} AND r."createdAt" >= NOW() - INTERVAL '30 days'
        GROUP BY 1
        ORDER BY 1`,
    ]);

    const totalRounds = games.reduce((sum, game) => sum + game.rounds, 0);
    const wins = games.reduce((sum, game) => sum + game.wins, 0);
    const totalWageredCents = games.reduce((sum, game) => sum + Number(game.wagered), 0);
    const totalWonCents = games.reduce((sum, game) => sum + Number(game.won), 0);

    return res.json({
      stats: {
        totalRounds,
        wins,
        winRatePercent: totalRounds > 0 ? parseFloat(((wins / totalRounds) * 100).toFixed(1)) : 0,
        totalWageredCents,
        totalWonCents,
        netProfitCents: totalWonCents - totalWageredCents,
        biggestWinCents: games.reduce((max, game) => Math.max(max, Number(game.biggest)), 0),
        biggestMultiplier: parseFloat(games.reduce((max, game) => Math.max(max, game.best ?? 0), 0).toFixed(2)),
        favoriteGame: games[0]?.gameType ?? 'BLACKJACK',
      },
      byGame: games.map((game) => ({
        gameType: game.gameType,
        rounds: game.rounds,
        wins: game.wins,
        wageredCents: Number(game.wagered),
        wonCents: Number(game.won),
      })),
      daily: daily.map((row) => ({ day: row.day.toISOString().slice(0, 10), rounds: row.rounds, netCents: Number(row.net) })),
    });
  } catch (err: any) {
    return res.status(500).json({ error: 'Não foi possível calcular as estatísticas.' });
  }
});

/**
 * Ranking público por período: maiores prêmios, maiores multiplicadores e quem mais jogou.
 * Resposta guardada por 30 s para cada combinação de período e modo.
 */
const PERIODS: Record<string, number> = { '24h': 1, '7d': 7, '30d': 30 };
const leaderboardCache = new Map<string, { at: number; data: unknown }>();
router.get('/leaderboard', async (req: Request, res: Response) => {
  try {
    const period = typeof req.query.period === 'string' && Object.hasOwn(PERIODS, req.query.period) ? req.query.period : '7d';
    const mode = req.query.mode === 'REAL' ? 'REAL' : 'DEMO';
    const key = `${period}:${mode}`;
    const cached = leaderboardCache.get(key);
    if (cached && Date.now() - cached.at < 30000) return res.json(cached.data);

    const since = new Date(Date.now() - PERIODS[period] * 86400000);
    type Row = { id: string; username: string; gameType: string; variant: string; betAmount: bigint; winAmount: bigint; createdAt: Date };
    const entry = (row: Row) => ({
      id: row.id,
      username: row.username,
      gameType: row.gameType,
      variant: row.variant,
      betCents: Number(row.betAmount),
      winCents: Number(row.winAmount),
      multiplier: Number(row.betAmount) > 0 ? parseFloat((Number(row.winAmount) / Number(row.betAmount)).toFixed(2)) : 0,
      createdAt: row.createdAt,
    });

    const [topWins, topMultipliers, mostActive] = await Promise.all([
      prisma.$queryRaw<Row[]>`
        SELECT r."id", u."username", s."gameType", s."variant", r."betAmount", r."winAmount", r."createdAt"
        FROM "GameRound" r JOIN "GameSession" s ON s."id" = r."sessionId" JOIN "User" u ON u."id" = s."userId"
        WHERE r."createdAt" >= ${since} AND s."mode" = ${mode} AND r."winAmount" > 0
        ORDER BY r."winAmount" DESC, r."createdAt" DESC
        LIMIT 10`,
      prisma.$queryRaw<Row[]>`
        SELECT r."id", u."username", s."gameType", s."variant", r."betAmount", r."winAmount", r."createdAt"
        FROM "GameRound" r JOIN "GameSession" s ON s."id" = r."sessionId" JOIN "User" u ON u."id" = s."userId"
        WHERE r."createdAt" >= ${since} AND s."mode" = ${mode} AND r."betAmount" >= 100 AND r."winAmount" > r."betAmount"
        ORDER BY (r."winAmount"::float8 / r."betAmount") DESC, r."winAmount" DESC
        LIMIT 10`,
      prisma.$queryRaw<{ username: string; rounds: number; wagered: bigint }[]>`
        SELECT u."username", COUNT(*)::int AS rounds, COALESCE(SUM(r."betAmount"), 0)::bigint AS wagered
        FROM "GameRound" r JOIN "GameSession" s ON s."id" = r."sessionId" JOIN "User" u ON u."id" = s."userId"
        WHERE r."createdAt" >= ${since} AND s."mode" = ${mode}
        GROUP BY u."username"
        ORDER BY rounds DESC, wagered DESC
        LIMIT 10`,
    ]);

    const data = {
      period,
      mode,
      topWins: topWins.map(entry),
      topMultipliers: topMultipliers.map(entry),
      mostActive: mostActive.map((row) => ({ username: row.username, rounds: row.rounds, wageredCents: Number(row.wagered) })),
    };
    leaderboardCache.set(key, { at: Date.now(), data });
    return res.json(data);
  } catch (err: any) {
    return res.status(500).json({ error: 'Ranking indisponível.' });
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
    const wrMatch = /^crash-wr-(\d{1,5})-(\d{1,5})$/.exec(String(rngVersion));
    const cap = wrMatch ? Number(wrMatch[2]) : capMatch ? Number(capMatch[1]) : 10000;
    const winRatePct = wrMatch ? Number(wrMatch[1]) / 100 : 97;
    const crashPoint = rngVersion === 'crash-hmac-v1' || (capMatch && cap >= 2 && cap <= 10000) || (wrMatch && cap >= 2 && cap <= 10000)
      ? CrashEngine.generateCrashPoint(cleanServerSeed, cleanClientSeed, cap, winRatePct) : undefined;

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

const GAME_TYPES = new Set(['BLACKJACK', 'ROULETTE', 'SLOTS', 'MINES', 'CRASH', 'PLINKO']);

/**
 * User game round history
 */
router.get('/history', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit), 10) || 30));
    const mode = req.query.mode === 'DEMO' || req.query.mode === 'REAL' ? req.query.mode : undefined;
    // Só nomes de jogo conhecidos filtram; vazio ou desconhecido significa "todos".
    const requestedGame = typeof req.query.game === 'string' ? req.query.game.toUpperCase() : '';
    const gameType = GAME_TYPES.has(requestedGame) ? requestedGame : undefined;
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
