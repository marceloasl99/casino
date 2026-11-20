import { Prisma } from '@prisma/client';
import prisma from '../../utils/db';
import { getIO } from '../../utils/socket';
import { getLiveFeed } from '../../utils/liveFeed';
import { configuredNetwork } from '../nano/cashier';

export interface PlayerPresence {
  userId: string;
  username: string;
  connectedAt: Date;
  lastSeenAt: Date;
  game: string | null;
  variant: string | null;
  action: string | null;
  socketCount: number;
}

const presenceMap = new Map<string, PlayerPresence>();
const ONLINE_WINDOW_MS = 5 * 60_000;

const GAME_NAMES: Record<string, string> = {
  blackjack: 'Blackjack',
  roulette: 'Roleta',
  slots: 'Caça-níqueis',
  crash: 'Crash',
  plinko: 'Plinko',
  mines: 'Mines',
};

const formatMxc = (cents: bigint | number | string) => {
  const n = typeof cents === 'bigint' ? Number(cents) : Number(cents || 0);
  return (n / 100).toFixed(2);
};

const formatXnoFromCents = (cents: bigint | number | string) => {
  const n = typeof cents === 'bigint' ? Number(cents) : Number(cents || 0);
  return (n / 100_000).toFixed(4);
};

const formatRawXno = (raw: string | null | undefined) => {
  if (!raw || !/^\d+$/.test(raw)) return '0';
  const units = 10n ** 30n;
  const val = BigInt(raw);
  const frac = (val % units).toString().padStart(30, '0').slice(0, 6).replace(/0+$/, '');
  return `${val / units}${frac ? `.${frac}` : ''}`;
};

/** Registra atividade ou presença de um jogador (Socket.IO, requisição HTTP ou rodada). */
export function touchPlayerActivity(input: {
  userId: string;
  username: string;
  game?: string | null;
  variant?: string | null;
  action?: string | null;
  socketDelta?: number;
}) {
  const now = new Date();
  const existing = presenceMap.get(input.userId);
  const wasInactive = !existing || (existing.socketCount <= 0 && now.getTime() - existing.lastSeenAt.getTime() > ONLINE_WINDOW_MS);
  const socketCount = Math.max(0, (existing?.socketCount ?? 0) + (input.socketDelta ?? 0));

  const next: PlayerPresence = {
    userId: input.userId,
    username: input.username || existing?.username || 'jogador',
    connectedAt: wasInactive ? now : existing.connectedAt,
    lastSeenAt: now,
    game: input.game !== undefined ? input.game : (existing?.game ?? null),
    variant: input.variant !== undefined ? input.variant : (existing?.variant ?? null),
    action: input.action !== undefined ? input.action : (existing?.action ?? null),
    socketCount,
  };
  presenceMap.set(input.userId, next);
}

export async function activitySnapshot(now = new Date()) {
  // Sincroniza qualquer socket conectado que ainda não esteja no mapa (ex.: reconexão imediata)
  for (const socket of getIO()?.sockets.sockets.values() ?? []) {
    const user = socket.data.user;
    if (!user || !Number.isFinite(user.exp) || user.exp * 1000 <= now.getTime()) continue;
    const existing = presenceMap.get(user.userId);
    if (!existing || existing.socketCount <= 0) {
      touchPlayerActivity({
        userId: user.userId,
        username: user.username,
        game: socket.data.game ?? null,
        action: socket.data.game ? `Jogando ${GAME_NAMES[socket.data.game] || socket.data.game}` : 'Conectado no site',
        socketDelta: 1,
      });
    }
  }

  const day = new Date(now);
  day.setUTCHours(0, 0, 0, 0);
  const week = new Date(day);
  week.setUTCDate(week.getUTCDate() - (week.getUTCDay() + 6) % 7);
  const month = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1));
  const net = configuredNetwork() ?? 'live';

  const [windows, activeSessions, todayActiveUsers] = await Promise.all([
    prisma.$queryRaw<{ day: string; week: string; month: string }[]>`
      SELECT COALESCE(SUM(r."betAmount" - r."winAmount") FILTER (WHERE r."createdAt" >= ${day}), 0)::text AS day,
             COALESCE(SUM(r."betAmount" - r."winAmount") FILTER (WHERE r."createdAt" >= ${week}), 0)::text AS week,
             COALESCE(SUM(r."betAmount" - r."winAmount") FILTER (WHERE r."createdAt" >= ${month}), 0)::text AS month
      FROM "GameRound" r JOIN "GameSession" s ON s.id = r."sessionId"
      WHERE s.mode = 'REAL' AND r."createdAt" >= LEAST(${week}::timestamp, ${month}::timestamp)`,
    prisma.gameSession.findMany({
      where: { status: 'ACTIVE' },
      orderBy: { createdAt: 'desc' },
      select: { userId: true, gameType: true, variant: true, mode: true, createdAt: true, user: { select: { username: true } } },
    }),
    prisma.gameSession.findMany({
      where: { createdAt: { gte: day } },
      distinct: ['userId'],
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: { userId: true, createdAt: true, user: { select: { username: true } } },
    }),
  ]);

  const activeByUser = new Map<string, { gameType: string; variant: string; mode: string }>();
  for (const s of activeSessions) {
    if (!activeByUser.has(s.userId)) {
      activeByUser.set(s.userId, { gameType: s.gameType, variant: s.variant, mode: s.mode });
    }
  }

  const trackedMap = new Map<string, { id: string; username: string; since: Date; lastSeenAt: Date; isOnline: boolean; isSocketConnected: boolean; game: string | null; variant: string | null; action: string | null }>();

  for (const [userId, p] of presenceMap.entries()) {
    const recentHttp = now.getTime() - p.lastSeenAt.getTime() <= ONLINE_WINDOW_MS;
    const isOnline = p.socketCount > 0 || recentHttp;
    trackedMap.set(userId, {
      id: userId,
      username: p.username,
      since: p.connectedAt,
      lastSeenAt: p.lastSeenAt,
      isOnline,
      isSocketConnected: p.socketCount > 0,
      game: p.game,
      variant: p.variant,
      action: p.action,
    });
  }

  for (const s of activeSessions) {
    if (!trackedMap.has(s.userId)) {
      trackedMap.set(s.userId, {
        id: s.userId,
        username: s.user.username,
        since: s.createdAt,
        lastSeenAt: s.createdAt,
        isOnline: now.getTime() - s.createdAt.getTime() <= ONLINE_WINDOW_MS,
        isSocketConnected: false,
        game: s.gameType.toLowerCase(),
        variant: s.variant,
        action: `Rodada aberta em ${s.gameType}`,
      });
    }
  }

  for (const u of todayActiveUsers) {
    if (!trackedMap.has(u.userId)) {
      trackedMap.set(u.userId, {
        id: u.userId,
        username: u.user.username,
        since: u.createdAt,
        lastSeenAt: u.createdAt,
        isOnline: false,
        isSocketConnected: false,
        game: null,
        variant: null,
        action: 'Jogou hoje',
      });
    }
  }

  const playersList = Array.from(trackedMap.values());

  type QueryRow = {
    id: string;
    role: string;
    realBalance: string;
    demoBalance: string;
    sessionStakesReal: string;
    sessionWonReal: string;
    sessionRoundsReal: string;
    sessionStakesDemo: string;
    sessionWonDemo: string;
    totalStakesReal: string;
    totalWonReal: string;
    roundsReal: string;
    totalStakesDemo: string;
    totalWonDemo: string;
    roundsDemo: string;
    today: string;
    thisWeek: string;
    thisMonth: string;
    cashin: string;
    cashout: string;
    pending: string;
    lastGame: string | null;
    lastVariant: string | null;
    lastMode: string | null;
    lastStake: string | null;
    lastWin: string | null;
    lastRoundAt: Date | null;
  };

  const rows: QueryRow[] = playersList.length
    ? await prisma.$queryRaw<QueryRow[]>(Prisma.sql`
        WITH tracked(id, since) AS (
          VALUES ${Prisma.join(playersList.map((p) => Prisma.sql`(${p.id}::text, ${p.since}::timestamp)`))}
        )
        SELECT
          t.id,
          u.role::text AS role,
          COALESCE(wal."realBalance", 0)::text AS "realBalance",
          COALESCE(wal."demoBalance", 0)::text AS "demoBalance",
          sess.stakes_real::text AS "sessionStakesReal",
          sess.won_real::text AS "sessionWonReal",
          sess.rounds_real::text AS "sessionRoundsReal",
          sess.stakes_demo::text AS "sessionStakesDemo",
          sess.won_demo::text AS "sessionWonDemo",
          tot.stakes_real::text AS "totalStakesReal",
          tot.won_real::text AS "totalWonReal",
          tot.rounds_real::text AS "roundsReal",
          tot.stakes_demo::text AS "totalStakesDemo",
          tot.won_demo::text AS "totalWonDemo",
          tot.rounds_demo::text AS "roundsDemo",
          win.today::text AS today,
          win."thisWeek"::text AS "thisWeek",
          win."thisMonth"::text AS "thisMonth",
          dep.cashin::text AS cashin,
          wd.cashout::text AS cashout,
          wd.pending::text AS pending,
          last_r."gameType" AS "lastGame",
          last_r.variant AS "lastVariant",
          last_r.mode::text AS "lastMode",
          last_r.bet::text AS "lastStake",
          last_r.win::text AS "lastWin",
          last_r."createdAt" AS "lastRoundAt"
        FROM tracked t
        JOIN "User" u ON u.id = t.id
        LEFT JOIN "Wallet" wal ON wal."userId" = t.id
        CROSS JOIN LATERAL (
          SELECT
            COALESCE(SUM(r."betAmount") FILTER (WHERE s.mode = 'REAL' AND r."createdAt" >= t.since), 0) AS stakes_real,
            COALESCE(SUM(r."winAmount") FILTER (WHERE s.mode = 'REAL' AND r."createdAt" >= t.since), 0) AS won_real,
            COUNT(*) FILTER (WHERE s.mode = 'REAL' AND r."createdAt" >= t.since) AS rounds_real,
            COALESCE(SUM(r."betAmount") FILTER (WHERE s.mode = 'DEMO' AND r."createdAt" >= t.since), 0) AS stakes_demo,
            COALESCE(SUM(r."winAmount") FILTER (WHERE s.mode = 'DEMO' AND r."createdAt" >= t.since), 0) AS won_demo
          FROM "GameRound" r JOIN "GameSession" s ON s.id = r."sessionId"
          WHERE s."userId" = t.id AND r."createdAt" >= t.since
        ) sess
        CROSS JOIN LATERAL (
          SELECT
            COALESCE(SUM(r."betAmount") FILTER (WHERE s.mode = 'REAL'), 0) AS stakes_real,
            COALESCE(SUM(r."winAmount") FILTER (WHERE s.mode = 'REAL'), 0) AS won_real,
            COUNT(*) FILTER (WHERE s.mode = 'REAL') AS rounds_real,
            COALESCE(SUM(r."betAmount") FILTER (WHERE s.mode = 'DEMO'), 0) AS stakes_demo,
            COALESCE(SUM(r."winAmount") FILTER (WHERE s.mode = 'DEMO'), 0) AS won_demo,
            COUNT(*) FILTER (WHERE s.mode = 'DEMO') AS rounds_demo
          FROM "GameRound" r JOIN "GameSession" s ON s.id = r."sessionId"
          WHERE s."userId" = t.id
        ) tot
        CROSS JOIN LATERAL (
          SELECT
            COALESCE(SUM(r."winAmount" - r."betAmount") FILTER (WHERE r."createdAt" >= ${day}), 0) AS today,
            COALESCE(SUM(r."winAmount" - r."betAmount") FILTER (WHERE r."createdAt" >= ${week}), 0) AS "thisWeek",
            COALESCE(SUM(r."winAmount" - r."betAmount") FILTER (WHERE r."createdAt" >= ${month}), 0) AS "thisMonth"
          FROM "GameRound" r JOIN "GameSession" s ON s.id = r."sessionId"
          WHERE s."userId" = t.id AND s.mode = 'REAL' AND r."createdAt" >= LEAST(${week}::timestamp, ${month}::timestamp)
        ) win
        CROSS JOIN LATERAL (
          SELECT COALESCE(SUM("amountRaw"::numeric), 0)::text AS cashin
          FROM "NanoDeposit" WHERE network = ${net} AND "userId" = t.id
        ) dep
        CROSS JOIN LATERAL (
          SELECT
            COALESCE(SUM("amountRaw"::numeric) FILTER (WHERE confirmed), 0)::text AS cashout,
            COUNT(*) FILTER (WHERE NOT confirmed) AS pending
          FROM "NanoWithdrawal" WHERE network = ${net} AND "userId" = t.id
        ) wd
        LEFT JOIN LATERAL (
          SELECT s."gameType", s.variant, s.mode, r."betAmount" AS bet, r."winAmount" AS win, r."createdAt"
          FROM "GameRound" r JOIN "GameSession" s ON s.id = r."sessionId"
          WHERE s."userId" = t.id
          ORDER BY r."createdAt" DESC LIMIT 1
        ) last_r ON true
      `)
    : [];

  const rowById = new Map(rows.map((r) => [r.id, r]));
  const enriched = playersList
    .map((p) => {
      const r = rowById.get(p.id);
      const openSession = activeByUser.get(p.id);
      const onlineSeconds = Math.max(0, Math.floor((now.getTime() - p.since.getTime()) / 1000));
      const realBal = BigInt(r?.realBalance ?? '0');
      const demoBal = BigInt(r?.demoBalance ?? '0');
      const totalStakedReal = BigInt(r?.totalStakesReal ?? '0');
      const totalWonReal = BigInt(r?.totalWonReal ?? '0');
      const houseProfitReal = totalStakedReal - totalWonReal;
      const sessionStakedReal = BigInt(r?.sessionStakesReal ?? '0');
      const sessionWonReal = BigInt(r?.sessionWonReal ?? '0');

      const currentActivity = openSession
        ? `Jogando ${GAME_NAMES[openSession.gameType.toLowerCase()] || openSession.gameType} (${openSession.variant}) · ${openSession.mode}`
        : p.game
          ? `Na mesa: ${GAME_NAMES[p.game] || p.game}${p.variant ? ` (${p.variant})` : ''}`
          : p.action || 'Navegando no site';

      return {
        id: p.id,
        username: p.username,
        role: r?.role ?? 'USER',
        isOnline: p.isOnline,
        isSocketConnected: p.isSocketConnected,
        since: p.since,
        lastSeenAt: p.lastSeenAt,
        onlineSeconds,
        games: p.game ? [p.game] : [],
        currentGame: p.game,
        currentActivity,
        openSession: openSession ?? null,
        realBalanceMxc: formatMxc(realBal),
        realBalanceXno: formatXnoFromCents(realBal),
        demoBalanceMxc: formatMxc(demoBal),
        stakes: sessionStakedReal.toString(),
        profit: (sessionWonReal - sessionStakedReal).toString(),
        sessionStakedRealMxc: formatMxc(sessionStakedReal),
        sessionWonRealMxc: formatMxc(sessionWonReal),
        sessionRoundsReal: Number(r?.sessionRoundsReal ?? '0'),
        sessionStakedDemoMxc: formatMxc(r?.sessionStakesDemo ?? '0'),
        sessionWonDemoMxc: formatMxc(r?.sessionWonDemo ?? '0'),
        totalStakedRealMxc: formatMxc(totalStakedReal),
        totalWonRealMxc: formatMxc(totalWonReal),
        houseProfitRealMxc: formatMxc(houseProfitReal),
        roundsReal: Number(r?.roundsReal ?? '0'),
        totalStakedDemoMxc: formatMxc(r?.totalStakesDemo ?? '0'),
        totalWonDemoMxc: formatMxc(r?.totalWonDemo ?? '0'),
        roundsDemo: Number(r?.roundsDemo ?? '0'),
        today: r?.today ?? '0',
        thisWeek: r?.thisWeek ?? '0',
        thisMonth: r?.thisMonth ?? '0',
        cashin: r?.cashin ?? '0',
        cashout: r?.cashout ?? '0',
        cashinXno: formatRawXno(r?.cashin),
        cashoutXno: formatRawXno(r?.cashout),
        pending: r?.pending ?? '0',
        lastGame: r?.lastGame ?? null,
        lastVariant: r?.lastVariant ?? null,
        lastMode: r?.lastMode ?? null,
        lastStake: r?.lastStake ?? null,
        lastStakeMxc: r?.lastStake ? formatMxc(r.lastStake) : null,
        lastWinMxc: r?.lastWin ? formatMxc(r.lastWin) : null,
        lastRoundAt: r?.lastRoundAt ?? null,
      };
    })
    .sort((a, b) => {
      if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
      return new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime();
    });

  const onlineNow = enriched.filter((p) => p.isOnline).length;
  const playingNow = enriched.filter((p) => p.isOnline && (p.currentGame || p.openSession)).length;

  return {
    at: now,
    dev: process.env.NANO_NETWORK === 'dev',
    gross: windows[0],
    summary: {
      onlineNow,
      playingNow,
      activeSessionsCount: activeSessions.length,
    },
    players: enriched,
    recentRounds: getLiveFeed(25),
  };
}

export async function playerLiveDetail(userId: string, now = new Date()) {
  const net = configuredNetwork() ?? 'live';
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      username: true,
      role: true,
      email: true,
      emailVerifiedAt: true,
      status: true,
      createdAt: true,
      lastLoginAt: true,
      wallets: { select: { realBalance: true, demoBalance: true } },
      nanoAccounts: { where: { network: net }, select: { address: true, network: true } },
    },
  });
  if (!user) return null;

  const presence = presenceMap.get(userId);
  const isSocketConnected = (presence?.socketCount ?? 0) > 0;
  const recentHttp = presence ? now.getTime() - presence.lastSeenAt.getTime() <= ONLINE_WINDOW_MS : false;
  const isOnline = isSocketConnected || recentHttp;
  const since = presence?.connectedAt ?? user.lastLoginAt ?? user.createdAt;
  const lastSeenAt = presence?.lastSeenAt ?? user.lastLoginAt ?? user.createdAt;
  const onlineSeconds = presence ? Math.max(0, Math.floor((now.getTime() - since.getTime()) / 1000)) : 0;

  const [openSessions, byGameRows, recentRounds, recentLedger, depositAgg, withdrawAgg] = await Promise.all([
    prisma.gameSession.findMany({
      where: { userId, status: 'ACTIVE' },
      orderBy: { createdAt: 'desc' },
      select: { id: true, gameType: true, variant: true, mode: true, bankReserve: true, createdAt: true },
    }),
    prisma.$queryRaw<{ gameType: string; mode: string; rounds: string; staked: string; won: string }[]>`
      SELECT s."gameType" AS "gameType", s.mode::text AS mode, COUNT(*)::text AS rounds,
             COALESCE(SUM(r."betAmount"), 0)::text AS staked,
             COALESCE(SUM(r."winAmount"), 0)::text AS won
      FROM "GameRound" r JOIN "GameSession" s ON s.id = r."sessionId"
      WHERE s."userId" = ${userId}
      GROUP BY s."gameType", s.mode
      ORDER BY SUM(r."betAmount") DESC`,
    prisma.gameRound.findMany({
      where: { session: { userId } },
      orderBy: { createdAt: 'desc' },
      take: 25,
      select: {
        id: true, betAmount: true, winAmount: true, createdAt: true,
        session: { select: { gameType: true, variant: true, mode: true } },
      },
    }),
    prisma.creditLedger.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { id: true, eventType: true, mode: true, amountDelta: true, balanceBefore: true, balanceAfter: true, createdAt: true },
    }),
    prisma.$queryRaw<{ cashin: string; count: string }[]>`
      SELECT COALESCE(SUM("amountRaw"::numeric), 0)::text AS cashin, COUNT(*)::text AS count
      FROM "NanoDeposit" WHERE network = ${net} AND "userId" = ${userId}`,
    prisma.$queryRaw<{ cashout: string; confirmedCount: string; pendingCount: string }[]>`
      SELECT COALESCE(SUM("amountRaw"::numeric) FILTER (WHERE confirmed), 0)::text AS cashout,
             COUNT(*) FILTER (WHERE confirmed)::text AS "confirmedCount",
             COUNT(*) FILTER (WHERE NOT confirmed)::text AS "pendingCount"
      FROM "NanoWithdrawal" WHERE network = ${net} AND "userId" = ${userId}`,
  ]);

  const openSession = openSessions[0] ?? null;
  const currentActivity = openSession
    ? `Jogando ${GAME_NAMES[openSession.gameType.toLowerCase()] || openSession.gameType} (${openSession.variant}) · ${openSession.mode}`
    : presence?.game
      ? `Na mesa: ${GAME_NAMES[presence.game] || presence.game}${presence.variant ? ` (${presence.variant})` : ''}`
      : presence?.action || 'Sem atividade recente';

  const realBal = user.wallets?.realBalance ?? 0n;
  const demoBal = user.wallets?.demoBalance ?? 0n;

  const byGame = byGameRows.map((row) => {
    const staked = BigInt(row.staked || '0');
    const won = BigInt(row.won || '0');
    const houseProfit = staked - won;
    const rtp = staked > 0n ? ((Number(won) / Number(staked)) * 100).toFixed(2) : '0.00';
    return {
      gameType: row.gameType,
      gameName: GAME_NAMES[row.gameType.toLowerCase()] || row.gameType,
      mode: row.mode,
      rounds: Number(row.rounds || '0'),
      stakedMxc: formatMxc(staked),
      wonMxc: formatMxc(won),
      houseProfitMxc: formatMxc(houseProfit),
      clientRtpPercent: rtp,
    };
  });

  const totalsReal = byGameRows.filter((r) => r.mode === 'REAL').reduce(
    (acc, r) => ({ staked: acc.staked + BigInt(r.staked || '0'), won: acc.won + BigInt(r.won || '0'), rounds: acc.rounds + Number(r.rounds || '0') }),
    { staked: 0n, won: 0n, rounds: 0 },
  );
  const totalsDemo = byGameRows.filter((r) => r.mode === 'DEMO').reduce(
    (acc, r) => ({ staked: acc.staked + BigInt(r.staked || '0'), won: acc.won + BigInt(r.won || '0'), rounds: acc.rounds + Number(r.rounds || '0') }),
    { staked: 0n, won: 0n, rounds: 0 },
  );

  return {
    at: now,
    user: {
      id: user.id,
      username: user.username,
      role: user.role,
      email: user.email,
      emailVerified: Boolean(user.emailVerifiedAt),
      status: user.status,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
      nanoAddress: user.nanoAccounts[0]?.address ?? null,
      nanoNetwork: user.nanoAccounts[0]?.network ?? null,
    },
    presence: {
      isOnline,
      isSocketConnected,
      since,
      lastSeenAt,
      onlineSeconds,
      currentGame: presence?.game ?? null,
      currentVariant: presence?.variant ?? null,
      currentActivity,
    },
    balances: {
      realBalanceMxc: formatMxc(realBal),
      realBalanceXno: formatXnoFromCents(realBal),
      demoBalanceMxc: formatMxc(demoBal),
    },
    totals: {
      real: {
        rounds: totalsReal.rounds,
        stakedMxc: formatMxc(totalsReal.staked),
        wonMxc: formatMxc(totalsReal.won),
        houseProfitMxc: formatMxc(totalsReal.staked - totalsReal.won),
      },
      demo: {
        rounds: totalsDemo.rounds,
        stakedMxc: formatMxc(totalsDemo.staked),
        wonMxc: formatMxc(totalsDemo.won),
        houseProfitMxc: formatMxc(totalsDemo.staked - totalsDemo.won),
      },
      crypto: {
        cashinXno: formatRawXno(depositAgg[0]?.cashin),
        depositsCount: Number(depositAgg[0]?.count ?? '0'),
        cashoutXno: formatRawXno(withdrawAgg[0]?.cashout),
        confirmedWithdrawals: Number(withdrawAgg[0]?.confirmedCount ?? '0'),
        pendingWithdrawals: Number(withdrawAgg[0]?.pendingCount ?? '0'),
      },
    },
    openSessions: openSessions.map((s) => ({
      id: s.id,
      gameType: s.gameType,
      variant: s.variant,
      mode: s.mode,
      reservedMxc: formatMxc(s.bankReserve),
      createdAt: s.createdAt,
    })),
    byGame,
    recentRounds: recentRounds.map((r) => {
      const bet = Number(r.betAmount);
      const win = Number(r.winAmount);
      return {
        id: r.id,
        gameType: r.session.gameType,
        variant: r.session.variant,
        mode: r.session.mode,
        betMxc: formatMxc(r.betAmount),
        winMxc: formatMxc(r.winAmount),
        multiplier: bet > 0 ? (win / bet).toFixed(2) : '0.00',
        createdAt: r.createdAt,
      };
    }),
    recentLedger: recentLedger.map((l) => ({
      id: l.id,
      eventType: l.eventType,
      mode: l.mode,
      deltaMxc: formatMxc(l.amountDelta),
      balanceBeforeMxc: formatMxc(l.balanceBefore),
      balanceAfterMxc: formatMxc(l.balanceAfter),
      createdAt: l.createdAt,
    })),
  };
}
