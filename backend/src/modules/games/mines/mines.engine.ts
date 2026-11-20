import { gameOdds } from '../../../config/gameOdds';
import { getWinRates, rollWinRate } from '../../../config/winRates';
import { verifyProvablyFair, generateServerSeed, hashSeed, secureRandomInt } from '../../../utils/rng';

export const GRID_SIZE = 25;

export interface MinesState {
  sessionId: string;
  variant: string;
  mode: 'DEMO' | 'REAL';
  betCents: number;
  mineCount: number;
  minePositions: number[]; // indices 0..24 (hidden from client until isGameOver)
  revealedTiles: number[]; // safe tile indices revealed so far
  returnPercent?: number;
  hitMineTile?: number;
  currentMultiplier: number;
  nextMultiplier: number;
  payoutCents: number;
  status: 'ACTIVE' | 'WON' | 'LOST' | 'CASHED_OUT';
  isGameOver: boolean;
  serverSeed: string;
  serverSeedHash: string;
  clientSeed?: string;
  rngVersion?: string;
}

export class MinesEngine {
  static generateMinePositions(serverSeed: string, clientSeed: string, count: number) {
    const tiles = Array.from({ length: GRID_SIZE }, (_, index) => index);
    let nonce = 0;
    for (let index = tiles.length - 1; index > 0; index--) {
      const range = index + 1;
      const limit = Math.floor(0x100000000 / range) * range;
      let random: number;
      do {
        random = Number.parseInt(verifyProvablyFair(serverSeed, clientSeed, nonce++).slice(0, 8), 16);
      } while (random >= limit);
      const target = random % range;
      [tiles[index], tiles[target]] = [tiles[target], tiles[index]];
    }
    return tiles.slice(0, count).sort((a, b) => a - b);
  }

  /**
   * Computes fair multiplier with 3% house edge (97% RTP):
   * 0.97 / prod_{i=0}^{k-1} ((25 - mineCount - i) / (25 - i)), floored to 2 decimals.
   */
  static calculateMultiplier(revealedCount: number, mineCount: number, returnPercent?: number): number {
    if (revealedCount <= 0) return 1.0;
    const maxSafe = GRID_SIZE - mineCount;
    if (revealedCount > maxSafe) return 0;

    if (returnPercent !== undefined) {
      let total = 1, safe = 1;
      for (let i = 1; i <= revealedCount; i++) {
        total = total * (GRID_SIZE - i + 1) / i;
        safe = safe * (maxSafe - i + 1) / i;
      }
      return Math.max(1.01, Math.floor(returnPercent * total / safe) / 100);
    }

    // Preserve rounding for sessions created before the rules were saved with the round.
    let probability = 1;
    for (let i = 0; i < revealedCount; i++) {
      probability *= (GRID_SIZE - mineCount - i) / (GRID_SIZE - i);
    }

    const raw = 0.97 / probability;
    const floored = Math.floor(raw * 100) / 100;
    return Math.max(1.01, floored);
  }

  /**
   * Starts a new 5x5 Matrix Mines session.
   */
  static startRound(params: {
    sessionId: string;
    variant?: string;
    mode: 'DEMO' | 'REAL';
    betCents: number;
    mineCount: number;
    clientSeed?: string;
  }): MinesState {
    const { sessionId, variant = 'sentinel', mode, betCents, mineCount, clientSeed = 'matrix-default' } = params;

    if (!Number.isInteger(mineCount) || mineCount < 1 || mineCount >= GRID_SIZE) {
      throw new Error('mineCount must be an integer between 1 and 24');
    }
    if (!Number.isFinite(betCents) || betCents <= 0) {
      throw new Error('Bet amount must be strictly positive');
    }

    const serverSeed = generateServerSeed();
    const serverSeedHash = hashSeed(serverSeed);

    const minePositions = this.generateMinePositions(serverSeed, clientSeed, mineCount);

    return {
      sessionId,
      variant,
      mode,
      betCents,
      mineCount,
      minePositions,
      revealedTiles: [],
      currentMultiplier: 1.0,
      returnPercent: gameOdds.mines,
      nextMultiplier: this.calculateMultiplier(1, mineCount, gameOdds.mines),
      payoutCents: 0,
      status: 'ACTIVE',
      isGameOver: false,
      serverSeed,
      serverSeedHash,
      clientSeed,
      rngVersion: 'mines-hmac-shuffle-v1',
    };
  }

  /**
   * Reveals a single tile on the 5x5 grid.
   */
  static revealTile(state: MinesState, tileIndex: number): { state: MinesState; isMine: boolean } {
    if (state.isGameOver) {
      throw new Error('Mines session is already completed');
    }
    if (!Number.isInteger(tileIndex) || tileIndex < 0 || tileIndex >= GRID_SIZE) {
      throw new Error('tileIndex must be an integer between 0 and 24');
    }
    if (state.revealedTiles.includes(tileIndex)) {
      throw new Error(`Tile ${tileIndex} has already been decrypted`);
    }

    if (!state.minePositions.includes(tileIndex)) {
      const rateKey = state.variant === 'cyber_grid' ? 'mines_cyber_grid' : 'mines_sentinel';
      if (!rollWinRate(getWinRates()[rateKey])) {
        const idx = secureRandomInt(0, state.minePositions.length - 1);
        state.minePositions[idx] = tileIndex;
        state.minePositions.sort((a, b) => a - b);
      }
    }

    if (state.minePositions.includes(tileIndex)) {
      state.hitMineTile = tileIndex;
      state.status = 'LOST';
      state.isGameOver = true;
      state.payoutCents = 0;
      state.currentMultiplier = 0;
      state.nextMultiplier = 0;
      return { state, isMine: true };
    }

    state.revealedTiles.push(tileIndex);
    state.currentMultiplier = this.calculateMultiplier(state.revealedTiles.length, state.mineCount, state.returnPercent);
    state.payoutCents = Math.floor(state.betCents * state.currentMultiplier);

    const maxSafe = GRID_SIZE - state.mineCount;
    if (state.revealedTiles.length >= maxSafe) {
      state.status = 'WON';
      state.isGameOver = true;
      state.nextMultiplier = state.currentMultiplier;
    } else {
      state.nextMultiplier = this.calculateMultiplier(state.revealedTiles.length + 1, state.mineCount, state.returnPercent);
    }

    return { state, isMine: false };
  }

  /**
   * Cashes out an active Mines session after at least 1 safe reveal.
   */
  static cashout(state: MinesState): MinesState {
    if (state.isGameOver) {
      throw new Error('Mines session is already completed');
    }
    if (state.revealedTiles.length < 1) {
      throw new Error('Must reveal at least 1 safe node before cashing out');
    }

    state.status = 'CASHED_OUT';
    state.isGameOver = true;
    state.payoutCents = Math.floor(state.betCents * state.currentMultiplier);
    return state;
  }
}
