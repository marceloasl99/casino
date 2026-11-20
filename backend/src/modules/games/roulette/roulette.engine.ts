import { gameOdds } from '../../../config/gameOdds';
import { getWinRates, rollWinRate, type WinRateKey } from '../../../config/winRates';
import { secureRandomInt, generateServerSeed, hashSeed } from '../../../utils/rng';

function betWinRateKey(type: RouletteBet['type']): WinRateKey {
  switch (type) {
    case 'straight': return 'roulette_straight';
    case 'split': return 'roulette_split';
    case 'street': return 'roulette_street';
    case 'corner': return 'roulette_corner';
    case 'sixline': return 'roulette_sixline';
    case 'column':
    case 'dozen': return 'roulette_dozen_column';
    default: return 'roulette_color_even_odd';
  }
}

export type RouletteVariant = 'european' | 'american' | 'speed';

export interface RouletteBet {
  type:
    | 'straight'
    | 'split'
    | 'street'
    | 'corner'
    | 'sixline'
    | 'column'
    | 'dozen'
    | 'red'
    | 'black'
    | 'even'
    | 'odd'
    | 'low'
    | 'high';
  value: string | number | number[] | string[];
  amountCents: number;
}

export interface RouletteSpinResult {
  winningNumber: string; // '0', '00', '1', ..., '36'
  winningNumberInt: number; // -1 for '00', 0-36
  color: 'red' | 'black' | 'green';
  isEven: boolean;
  isOdd: boolean;
  isLow: boolean;
  isHigh: boolean;
  dozen: number; // 1, 2, 3 or 0
  column: number; // 1, 2, 3 or 0
  totalBetCents: number;
  totalWinCents: number;
  betOutcomes: {
    bet: RouletteBet;
    won: boolean;
    payoutCents: number;
  }[];
  serverSeed: string;
  serverSeedHash: string;
}

export const RED_NUMBERS = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

export const BLACK_NUMBERS = new Set([
  2, 4, 6, 8, 10, 11, 13, 15, 17, 20, 22, 24, 26, 28, 29, 31, 33, 35,
]);

const VALID_BET_TYPES = new Set([
  'straight',
  'split',
  'street',
  'corner',
  'sixline',
  'column',
  'dozen',
  'red',
  'black',
  'even',
  'odd',
  'low',
  'high',
]);

export class RouletteEngine {
  /**
   * Validates roulette bets strictly so malformed or forged payloads cannot exploit payouts.
   */
  static validateBets(variant: RouletteVariant, bets: RouletteBet[]): void {
    if (!['european', 'american', 'speed'].includes(variant)) {
      throw new Error(`Invalid roulette variant: ${variant}`);
    }

    for (const bet of bets) {
      if (!VALID_BET_TYPES.has(bet.type)) {
        throw new Error(`Invalid bet type: ${bet.type}`);
      }
      if (!Number.isFinite(bet.amountCents) || bet.amountCents <= 0) {
        throw new Error('All bet amounts must be strictly positive');
      }

      switch (bet.type) {
        case 'straight': {
          const val = String(bet.value);
          if (val === '00') {
            if (variant !== 'american') {
              throw new Error('00 straight bet is only valid on American roulette');
            }
          } else {
            const num = Number(val);
            if (!Number.isInteger(num) || num < 0 || num > 36 || String(num) !== val) {
              throw new Error(`Invalid straight number: ${bet.value}`);
            }
          }
          break;
        }

        case 'split': {
          if (!Array.isArray(bet.value) || bet.value.length !== 2) {
            throw new Error('Split bet must contain exactly 2 numbers');
          }
          const raw = bet.value.map(String);
          if (raw[0] === raw[1]) {
            throw new Error('Split bet numbers must be distinct');
          }
          const nums = raw.map((v) => (v === '00' ? -1 : Number(v)));
          if (nums.some((n) => !Number.isInteger(n) || (n < 0 && n !== -1) || n > 36)) {
            throw new Error('Split bet contains invalid pocket number');
          }
          if (nums.includes(-1)) {
            if (variant !== 'american') {
              throw new Error('00 split is only valid on American roulette');
            }
            const other = nums.find((n) => n !== -1)!;
            if (![0, 2, 3].includes(other)) {
              throw new Error('Split with 00 must pair with 0, 2, or 3');
            }
            break;
          }
          const sorted = [...nums].sort((a, b) => a - b);
          const [a, b] = sorted;
          if (a === 0) {
            if (![1, 2, 3].includes(b)) {
              throw new Error('Split with 0 must pair with 1, 2, or 3');
            }
          } else {
            const sameColGroup = Math.ceil(a / 3) === Math.ceil(b / 3);
            const isVerticalAdjacent = b - a === 1 && sameColGroup;
            const isHorizontalAdjacent = b - a === 3;
            if (!isVerticalAdjacent && !isHorizontalAdjacent) {
              throw new Error(`Invalid non-adjacent split bet: [${a}, ${b}]`);
            }
          }
          break;
        }

        case 'street': {
          if (!Array.isArray(bet.value) || bet.value.length !== 3) {
            throw new Error('Street bet must contain exactly 3 numbers');
          }
          const nums = bet.value.map(Number);
          if (nums.some((n) => !Number.isInteger(n) || n < 1 || n > 36)) {
            throw new Error('Street bet numbers must be integers between 1 and 36');
          }
          const sorted = [...nums].sort((a, b) => a - b);
          const [a, b, c] = sorted;
          if (a % 3 !== 1 || b !== a + 1 || c !== a + 2) {
            throw new Error(`Invalid street bet: [${sorted.join(', ')}]`);
          }
          break;
        }

        case 'corner': {
          if (!Array.isArray(bet.value) || bet.value.length !== 4) {
            throw new Error('Corner bet must contain exactly 4 numbers');
          }
          const nums = bet.value.map(Number);
          if (nums.some((n) => !Number.isInteger(n) || n < 1 || n > 36)) {
            throw new Error('Corner bet numbers must be integers between 1 and 36');
          }
          const sorted = [...nums].sort((a, b) => a - b);
          const [n, b, c, d] = sorted;
          if (n > 32 || n % 3 === 0 || b !== n + 1 || c !== n + 3 || d !== n + 4) {
            throw new Error(`Invalid corner bet: [${sorted.join(', ')}]`);
          }
          break;
        }

        case 'sixline': {
          if (!Array.isArray(bet.value) || bet.value.length !== 6) {
            throw new Error('Sixline bet must contain exactly 6 numbers');
          }
          const nums = bet.value.map(Number);
          if (nums.some((n) => !Number.isInteger(n) || n < 1 || n > 36)) {
            throw new Error('Sixline bet numbers must be integers between 1 and 36');
          }
          const sorted = [...nums].sort((a, b) => a - b);
          const first = sorted[0];
          if (first > 31 || first % 3 !== 1) {
            throw new Error(`Invalid sixline start number: ${first}`);
          }
          for (let i = 0; i < 6; i++) {
            if (sorted[i] !== first + i) {
              throw new Error(`Invalid sixline bet: [${sorted.join(', ')}]`);
            }
          }
          break;
        }

        case 'column':
        case 'dozen': {
          const idx = Number(bet.value);
          if (![1, 2, 3].includes(idx)) {
            throw new Error(`${bet.type} bet value must be 1, 2, or 3`);
          }
          break;
        }

        case 'red':
        case 'black':
        case 'even':
        case 'odd':
        case 'low':
        case 'high':
          break;
      }
    }
  }

  /**
   * Performs a cryptographically secure roulette spin and calculates all bet returns.
   */
  static spin(variant: RouletteVariant, bets: RouletteBet[]): RouletteSpinResult {
    this.validateBets(variant, bets);
    const serverSeed = generateServerSeed();
    const serverSeedHash = hashSeed(serverSeed);

    // 0 to 36 for European / Speed; 0 to 37 (37 = '00') for American
    const maxNumber = variant === 'american' ? 37 : 36;
    let drawnInt = secureRandomInt(0, maxNumber);
    let evaluated = this.evaluate(bets, drawnInt);

    if (evaluated.totalWinCents > 0) {
      const rates = getWinRates();
      let weightedRateSum = 0;
      for (const out of evaluated.betOutcomes) {
        if (out.won && out.payoutCents > 0) {
          weightedRateSum += out.payoutCents * rates[betWinRateKey(out.bet.type)];
        }
      }
      const effectiveRate = weightedRateSum / evaluated.totalWinCents;
      if (!rollWinRate(effectiveRate)) {
        const outcomes: { drawn: number; win: number }[] = [];
        for (let d = 0; d <= maxNumber; d++) {
          outcomes.push({ drawn: d, win: this.evaluate(bets, d).totalWinCents });
        }
        const zeroWins = outcomes.filter((o) => o.win === 0);
        if (zeroWins.length > 0) {
          drawnInt = zeroWins[secureRandomInt(0, zeroWins.length - 1)].drawn;
        } else {
          const minWin = Math.min(...outcomes.map((o) => o.win));
          const lowest = outcomes.filter((o) => o.win === minWin);
          drawnInt = lowest[secureRandomInt(0, lowest.length - 1)].drawn;
        }
        evaluated = this.evaluate(bets, drawnInt);
      }
    }

    return { ...evaluated, serverSeed, serverSeedHash };
  }

  /**
   * Maior retorno total que estas apostas podem ter, olhando cada número que pode sair.
   * A banca reserva este valor (menos o apostado) antes de aceitar o giro.
   */
  static maxWinCents(variant: RouletteVariant, bets: RouletteBet[]): number {
    const maxNumber = variant === 'american' ? 37 : 36;
    let best = 0;
    for (let drawn = 0; drawn <= maxNumber; drawn++) best = Math.max(best, this.evaluate(bets, drawn).totalWinCents);
    return best;
  }

  /** Resultado das apostas para um número sorteado (0 a 36; 37 é o 00). Não sorteia nada. */
  static evaluate(bets: RouletteBet[], drawnInt: number): Omit<RouletteSpinResult, 'serverSeed' | 'serverSeedHash'> {

    let winningNumber = drawnInt.toString();
    let winningNumberInt = drawnInt;

    if (drawnInt === 37) {
      winningNumber = '00';
      winningNumberInt = -1;
    }

    let color: 'red' | 'black' | 'green' = 'green';
    if (winningNumberInt > 0) {
      if (RED_NUMBERS.has(winningNumberInt)) color = 'red';
      else if (BLACK_NUMBERS.has(winningNumberInt)) color = 'black';
    }

    const isZeroOrDoubleZero = winningNumber === '0' || winningNumber === '00';
    const isEven = !isZeroOrDoubleZero && winningNumberInt % 2 === 0;
    const isOdd = !isZeroOrDoubleZero && winningNumberInt % 2 !== 0;
    const isLow = !isZeroOrDoubleZero && winningNumberInt >= 1 && winningNumberInt <= 18;
    const isHigh = !isZeroOrDoubleZero && winningNumberInt >= 19 && winningNumberInt <= 36;

    let dozen = 0;
    if (!isZeroOrDoubleZero) {
      if (winningNumberInt <= 12) dozen = 1;
      else if (winningNumberInt <= 24) dozen = 2;
      else dozen = 3;
    }

    let column = 0;
    if (!isZeroOrDoubleZero) {
      column = ((winningNumberInt - 1) % 3) + 1;
    }

    let totalBetCents = 0;
    let totalWinCents = 0;

    const betOutcomes = bets.map((bet) => {
      totalBetCents += bet.amountCents;
      let won = false;
      let multiplier = 0;

      switch (bet.type) {
        case 'straight':
          if (String(bet.value) === winningNumber) {
            won = true;
            multiplier = gameOdds.roulette;
          }
          break;

        case 'split':
          if (Array.isArray(bet.value) && bet.value.map(String).includes(winningNumber)) {
            won = true;
            multiplier = 18;
          }
          break;

        case 'street':
          if (Array.isArray(bet.value) && bet.value.map(String).includes(winningNumber)) {
            won = true;
            multiplier = 12;
          }
          break;

        case 'corner':
          if (Array.isArray(bet.value) && bet.value.map(String).includes(winningNumber)) {
            won = true;
            multiplier = 9;
          }
          break;

        case 'sixline':
          if (Array.isArray(bet.value) && bet.value.map(String).includes(winningNumber)) {
            won = true;
            multiplier = 6;
          }
          break;

        case 'column':
          if (Number(bet.value) === column) {
            won = true;
            multiplier = 3;
          }
          break;

        case 'dozen':
          if (Number(bet.value) === dozen) {
            won = true;
            multiplier = 3;
          }
          break;

        case 'red':
          if (color === 'red') {
            won = true;
            multiplier = 2;
          }
          break;

        case 'black':
          if (color === 'black') {
            won = true;
            multiplier = 2;
          }
          break;

        case 'even':
          if (isEven) {
            won = true;
            multiplier = 2;
          }
          break;

        case 'odd':
          if (isOdd) {
            won = true;
            multiplier = 2;
          }
          break;

        case 'low':
          if (isLow) {
            won = true;
            multiplier = 2;
          }
          break;

        case 'high':
          if (isHigh) {
            won = true;
            multiplier = 2;
          }
          break;
      }

      const payoutCents = won ? bet.amountCents * multiplier : 0;
      totalWinCents += payoutCents;

      return {
        bet,
        won,
        payoutCents,
      };
    });

    return {
      winningNumber,
      winningNumberInt,
      color,
      isEven,
      isOdd,
      isLow,
      isHigh,
      dozen,
      column,
      totalBetCents,
      totalWinCents,
      betOutcomes,
    };
  }
}
