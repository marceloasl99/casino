import { Prisma } from '@prisma/client';
import prisma from '../../utils/db';
import { getIO } from '../../utils/socket';

export async function activitySnapshot(now = new Date()) {
  const online = new Map<string, { username: string; since: Date; games: Set<string> }>();
  for (const socket of getIO()?.sockets.sockets.values() ?? []) {
    const user = socket.data.user;
    if (!user || !Number.isFinite(user.iat) || user.exp * 1000 <= now.getTime()) continue;
    const since = new Date(user.iat * 1000);
    const entry = online.get(user.userId) ?? { username: user.username, since, games: new Set<string>() };
    if (since < entry.since) entry.since = since;
    if (socket.data.game) entry.games.add(socket.data.game);
    online.set(user.userId, entry);
  }
  const day = new Date(now);
  day.setUTCHours(0, 0, 0, 0);
  const week = new Date(day);
  week.setUTCDate(week.getUTCDate() - (week.getUTCDay() + 6) % 7);
  const month = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1));
  const windows = await prisma.$queryRaw<{ day: string; week: string; month: string }[]>`
    SELECT COALESCE(SUM(r."betAmount" - r."winAmount") FILTER (WHERE r."createdAt" >= ${day}), 0)::text AS day,
           COALESCE(SUM(r."betAmount" - r."winAmount") FILTER (WHERE r."createdAt" >= ${week}), 0)::text AS week,
           COALESCE(SUM(r."betAmount" - r."winAmount") FILTER (WHERE r."createdAt" >= ${month}), 0)::text AS month
    FROM "GameRound" r JOIN "GameSession" s ON s.id = r."sessionId"
    WHERE s.mode = 'REAL' AND r."createdAt" >= LEAST(${week}::timestamp, ${month}::timestamp)`;
  const players = Array.from(online, ([id, player]) => ({ id, username: player.username, since: player.since, games: [...player.games] }));
  const rows = players.length ? await prisma.$queryRaw<Array<{id: string; stakes: string; profit: string; today: string; thisWeek: string; thisMonth: string; cashin: string; cashout: string; pending: string; lastGame: string | null; lastStake: string | null; lastMode: string | null}>>(Prisma.sql`
    WITH connected(id, since) AS (VALUES ${Prisma.join(players.map(p => Prisma.sql`(${p.id}::text, ${p.since}::timestamp)`))})
    SELECT c.id, b.stakes, r.profit, r.today, r."thisWeek", r."thisMonth", d.cashin, w.cashout, w.pending, l."gameType" AS "lastGame", l.amount AS "lastStake", l.mode AS "lastMode"
    FROM connected c
    CROSS JOIN LATERAL (SELECT COALESCE(-SUM("amountDelta"),0)::text AS stakes FROM "CreditLedger"
      WHERE "userId"=c.id AND "createdAt">=c.since AND mode='REAL' AND "eventType"='GAME_STAKE') b
    CROSS JOIN LATERAL (SELECT
      COALESCE(SUM(r."winAmount"-r."betAmount") FILTER (WHERE r."createdAt">=c.since),0)::text AS profit,
      COALESCE(SUM(r."winAmount"-r."betAmount") FILTER (WHERE r."createdAt">=${day}),0)::text AS today,
      COALESCE(SUM(r."winAmount"-r."betAmount") FILTER (WHERE r."createdAt">=${week}),0)::text AS "thisWeek",
      COALESCE(SUM(r."winAmount"-r."betAmount") FILTER (WHERE r."createdAt">=${month}),0)::text AS "thisMonth" FROM "GameRound" r
      JOIN "GameSession" s ON s.id=r."sessionId" WHERE s."userId"=c.id AND s.mode='REAL' AND r."createdAt">=LEAST(c.since, ${week}::timestamp, ${month}::timestamp)) r
    CROSS JOIN LATERAL (SELECT COALESCE(SUM("amountRaw"::numeric),0)::text AS cashin FROM "NanoDeposit"
      WHERE network='live' AND "userId"=c.id AND "createdAt">=c.since) d
    CROSS JOIN LATERAL (SELECT COALESCE(SUM("amountRaw"::numeric) FILTER (WHERE confirmed),0)::text AS cashout,
      count(*) FILTER (WHERE NOT confirmed)::text AS pending FROM "NanoWithdrawal" WHERE network='live' AND "userId"=c.id AND "createdAt">=c.since) w
    LEFT JOIN LATERAL (SELECT s."gameType", (-b."amountDelta")::text AS amount, b.mode FROM "CreditLedger" b
      JOIN "GameSession" s ON s.id=b."gameSessionId" WHERE b."userId"=c.id AND b."eventType"='GAME_STAKE' AND b."createdAt">=c.since
      ORDER BY b."createdAt" DESC LIMIT 1) l ON true`) : [];
  const totals = new Map(rows.map(row => [row.id, row]));
  return { at: now, dev: process.env.NANO_NETWORK === 'dev', gross: windows[0], players: players.map(player => ({...player, ...totals.get(player.id)})) };
}
