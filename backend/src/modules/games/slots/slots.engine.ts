import { gameOdds } from '../../../config/gameOdds';
import { getWinRates, rollWinRate, type WinRateKey } from '../../../config/winRates';
import { secureWeightedIndex, generateServerSeed, hashSeed } from '../../../utils/rng';

export type SlotMachineType =
  | 'red_pill'
  | 'matrix_code'
  | 'oracle'
  | 'morpheus'
  | 'cyber_fruits'
  | 'neon_vault';

export interface SlotSymbol {
  id: string;
  name: string;
  weight: number;
  payouts: Record<number, number>; // match count -> multiplier
  isWild?: boolean;
  isScatter?: boolean;
}

export interface WinningLine {
  lineIndex: number;
  symbolId: string;
  count: number;
  multiplier: number;
  winCents: number;
  positions: { col: number; row: number }[];
}

export interface CascadeStep {
  grid: string[][]; // [col][row]
  winningLines: WinningLine[];
  stepMultiplier: number;
  stepWinCents: number;
}

export interface SlotSpinResult {
  machine: SlotMachineType;
  grid: string[][]; // [col][row]
  winningLines: WinningLine[];
  totalBetCents: number;
  totalWinCents: number;
  freeSpinsWon?: number;
  cascadeSteps?: CascadeStep[]; // for morpheus cascading
  serverSeed: string;
  serverSeedHash: string;
}

// Paylines for 3x3 (5 lines)
const PAYLINES_3x3 = [
  [{ col: 0, row: 1 }, { col: 1, row: 1 }, { col: 2, row: 1 }], // middle horizontal
  [{ col: 0, row: 0 }, { col: 1, row: 0 }, { col: 2, row: 0 }], // top horizontal
  [{ col: 0, row: 2 }, { col: 1, row: 2 }, { col: 2, row: 2 }], // bottom horizontal
  [{ col: 0, row: 0 }, { col: 1, row: 1 }, { col: 2, row: 2 }], // diagonal top-left to bot-right
  [{ col: 0, row: 2 }, { col: 1, row: 1 }, { col: 2, row: 0 }], // diagonal bot-left to top-right
];

// Standard 20 Paylines for 5x3
const PAYLINES_5x3 = [
  [{ col: 0, row: 1 }, { col: 1, row: 1 }, { col: 2, row: 1 }, { col: 3, row: 1 }, { col: 4, row: 1 }],
  [{ col: 0, row: 0 }, { col: 1, row: 0 }, { col: 2, row: 0 }, { col: 3, row: 0 }, { col: 4, row: 0 }],
  [{ col: 0, row: 2 }, { col: 1, row: 2 }, { col: 2, row: 2 }, { col: 3, row: 2 }, { col: 4, row: 2 }],
  [{ col: 0, row: 0 }, { col: 1, row: 1 }, { col: 2, row: 2 }, { col: 3, row: 1 }, { col: 4, row: 0 }],
  [{ col: 0, row: 2 }, { col: 1, row: 1 }, { col: 2, row: 0 }, { col: 3, row: 1 }, { col: 4, row: 2 }],
  [{ col: 0, row: 0 }, { col: 1, row: 0 }, { col: 2, row: 1 }, { col: 3, row: 2 }, { col: 4, row: 2 }],
  [{ col: 0, row: 2 }, { col: 1, row: 2 }, { col: 2, row: 1 }, { col: 3, row: 0 }, { col: 4, row: 0 }],
  [{ col: 0, row: 1 }, { col: 1, row: 0 }, { col: 2, row: 0 }, { col: 3, row: 0 }, { col: 4, row: 1 }],
  [{ col: 0, row: 1 }, { col: 1, row: 2 }, { col: 2, row: 2 }, { col: 3, row: 2 }, { col: 4, row: 1 }],
  [{ col: 0, row: 0 }, { col: 1, row: 1 }, { col: 2, row: 0 }, { col: 3, row: 1 }, { col: 4, row: 0 }],
  [{ col: 0, row: 2 }, { col: 1, row: 1 }, { col: 2, row: 2 }, { col: 3, row: 1 }, { col: 4, row: 2 }],
  [{ col: 0, row: 1 }, { col: 1, row: 0 }, { col: 2, row: 1 }, { col: 3, row: 2 }, { col: 4, row: 1 }],
  [{ col: 0, row: 1 }, { col: 1, row: 2 }, { col: 2, row: 1 }, { col: 3, row: 0 }, { col: 4, row: 1 }],
  [{ col: 0, row: 0 }, { col: 1, row: 1 }, { col: 2, row: 1 }, { col: 3, row: 1 }, { col: 4, row: 0 }],
  [{ col: 0, row: 2 }, { col: 1, row: 1 }, { col: 2, row: 1 }, { col: 3, row: 1 }, { col: 4, row: 2 }],
  [{ col: 0, row: 0 }, { col: 1, row: 0 }, { col: 2, row: 2 }, { col: 3, row: 0 }, { col: 4, row: 0 }],
  [{ col: 0, row: 2 }, { col: 1, row: 2 }, { col: 2, row: 0 }, { col: 3, row: 2 }, { col: 4, row: 2 }],
  [{ col: 0, row: 1 }, { col: 1, row: 1 }, { col: 2, row: 0 }, { col: 3, row: 1 }, { col: 4, row: 1 }],
  [{ col: 0, row: 1 }, { col: 1, row: 1 }, { col: 2, row: 2 }, { col: 3, row: 1 }, { col: 4, row: 1 }],
  [{ col: 0, row: 0 }, { col: 1, row: 2 }, { col: 2, row: 0 }, { col: 3, row: 2 }, { col: 4, row: 0 }],
];

export const SLOT_CONFIGS: Record<
  SlotMachineType,
  {
    cols: number;
    rows: number;
    paylines: { col: number; row: number }[][];
    symbols: SlotSymbol[];
    /**
     * Fator aplicado aos prêmios da tabela para o retorno médio da máquina ficar abaixo de 100%.
     * Medido por simulação (ver docs/banca.md): sem ele, estas máquinas devolviam mais do que recebiam.
     */
    returnScale?: number;
  }
> = {
  red_pill: {
    cols: 3,
    rows: 3,
    paylines: PAYLINES_3x3,
    symbols: [
      { id: 'JACKPOT', name: 'Matrix 7', weight: 4, payouts: { 3: 100 } },
      { id: 'RED_PILL', name: 'Red Pill', weight: 8, payouts: { 2: 2, 3: 50 } },
      { id: 'BLUE_PILL', name: 'Blue Pill', weight: 14, payouts: { 3: 25 } },
      { id: 'SUNGLASSES', name: 'Dark Shades', weight: 22, payouts: { 3: 15 } },
      { id: 'TELEPHONE', name: 'Hardline Phone', weight: 32, payouts: { 3: 8 } },
      { id: 'KATAKANA_CODE', name: 'Code Stream', weight: 45, payouts: { 3: 4 } },
    ],
  },
  matrix_code: {
    cols: 5,
    rows: 3,
    paylines: PAYLINES_5x3,
    symbols: [
      { id: 'NEO_CYPHER', name: 'The One', weight: 3, payouts: { 3: 20, 4: 80, 5: 300 } },
      { id: 'WILD_AGENT', name: 'Agent Smith', weight: 6, isWild: true, payouts: { 3: 15, 4: 60, 5: 200 } },
      { id: 'KATAKANA_NE', name: 'Code: Ne', weight: 12, payouts: { 3: 10, 4: 35, 5: 100 } },
      { id: 'KATAKANA_O', name: 'Code: O', weight: 18, payouts: { 3: 8, 4: 25, 5: 70 } },
      { id: 'KATAKANA_SHI', name: 'Code: Shi', weight: 25, payouts: { 3: 5, 4: 15, 5: 45 } },
      { id: 'BINARY_STREAM', name: 'Binary Block', weight: 35, payouts: { 3: 3, 4: 10, 5: 25 } },
      { id: 'TERMINAL_PROMPT', name: 'Prompt >', weight: 45, payouts: { 3: 2, 4: 5, 5: 15 } },
    ],
  },
  oracle: {
    cols: 5,
    rows: 3,
    paylines: PAYLINES_5x3,
    symbols: [
      { id: 'ORACLE_COOKIE', name: 'Oracle Cookie', weight: 4, isWild: true, payouts: { 3: 25, 4: 100, 5: 400 } },
      { id: 'GOLDEN_KEY', name: 'Keymaker Key', weight: 7, isScatter: true, payouts: { 3: 5, 4: 20, 5: 100 } },
      { id: 'BENDING_SPOON', name: 'Bending Spoon', weight: 14, payouts: { 3: 12, 4: 40, 5: 120 } },
      { id: 'VASE_PROPHECY', name: 'The Vase', weight: 20, payouts: { 3: 8, 4: 25, 5: 75 } },
      { id: 'RED_CANDY', name: 'Red Candy', weight: 28, payouts: { 3: 5, 4: 15, 5: 40 } },
      { id: 'GREEN_DOOR', name: 'Backdoor Exit', weight: 38, payouts: { 3: 3, 4: 8, 5: 25 } },
      { id: 'KITCHEN_FLAME', name: 'Kitchen Spark', weight: 48, payouts: { 3: 2, 4: 5, 5: 12 } },
    ],
  },
  morpheus: {
    cols: 5,
    rows: 4,
    paylines: [],
    returnScale: 0.0839,
    symbols: [
      { id: 'MORPHEUS_AVATAR', name: 'Morpheus', weight: 5, payouts: { 3: 15, 4: 50, 5: 200 } },
      { id: 'NEBUCHADNEZZAR', name: 'The Ship', weight: 8, payouts: { 3: 10, 4: 30, 5: 120 } },
      { id: 'EMP_CHARGE', name: 'EMP Blaster', weight: 15, payouts: { 3: 6, 4: 20, 5: 60 } },
      { id: 'BATTERY_POD', name: 'Human Pod', weight: 24, payouts: { 3: 4, 4: 12, 5: 35 } },
      { id: 'OPERATOR_CHAIR', name: 'Chair Jack', weight: 32, payouts: { 3: 3, 4: 8, 5: 20 } },
      { id: 'ZION_CORE', name: 'Zion Heat', weight: 42, payouts: { 3: 2, 4: 5, 5: 10 } },
    ],
  },
  cyber_fruits: {
    cols: 5,
    rows: 3,
    paylines: PAYLINES_5x3,
    returnScale: 0.927,
    symbols: [
      { id: 'NEON_SEVEN', name: 'Neon 7', weight: 4, payouts: { 3: 25, 4: 100, 5: 350 } },
      { id: 'NEON_DIAMOND', name: 'Cyan Diamond', weight: 8, isWild: true, payouts: { 3: 15, 4: 50, 5: 180 } },
      { id: 'NEON_BELL', name: 'Golden Bell', weight: 14, payouts: { 3: 10, 4: 30, 5: 90 } },
      { id: 'NEON_BAR', name: 'Cyber Bar', weight: 20, payouts: { 3: 7, 4: 20, 5: 60 } },
      { id: 'NEON_CHERRY', name: 'LED Cherry', weight: 30, payouts: { 3: 4, 4: 12, 5: 30 } },
      { id: 'NEON_LEMON', name: 'Plasma Lemon', weight: 42, payouts: { 3: 2, 4: 6, 5: 18 } },
    ],
  },
  neon_vault: {
    cols: 5,
    rows: 3,
    paylines: PAYLINES_5x3,
    returnScale: 0.918,
    symbols: [
      { id: 'VAULT_MASTERKEY', name: 'Master AI Key', weight: 4, payouts: { 3: 30, 4: 120, 5: 450 } },
      { id: 'DATA_CORE', name: 'Encrypted Core', weight: 8, isWild: true, payouts: { 3: 18, 4: 60, 5: 220 } },
      { id: 'ICE_BREAKER', name: 'ICE Breaker v4', weight: 14, payouts: { 3: 12, 4: 35, 5: 100 } },
      { id: 'HEX_FIREWALL', name: 'Hex Firewall', weight: 22, payouts: { 3: 8, 4: 22, 5: 65 } },
      { id: 'CREDIT_TOKEN', name: 'Corp MXC Chip', weight: 32, payouts: { 3: 4, 4: 12, 5: 35 } },
      { id: 'CIRCUIT_TRACE', name: 'Bus Route', weight: 45, payouts: { 3: 2, 4: 6, 5: 16 } },
    ],
  },
};

for (const machine of Object.values(SLOT_CONFIGS)) {
  for (const symbol of machine.symbols) {
    for (const [count, multiplier] of Object.entries(symbol.payouts)) {
      symbol.payouts[Number(count)] = Number((multiplier * (machine.returnScale ?? 1) * gameOdds.slots / 100).toFixed(4));
    }
  }
}

/**
 * Teto do prêmio de um giro do Morpheus, em múltiplos da aposta. As cascatas multiplicam os caminhos
 * e o máximo teórico passa de 6.000×; o teto dá à banca um valor finito para reservar. Em 1,5 milhão
 * de giros simulados o maior prêmio ficou entre 57× e 136×, então o corte praticamente nunca atua.
 */
export const MORPHEUS_MAX_WIN_MULTIPLIER = 500;

export class SlotsEngine {
  /**
   * Maior prêmio que um giro desta máquina pode pagar com esta aposta, em centavos. É um limite superior:
   * todas as linhas pagando o melhor símbolo (mais o prêmio dos scatters no Oracle) ou o teto do Morpheus.
   * A banca reserva este valor antes de aceitar o giro.
   */
  static maxWinCents(machine: SlotMachineType, betCents: number): number {
    if (machine === 'morpheus') return Math.floor(betCents * MORPHEUS_MAX_WIN_MULTIPLIER);
    const config = SLOT_CONFIGS[machine];
    const top = Math.max(...config.symbols.flatMap((symbol) => Object.values(symbol.payouts)));
    // Cada linha arredonda o próprio prêmio: meio centavo de folga por linha.
    const lines = Math.ceil(betCents * top) + config.paylines.length;
    return machine === 'oracle' ? lines + Math.round(betCents * 2) : lines;
  }

  /**
   * Generates a random reel spin grid based on symbol weights.
   */
  static generateGrid(machine: SlotMachineType): string[][] {
    const config = SLOT_CONFIGS[machine];
    const weights = config.symbols.map((s) => s.weight);

    const grid: string[][] = [];
    for (let c = 0; c < config.cols; c++) {
      const col: string[] = [];
      for (let r = 0; r < config.rows; r++) {
        const symbolIdx = secureWeightedIndex(weights);
        col.push(config.symbols[symbolIdx].id);
      }
      grid.push(col);
    }

    // Special feature: Expanding Wild for The Oracle
    if (machine === 'oracle') {
      for (let c = 0; c < config.cols; c++) {
        if (grid[c].includes('ORACLE_COOKIE')) {
          grid[c] = ['ORACLE_COOKIE', 'ORACLE_COOKIE', 'ORACLE_COOKIE'];
        }
      }
    }

    return grid;
  }

  /**
   * Executes a spin for standard payline slots.
   */
  static spin(machine: SlotMachineType, betCents: number): SlotSpinResult {
    const serverSeed = generateServerSeed();
    const serverSeedHash = hashSeed(serverSeed);
    const rateKey = `slots_${machine}` as WinRateKey;

    const runSpin = () => (
      machine === 'morpheus'
        ? this.spinMorpheusCascading(betCents, serverSeed, serverSeedHash)
        : this.spinStandard(machine, betCents, serverSeed, serverSeedHash)
    );

    let result = runSpin();
    if ((result.totalWinCents > 0 || (result.freeSpinsWon ?? 0) > 0) && !rollWinRate(getWinRates()[rateKey])) {
      for (let attempt = 0; attempt < 60; attempt++) {
        const candidate = runSpin();
        if (candidate.totalWinCents === 0 && !candidate.freeSpinsWon) {
          result = candidate;
          break;
        }
      }
    }
    return result;
  }

  private static spinStandard(
    machine: SlotMachineType,
    betCents: number,
    serverSeed: string,
    serverSeedHash: string,
  ): SlotSpinResult {
    const config = SLOT_CONFIGS[machine];

    const grid = this.generateGrid(machine);
    const symbolMap = new Map(config.symbols.map((s) => [s.id, s]));
    const winningLines: WinningLine[] = [];
    const lineBetCents = betCents / config.paylines.length;

    for (let lineIdx = 0; lineIdx < config.paylines.length; lineIdx++) {
      const linePositions = config.paylines[lineIdx];
      const firstSymbolId = grid[linePositions[0].col][linePositions[0].row];
      const firstSymbol = symbolMap.get(firstSymbolId)!;

      let baseSymbolId = firstSymbolId;
      if (firstSymbol.isWild) {
        for (let i = 1; i < linePositions.length; i++) {
          const sId = grid[linePositions[i].col][linePositions[i].row];
          const s = symbolMap.get(sId)!;
          if (!s.isWild && !s.isScatter) {
            baseSymbolId = sId;
            break;
          }
        }
      }

      const targetSymbol = symbolMap.get(baseSymbolId)!;
      let matchCount = 0;
      const matchedPositions: { col: number; row: number }[] = [];

      for (let i = 0; i < linePositions.length; i++) {
        const pos = linePositions[i];
        const sId = grid[pos.col][pos.row];
        const s = symbolMap.get(sId)!;

        if (sId === baseSymbolId || s.isWild) {
          matchCount++;
          matchedPositions.push(pos);
        } else {
          break;
        }
      }

      if (targetSymbol.payouts && targetSymbol.payouts[matchCount]) {
        const multiplier = targetSymbol.payouts[matchCount];
        const winCents = Math.round(lineBetCents * multiplier);
        winningLines.push({
          lineIndex: lineIdx,
          symbolId: baseSymbolId,
          count: matchCount,
          multiplier,
          winCents,
          positions: matchedPositions,
        });
      }
    }

    // Check Scatters for The Oracle (Free Spins)
    let freeSpinsWon = 0;
    if (machine === 'oracle') {
      const scatterPositions: { col: number; row: number }[] = [];
      for (let c = 0; c < config.cols; c++) {
        for (let r = 0; r < config.rows; r++) {
          if (grid[c][r] === 'GOLDEN_KEY') {
            scatterPositions.push({ col: c, row: r });
          }
        }
      }
      if (scatterPositions.length >= 3) {
        freeSpinsWon = 10;
        winningLines.push({
          lineIndex: -1,
          symbolId: 'GOLDEN_KEY',
          count: scatterPositions.length,
          multiplier: 20,
          winCents: Math.round(betCents * 2),
          positions: scatterPositions,
        });
      }
    }

    const totalWinCents = winningLines.reduce((sum, l) => sum + l.winCents, 0);

    return {
      machine,
      grid,
      winningLines,
      totalBetCents: betCents,
      totalWinCents,
      freeSpinsWon: freeSpinsWon > 0 ? freeSpinsWon : undefined,
      serverSeed,
      serverSeedHash,
    };
  }

  /**
   * Executes Morpheus Cascading Glitch slots with progressive multipliers.
   */
  private static spinMorpheusCascading(
    betCents: number,
    serverSeed: string,
    serverSeedHash: string
  ): SlotSpinResult {
    const config = SLOT_CONFIGS.morpheus;
    const weights = config.symbols.map((s) => s.weight);

    let currentGrid: string[][] = [];
    for (let c = 0; c < config.cols; c++) {
      const col: string[] = [];
      for (let r = 0; r < config.rows; r++) {
        col.push(config.symbols[secureWeightedIndex(weights)].id);
      }
      currentGrid.push(col);
    }

    const cascadeSteps: CascadeStep[] = [];
    let totalWinCents = 0;
    const multipliers = [1, 2, 3, 5, 8];
    let cascadeIndex = 0;

    while (cascadeIndex < 5) {
      const stepMultiplier = multipliers[cascadeIndex];
      const stepWinningLines: WinningLine[] = [];
      const winningPositions = new Set<string>();

      for (const sym of config.symbols) {
        let colsWithSymbol = 0;
        const matchingPositionsInCols: { col: number; row: number }[][] = [];

        for (let c = 0; c < config.cols; c++) {
          const matchesInCol: { col: number; row: number }[] = [];
          for (let r = 0; r < config.rows; r++) {
            if (currentGrid[c][r] === sym.id) {
              matchesInCol.push({ col: c, row: r });
            }
          }
          if (matchesInCol.length > 0) {
            colsWithSymbol++;
            matchingPositionsInCols.push(matchesInCol);
          } else {
            break;
          }
        }

        if (colsWithSymbol >= 3 && sym.payouts[colsWithSymbol]) {
          const baseMultiplier = sym.payouts[colsWithSymbol];
          const wayCount = matchingPositionsInCols.reduce((acc, colMatches) => acc * colMatches.length, 1);
          const effectiveMultiplier = (baseMultiplier * stepMultiplier * wayCount) / 10;
          const winCents = Math.round((betCents * effectiveMultiplier) / 5);

          const flatPositions = matchingPositionsInCols.flat();
          flatPositions.forEach((p) => winningPositions.add(`${p.col},${p.row}`));

          stepWinningLines.push({
            lineIndex: cascadeIndex,
            symbolId: sym.id,
            count: colsWithSymbol,
            multiplier: effectiveMultiplier,
            winCents,
            positions: flatPositions,
          });
        }
      }

      if (stepWinningLines.length === 0) {
        if (cascadeIndex === 0) {
          cascadeSteps.push({
            grid: currentGrid.map((c) => [...c]),
            winningLines: [],
            stepMultiplier: 1,
            stepWinCents: 0,
          });
        }
        break;
      }

      const stepWin = stepWinningLines.reduce((acc, l) => acc + l.winCents, 0);
      totalWinCents += stepWin;

      cascadeSteps.push({
        grid: currentGrid.map((c) => [...c]),
        winningLines: stepWinningLines,
        stepMultiplier,
        stepWinCents: stepWin,
      });

      const nextGrid: string[][] = [];
      for (let c = 0; c < config.cols; c++) {
        const survivingSymbols: string[] = [];
        for (let r = config.rows - 1; r >= 0; r--) {
          if (!winningPositions.has(`${c},${r}`)) {
            survivingSymbols.unshift(currentGrid[c][r]);
          }
        }
        while (survivingSymbols.length < config.rows) {
          survivingSymbols.unshift(config.symbols[secureWeightedIndex(weights)].id);
        }
        nextGrid.push(survivingSymbols);
      }

      currentGrid = nextGrid;
      cascadeIndex++;
    }

    return {
      machine: 'morpheus',
      grid: cascadeSteps[0]?.grid || currentGrid,
      winningLines: cascadeSteps.flatMap((s) => s.winningLines),
      totalBetCents: betCents,
      totalWinCents: Math.min(totalWinCents, Math.floor(betCents * MORPHEUS_MAX_WIN_MULTIPLIER)),
      cascadeSteps,
      serverSeed,
      serverSeedHash,
    };
  }
}
