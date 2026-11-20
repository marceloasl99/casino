import { gameOdds } from '../../../config/gameOdds';
import { getWinRates } from '../../../config/winRates';
import { verifyProvablyFair, generateServerSeed, hashSeed } from '../../../utils/rng';

export interface CrashState {
  sessionId: string;
  variant: string;
  mode: 'DEMO' | 'REAL';
  betCents: number;
  autoCashoutMultiplier?: number;
  /** A retirada automática foi fixada (ou reduzida) pelo limite de prêmios da mesa, não pelo jogador. */
  cashoutCapped?: boolean;
  crashPoint: number;
  cashedOutMultiplier?: number;
  payoutCents: number;
  status: 'ACTIVE' | 'WON' | 'CRASHED';
  isGameOver: boolean;
  serverSeed: string;
  serverSeedHash: string;
  clientSeed?: string;
  rngVersion?: string;
  startTime: number;
}

export class CrashEngine {
  static generateCrashPoint(serverSeed: string, clientSeed: string, cap = 10000, winRatePct = 97): number {
    if (winRatePct <= 0) return 1.0;
    const hmac = verifyProvablyFair(serverSeed, clientSeed, 0);
    const u = Number.parseInt(hmac.slice(0, 8), 16) / 0x100000000;
    const rtp = Math.min(1, Math.max(0.01, winRatePct / 100));

    if (u < 1 - rtp) {
      return 1.0;
    }

    // Distribution parameterized by winRatePct (e.g. 60 -> 0.60 / (1 - u))
    const rawMultiplier = rtp / (1 - u);
    const floored = Math.floor(rawMultiplier * 100) / 100;

    // Cap at 10,000x for maximum solvency safety
    return Math.min(cap, Math.max(1.01, floored));
  }

  /**
   * Initializes a new Bullet Time Crash session.
   */
  static startRound(params: {
    sessionId: string;
    variant?: string;
    mode: 'DEMO' | 'REAL';
    betCents: number;
    autoCashoutMultiplier?: number;
    clientSeed?: string;
  }): CrashState {
    const { sessionId, variant = 'bullet_time', mode, betCents, autoCashoutMultiplier, clientSeed = 'matrix-default' } = params;

    if (!Number.isFinite(betCents) || betCents <= 0) {
      throw new Error('Bet amount must be strictly positive');
    }
    if (autoCashoutMultiplier !== undefined && (!Number.isFinite(autoCashoutMultiplier) || autoCashoutMultiplier < 1.01 || autoCashoutMultiplier >= gameOdds.crash)) {
      throw new Error(`Retirada automática deve ser de pelo menos 1,01× e inferior a ${gameOdds.crash}×.`);
    }

    const serverSeed = generateServerSeed();
    const serverSeedHash = hashSeed(serverSeed);
    const rateKey = variant === 'overclock' ? 'crash_overclock' : 'crash_bullet_time';
    const winRate = getWinRates()[rateKey];
    const crashPoint = this.generateCrashPoint(serverSeed, clientSeed, gameOdds.crash, winRate);

    const rngVersion = winRate === 97
      ? (gameOdds.crash === 10000 ? 'crash-hmac-v1' : 'crash-cap-v1-' + gameOdds.crash)
      : `crash-wr-${Math.round(winRate * 100)}-${gameOdds.crash}`;

    return {
      sessionId,
      variant,
      mode,
      betCents,
      autoCashoutMultiplier,
      crashPoint,
      payoutCents: 0,
      status: 'ACTIVE',
      isGameOver: false,
      serverSeed,
      serverSeedHash,
      clientSeed,
      rngVersion,
      startTime: Date.now() + 1500,
    };
  }

  static resolveAt(state: CrashState) {
    const threshold = Math.min(state.crashPoint, state.autoCashoutMultiplier ?? state.crashPoint);
    return new Date(state.startTime + Math.ceil(Math.log(threshold) / 0.0975 * 1000) + 1);
  }

  static advance(state: CrashState, now: number, withdraw: boolean) {
    if (state.isGameOver || now < state.startTime) return state;

    const elapsedSeconds = (now - state.startTime) / 1000;
    const multiplier = Math.floor(Math.exp(0.0975 * elapsedSeconds) * 100) / 100;
    const auto = state.autoCashoutMultiplier;
    let payoutMultiplier: number | undefined;

    if (auto !== undefined && auto < state.crashPoint && multiplier >= auto) {
      payoutMultiplier = auto;
    } else if (multiplier >= state.crashPoint) {
      state.status = 'CRASHED';
      state.isGameOver = true;
    } else if (withdraw && multiplier >= 1.01) {
      payoutMultiplier = multiplier;
    }

    if (payoutMultiplier !== undefined) {
      state.cashedOutMultiplier = payoutMultiplier;
      state.payoutCents = Math.floor(state.betCents * Math.round(payoutMultiplier * 100) / 100);
      state.status = 'WON';
      state.isGameOver = true;
    }
    return state;
  }
}
