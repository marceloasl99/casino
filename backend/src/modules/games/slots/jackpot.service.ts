import crypto from 'node:crypto';
import redis from '../../../utils/redis';
import { getIO } from '../../../utils/socket';

export const BASE_JACKPOT_CENTS = 100000; // 1,000.00 MXC base seed
export const JACKPOT_CONTRIBUTION_PERCENT = 2; // 2% per spin
export const JACKPOT_CASINO_SHARE_PERCENT = 30; // 30% kept by casino
export const JACKPOT_PLAYER_SHARE_PERCENT = 70; // 70% paid to winning player
export const JACKPOT_ODDS_DENOMINATOR = 10000; // 1 in 10,000 chance (0.01%)

export interface JackpotInfo {
  mode: 'REAL' | 'DEMO';
  jackpotCents: number;
  jackpotMxc: number;
  jackpotXno: number;
  contributionPercent: number;
  casinoSharePercent: number;
  playerSharePercent: number;
  baseSeedCents: number;
}

export interface JackpotClaimResult {
  totalPotCents: number;
  playerPrizeCents: number;
  casinoShareCents: number;
  newPotCents: number;
}

const memoryJackpots = new Map<string, number>([
  ['REAL', BASE_JACKPOT_CENTS],
  ['DEMO', BASE_JACKPOT_CENTS],
]);

function getKey(mode: string): string {
  return `jackpot:slots:${mode === 'REAL' ? 'REAL' : 'DEMO'}`;
}

export class JackpotService {
  /**
   * Get current jackpot pot in cents
   */
  static async getJackpot(mode: 'REAL' | 'DEMO'): Promise<number> {
    const key = getKey(mode);
    if (redis.status === 'ready') {
      try {
        const val = await redis.get(key);
        if (val !== null) {
          const parsed = parseInt(val, 10);
          if (Number.isFinite(parsed) && parsed >= BASE_JACKPOT_CENTS) {
            memoryJackpots.set(mode, parsed);
            return parsed;
          }
        }
        // Initialize if not set
        await redis.set(key, BASE_JACKPOT_CENTS.toString());
        memoryJackpots.set(mode, BASE_JACKPOT_CENTS);
        return BASE_JACKPOT_CENTS;
      } catch (err: any) {
        console.warn('[JACKPOT] Redis get error, fallback to memory:', err?.message);
      }
    }
    return memoryJackpots.get(mode) ?? BASE_JACKPOT_CENTS;
  }

  /**
   * Contribute percentage of bet to jackpot
   */
  static async contribute(mode: 'REAL' | 'DEMO', betCents: number): Promise<{ contributionCents: number; newPotCents: number }> {
    if (betCents <= 0) {
      const current = await this.getJackpot(mode);
      return { contributionCents: 0, newPotCents: current };
    }

    const contributionCents = Math.max(1, Math.round(betCents * (JACKPOT_CONTRIBUTION_PERCENT / 100)));
    const key = getKey(mode);
    let newPotCents = (memoryJackpots.get(mode) ?? BASE_JACKPOT_CENTS) + contributionCents;

    if (redis.status === 'ready') {
      try {
        const exists = await redis.exists(key);
        if (!exists) {
          await redis.set(key, (BASE_JACKPOT_CENTS + contributionCents).toString());
          newPotCents = BASE_JACKPOT_CENTS + contributionCents;
        } else {
          newPotCents = await redis.incrby(key, contributionCents);
        }
      } catch (err: any) {
        console.warn('[JACKPOT] Redis incrby error, fallback to memory:', err?.message);
      }
    }

    memoryJackpots.set(mode, newPotCents);
    this.broadcastJackpot(mode, newPotCents);

    return { contributionCents, newPotCents };
  }

  /**
   * Check if the spin hits the jackpot.
   * Very low probability: 1 in 10,000 (0.01%).
   * O gatilho de teste (clientSeed 'FORCE_JACKPOT_TEST') só existe fora de produção e apenas em DEMO.
   */
  static checkJackpotHit(clientSeed?: string, mode?: string): boolean {
    if (clientSeed === 'FORCE_JACKPOT_TEST' && process.env.NODE_ENV !== 'production' && mode === 'DEMO') {
      return true;
    }
    const roll = crypto.randomInt(1, JACKPOT_ODDS_DENOMINATOR + 1);
    return roll === 777;
  }

  /**
   * Process jackpot win:
   * Splits pot into 70% for player, 30% for casino.
   * Resets pot to BASE_JACKPOT_CENTS.
   */
  static async claimJackpot(mode: 'REAL' | 'DEMO'): Promise<JackpotClaimResult> {
    const key = getKey(mode);
    let totalPotCents = memoryJackpots.get(mode) ?? BASE_JACKPOT_CENTS;

    // Lê e reinicia o pote em uma única operação: dois acertos simultâneos não pagam o mesmo pote.
    if (redis.status === 'ready') {
      try {
        const taken = await redis.eval(
          "local v = tonumber(redis.call('GET', KEYS[1])) or tonumber(ARGV[1]) redis.call('SET', KEYS[1], ARGV[1]) return v",
          1, key, BASE_JACKPOT_CENTS.toString()
        );
        const parsed = Number(taken);
        if (Number.isFinite(parsed)) totalPotCents = parsed;
      } catch (err: any) {
        console.warn('[JACKPOT] Redis claim error, fallback to memory:', err?.message);
      }
    }
    memoryJackpots.set(mode, BASE_JACKPOT_CENTS);

    if (totalPotCents < BASE_JACKPOT_CENTS) {
      totalPotCents = BASE_JACKPOT_CENTS;
    }

    const casinoShareCents = Math.round(totalPotCents * (JACKPOT_CASINO_SHARE_PERCENT / 100));
    const playerPrizeCents = totalPotCents - casinoShareCents; // exactly 70%

    this.broadcastJackpot(mode, BASE_JACKPOT_CENTS);

    // Notify connected clients of the massive jackpot win!
    const io = getIO();
    if (io) {
      io.emit('jackpot:won', {
        mode,
        totalPotCents,
        playerPrizeCents,
        casinoShareCents,
        playerPrizeMxc: (playerPrizeCents / 100).toFixed(2),
        playerPrizeXno: (playerPrizeCents / 100000).toFixed(3),
        timestamp: new Date().toISOString(),
      });
    }

    return {
      totalPotCents,
      playerPrizeCents,
      casinoShareCents,
      newPotCents: BASE_JACKPOT_CENTS,
    };
  }

  /**
   * Broadcast current jackpot state to all connected clients
   */
  static broadcastJackpot(mode: 'REAL' | 'DEMO', potCents: number): void {
    const io = getIO();
    if (io) {
      io.emit('jackpot:update', {
        mode,
        jackpotCents: potCents,
        jackpotMxc: parseFloat((potCents / 100).toFixed(2)),
        jackpotXno: parseFloat((potCents / 100000).toFixed(4)),
      });
    }
  }

  /**
   * Format metadata for API response
   */
  static async getJackpotInfo(mode: 'REAL' | 'DEMO'): Promise<JackpotInfo> {
    const potCents = await this.getJackpot(mode);
    return {
      mode,
      jackpotCents: potCents,
      jackpotMxc: parseFloat((potCents / 100).toFixed(2)),
      jackpotXno: parseFloat((potCents / 100000).toFixed(4)),
      contributionPercent: JACKPOT_CONTRIBUTION_PERCENT,
      casinoSharePercent: JACKPOT_CASINO_SHARE_PERCENT,
      playerSharePercent: JACKPOT_PLAYER_SHARE_PERCENT,
      baseSeedCents: BASE_JACKPOT_CENTS,
    };
  }
}
