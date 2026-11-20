import { gameOdds } from '../../../config/gameOdds';
import { getWinRates, rollWinRate } from '../../../config/winRates';
import { secureRandomInt, secureShuffle, generateServerSeed, hashSeed } from '../../../utils/rng';

export type PlinkoRisk = 'low' | 'medium' | 'high';
export type PlinkoRows = 8 | 12 | 16;

export interface PlinkoConfig {
  rows: PlinkoRows;
  risk: PlinkoRisk;
  multipliers: number[];
}

// Tabelas de prêmios. O retorno calculado fica entre 98,9% e 99,1% em todas as combinações de fileiras e risco
// (scripts/measure_returns.ts); a escala `plinko` dos parâmetros de pagamento reduz todas as faixas por igual.
export const PLINKO_PAYOUTS: Record<number, Record<PlinkoRisk, number[]>> = {
  8: {
    low: [5.6, 2.1, 1.1, 1.0, 0.5, 1.0, 1.1, 2.1, 5.6],
    medium: [13, 3, 1.3, 0.7, 0.4, 0.7, 1.3, 3, 13],
    high: [29, 4, 1.5, 0.3, 0.2, 0.3, 1.5, 4, 29],
  },
  12: {
    low: [10, 3, 1.6, 1.4, 1.1, 1.0, 0.5, 1.0, 1.1, 1.4, 1.6, 3, 10],
    medium: [33, 11, 4, 2, 1.1, 0.6, 0.3, 0.6, 1.1, 2, 4, 11, 33],
    high: [170, 24, 8.1, 2, 0.7, 0.2, 0.2, 0.2, 0.7, 2, 8.1, 24, 170],
  },
  16: {
    low: [16, 9, 2, 1.4, 1.4, 1.2, 1.1, 1.0, 0.5, 1.0, 1.1, 1.2, 1.4, 1.4, 2, 9, 16],
    medium: [110, 41, 10, 5, 3, 1.5, 1.0, 0.5, 0.3, 0.5, 1.0, 1.5, 3, 5, 10, 41, 110],
    high: [1000, 130, 26, 9, 4, 2, 0.2, 0.2, 0.2, 0.2, 0.2, 2, 4, 9, 26, 130, 1000],
  },
};

for (const risks of Object.values(PLINKO_PAYOUTS)) {
  for (const table of Object.values(risks)) {
    table.forEach((value, index) => { table[index] = Number((value * gameOdds.plinko / 100).toFixed(4)); });
  }
}

export class PlinkoEngine {
  /**
   * Drops a Katakana Code particle through the magnetic pin pyramid.
   */
  static drop(params: {
    betCents: number;
    rows: PlinkoRows;
    risk: PlinkoRisk;
    clientSeed?: string;
  }) {
    const { betCents, rows = 12, risk = 'medium', clientSeed } = params;

    if (!Number.isFinite(betCents) || betCents <= 0) {
      throw new Error('Bet amount must be strictly positive');
    }
    if (!PLINKO_PAYOUTS[rows] || !PLINKO_PAYOUTS[rows][risk]) {
      throw new Error(`Invalid Plinko configuration: ${rows} rows with ${risk} risk`);
    }

    const serverSeed = generateServerSeed();
    const serverSeedHash = hashSeed(serverSeed);

    // Each row deflection: 0 = left, 1 = right
    const path: number[] = [];
    for (let r = 0; r < rows; r++) {
      path.push(secureRandomInt(0, 1));
    }

    const multiplierTable = PLINKO_PAYOUTS[rows][risk];
    let slotIndex = path.reduce((sum, dir) => sum + dir, 0);
    const rateKey = risk === 'low' ? 'plinko_low' : risk === 'high' ? 'plinko_high' : 'plinko_medium';
    if (multiplierTable[slotIndex] >= 1 && !rollWinRate(getWinRates()[rateKey])) {
      const losingSlots = multiplierTable
        .map((mult, idx) => ({ mult, idx }))
        .filter((entry) => entry.mult < 1);
      if (losingSlots.length > 0) {
        const picked = losingSlots[secureRandomInt(0, losingSlots.length - 1)].idx;
        const rebuilt = Array.from({ length: rows }, (_, i) => (i < picked ? 1 : 0));
        const shuffled = secureShuffle(rebuilt);
        path.splice(0, path.length, ...shuffled);
        slotIndex = picked;
      }
    }
    const multiplier = multiplierTable[slotIndex];
    const payoutCents = Math.floor(betCents * multiplier);

    return {
      rows,
      risk,
      path,
      slotIndex,
      multiplier,
      payoutCents,
      serverSeed,
      serverSeedHash,
      clientSeed,
    };
  }
}
