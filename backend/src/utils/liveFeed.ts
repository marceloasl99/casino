import prisma from './db';
import { getIO } from './socket';
import { touchPlayerActivity } from '../modules/admin/activity';

export interface LiveRoundEvent {
  id: string;
  username: string;
  gameType: string;
  variant: string;
  mode: string;
  betCents: number;
  winCents: number;
  multiplier: number;
  createdAt: string;
}

const MAX_FEED_SIZE = 30;
const liveFeedBuffer: LiveRoundEvent[] = [];

export async function warmLiveFeedFromDb(): Promise<void> {
  try {
    const recent = await prisma.gameRound.findMany({
      orderBy: { createdAt: 'desc' },
      take: MAX_FEED_SIZE,
      include: {
        session: {
          include: {
            user: {
              select: { username: true },
            },
          },
        },
      },
    });

    liveFeedBuffer.length = 0;
    for (const r of recent) {
      const betCents = Number(r.betAmount);
      const winCents = Number(r.winAmount);
      const multiplier = betCents > 0 ? parseFloat((winCents / betCents).toFixed(2)) : 0;
      liveFeedBuffer.push({
        id: r.id,
        username: r.session?.user?.username || 'anonymous',
        gameType: r.session?.gameType || 'UNKNOWN',
        variant: r.session?.variant || 'standard',
        mode: r.session?.mode || 'DEMO',
        betCents,
        winCents,
        multiplier,
        createdAt: r.createdAt.toISOString(),
      });
    }
    console.log(`[LIVE_FEED] Warmed buffer with ${liveFeedBuffer.length} recent rounds`);
  } catch (err: any) {
    console.warn('[LIVE_FEED] Failed to warm from DB:', err.message);
  }
}

export function publishLiveRound(event: LiveRoundEvent): void {
  liveFeedBuffer.unshift(event);
  if (liveFeedBuffer.length > MAX_FEED_SIZE) {
    liveFeedBuffer.length = MAX_FEED_SIZE;
  }

  const io = getIO();
  if (io) {
    io.emit('casino:live_round', event);
  }
}

export async function publishRoundByUserId(params: {
  id: string;
  userId: string;
  gameType: string;
  variant: string;
  mode: string;
  betCents: number;
  winCents: number;
  createdAt?: Date;
}): Promise<void> {
  try {
    const user = await prisma.user.findUnique({
      where: { id: params.userId },
      select: { username: true },
    });
    const multiplier =
      params.betCents > 0 ? parseFloat((params.winCents / params.betCents).toFixed(2)) : 0;

    touchPlayerActivity({
      userId: params.userId,
      username: user?.username || 'neo',
      game: params.gameType.toLowerCase(),
      variant: params.variant,
      action: `Jogou ${params.gameType} (${params.mode})`,
    });

    publishLiveRound({
      id: params.id,
      username: user?.username || 'neo',
      gameType: params.gameType,
      variant: params.variant,
      mode: params.mode,
      betCents: params.betCents,
      winCents: params.winCents,
      multiplier,
      createdAt: (params.createdAt || new Date()).toISOString(),
    });
  } catch (err: any) {
    console.warn('[LIVE_FEED] publishRoundByUserId failed:', err.message);
  }
}

export function emitWalletUpdate(
  userId: string,
  wallet: { demoBalance: bigint | number; realBalance: bigint | number }
): void {
  const io = getIO();
  if (io) {
    io.to(`user_${userId}`).emit('wallet:updated', {
      demoBalance: Number(wallet.demoBalance),
      realBalance: Number(wallet.realBalance),
    });
  }
}

export function getLiveFeed(limit = 20): LiveRoundEvent[] {
  return liveFeedBuffer.slice(0, Math.max(1, Math.min(limit, MAX_FEED_SIZE)));
}
