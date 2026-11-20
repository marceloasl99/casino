import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { secureRandomInt } from '../utils/rng';

export type WinRateKey =
  | 'roulette_color_even_odd'
  | 'roulette_dozen_column'
  | 'roulette_sixline'
  | 'roulette_corner'
  | 'roulette_street'
  | 'roulette_split'
  | 'roulette_straight'
  | 'blackjack_classic'
  | 'blackjack_multihand'
  | 'blackjack_surrender'
  | 'mines_sentinel'
  | 'mines_cyber_grid'
  | 'crash_bullet_time'
  | 'crash_overclock'
  | 'plinko_low'
  | 'plinko_medium'
  | 'plinko_high'
  | 'slots_red_pill'
  | 'slots_matrix_code'
  | 'slots_oracle'
  | 'slots_morpheus'
  | 'slots_cyber_fruits'
  | 'slots_neon_vault';

export interface WinRateSpec {
  key: WinRateKey;
  game: string;
  name: string;
  payoutLabel: string;
  naturalPercent: number;
  naturalNote: string;
  baseRtpPercent: number;
}

export const winRateSpecs: WinRateSpec[] = [
  {
    key: 'roulette_color_even_odd',
    game: 'Roleta',
    name: 'Cor / Par-Ímpar / Baixo-Alto (Preto, Vermelho, Par, Ímpar, 1-18, 19-36)',
    payoutLabel: '2×',
    naturalPercent: 48.65,
    naturalNote: '18/37 na Europeia (48,65% · base 48% → 28,80% com fator 60)',
    baseRtpPercent: 97.3,
  },
  {
    key: 'roulette_dozen_column',
    game: 'Roleta',
    name: 'Dúzia / Coluna (12 números)',
    payoutLabel: '3×',
    naturalPercent: 32.43,
    naturalNote: '12/37 na Europeia (32,43% → 19,46% com fator 60)',
    baseRtpPercent: 97.3,
  },
  {
    key: 'roulette_sixline',
    game: 'Roleta',
    name: 'Seisena (6 números)',
    payoutLabel: '6×',
    naturalPercent: 16.22,
    naturalNote: '6/37 na Europeia (16,22% → 9,73% com fator 60)',
    baseRtpPercent: 97.3,
  },
  {
    key: 'roulette_corner',
    game: 'Roleta',
    name: 'Quadra / Corner (4 números)',
    payoutLabel: '9×',
    naturalPercent: 10.81,
    naturalNote: '4/37 na Europeia (10,81% → 6,49% com fator 60)',
    baseRtpPercent: 97.3,
  },
  {
    key: 'roulette_street',
    game: 'Roleta',
    name: 'Rua / Street (3 números)',
    payoutLabel: '12×',
    naturalPercent: 8.11,
    naturalNote: '3/37 na Europeia (8,11% → 4,86% com fator 60)',
    baseRtpPercent: 97.3,
  },
  {
    key: 'roulette_split',
    game: 'Roleta',
    name: 'Cavalo / Split (2 números)',
    payoutLabel: '18×',
    naturalPercent: 5.41,
    naturalNote: '2/37 na Europeia (5,41% → 3,24% com fator 60)',
    baseRtpPercent: 97.3,
  },
  {
    key: 'roulette_straight',
    game: 'Roleta',
    name: 'Número Pleno (1 número)',
    payoutLabel: '36×',
    naturalPercent: 2.7,
    naturalNote: '1/37 na Europeia (2,70% → 1,62% com fator 60)',
    baseRtpPercent: 97.3,
  },
  {
    key: 'blackjack_classic',
    game: 'Blackjack',
    name: 'Mesa Clássica',
    payoutLabel: '2× (Natural 2,5×)',
    naturalPercent: 48.0,
    naturalNote: '~48% de vitória/empate na mesa (48% × 60 = 28,80%)',
    baseRtpPercent: 99.5,
  },
  {
    key: 'blackjack_multihand',
    game: 'Blackjack',
    name: 'Mesa Multi-Mãos',
    payoutLabel: '2× (Natural 2,5×)',
    naturalPercent: 48.0,
    naturalNote: '~48% de vitória/empate por mão (48% × 60 = 28,80%)',
    baseRtpPercent: 99.5,
  },
  {
    key: 'blackjack_surrender',
    game: 'Blackjack',
    name: 'Mesa Surrender',
    payoutLabel: '2× (Natural 2,5×)',
    naturalPercent: 48.0,
    naturalNote: '~48% de vitória/empate na mesa (48% × 60 = 28,80%)',
    baseRtpPercent: 99.5,
  },
  {
    key: 'mines_sentinel',
    game: 'Mines',
    name: 'Sentinel Grid',
    payoutLabel: 'Progressivo (97% / prob)',
    naturalPercent: 88.0,
    naturalNote: 'Probabilidade de cada casa segura multiplicada pelo fator (ex.: 3 minas: 88% × 60 = 52,8%)',
    baseRtpPercent: 97.0,
  },
  {
    key: 'mines_cyber_grid',
    game: 'Mines',
    name: 'Cyber Grid',
    payoutLabel: 'Progressivo (97% / prob)',
    naturalPercent: 88.0,
    naturalNote: 'Probabilidade de cada casa segura multiplicada pelo fator (ex.: 3 minas: 88% × 60 = 52,8%)',
    baseRtpPercent: 97.0,
  },
  {
    key: 'crash_bullet_time',
    game: 'Crash',
    name: 'Bullet Time',
    payoutLabel: '1,01× a 10.000×',
    naturalPercent: 50.0,
    naturalNote: 'Probabilidade de atingir 2×: 50% natural → 30,00% com fator 60 (lucro exato 40%)',
    baseRtpPercent: 100.0,
  },
  {
    key: 'crash_overclock',
    game: 'Crash',
    name: 'Overclock',
    payoutLabel: '1,01× a 10.000×',
    naturalPercent: 50.0,
    naturalNote: 'Probabilidade de atingir 2×: 50% natural → 30,00% com fator 60 (lucro exato 40%)',
    baseRtpPercent: 100.0,
  },
  {
    key: 'plinko_low',
    game: 'Plinko',
    name: 'Risco Baixo',
    payoutLabel: '0,5× a 16×',
    naturalPercent: 55.0,
    naturalNote: 'Quedas com prêmio >= 1× multiplicadas pelo fator',
    baseRtpPercent: 99.0,
  },
  {
    key: 'plinko_medium',
    game: 'Plinko',
    name: 'Risco Médio',
    payoutLabel: '0,3× a 110×',
    naturalPercent: 40.0,
    naturalNote: 'Quedas com prêmio >= 1× multiplicadas pelo fator',
    baseRtpPercent: 99.0,
  },
  {
    key: 'plinko_high',
    game: 'Plinko',
    name: 'Risco Alto',
    payoutLabel: '0,2× a 1.000×',
    naturalPercent: 25.0,
    naturalNote: 'Quedas com prêmio >= 1× multiplicadas pelo fator',
    baseRtpPercent: 99.0,
  },
  {
    key: 'slots_red_pill',
    game: 'Caça-níqueis',
    name: 'Red Pill / Blue Pill',
    payoutLabel: 'Até 100× por linha',
    naturalPercent: 18.0,
    naturalNote: 'Giros premiados multiplicados pelo fator (18% × 60 = 10,8%)',
    baseRtpPercent: 46.2,
  },
  {
    key: 'slots_matrix_code',
    game: 'Caça-níqueis',
    name: 'Matrix Code',
    payoutLabel: 'Até 300× por linha',
    naturalPercent: 22.0,
    naturalNote: 'Giros premiados multiplicados pelo fator (22% × 60 = 13,2%)',
    baseRtpPercent: 50.6,
  },
  {
    key: 'slots_oracle',
    game: 'Caça-níqueis',
    name: 'The Oracle',
    payoutLabel: 'Até 400× + giros grátis',
    naturalPercent: 28.0,
    naturalNote: 'Giros premiados multiplicados pelo fator (28% × 60 = 16,8%)',
    baseRtpPercent: 89.0,
  },
  {
    key: 'slots_morpheus',
    game: 'Caça-níqueis',
    name: 'Morpheus MegaWays',
    payoutLabel: 'Cascatas até 500×',
    naturalPercent: 30.0,
    naturalNote: 'Giros premiados multiplicados pelo fator (30% × 60 = 18,0%)',
    baseRtpPercent: 94.0,
  },
  {
    key: 'slots_cyber_fruits',
    game: 'Caça-níqueis',
    name: 'Cyber Fruits',
    payoutLabel: 'Até 324× por linha',
    naturalPercent: 25.0,
    naturalNote: 'Giros premiados multiplicados pelo fator (25% × 60 = 15,0%)',
    baseRtpPercent: 94.0,
  },
  {
    key: 'slots_neon_vault',
    game: 'Caça-níqueis',
    name: 'Neon Vault',
    payoutLabel: 'Até 413× por linha',
    naturalPercent: 25.0,
    naturalNote: 'Giros premiados multiplicados pelo fator (25% × 60 = 15,0%)',
    baseRtpPercent: 94.0,
  },
];

export type WinRatesMap = Record<WinRateKey, number>;

const DEFAULT_RATE = process.env.MATRIX_TEST_NATURAL_ODDS === 'true' ? 100 : 60;

export const DEFAULT_WIN_RATES: WinRatesMap = winRateSpecs.reduce((acc, spec) => {
  acc[spec.key] = DEFAULT_RATE;
  return acc;
}, {} as WinRatesMap);

const ratesPath = path.resolve(process.env.WIN_RATES_FILE || 'win-rates.json');

function sanitizeRates(input: unknown, fallback: WinRatesMap = DEFAULT_WIN_RATES): WinRatesMap {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Informe um objeto com as taxas de acerto por jogo.');
  }
  const obj = input as Record<string, unknown>;
  const result = { ...fallback };
  for (const spec of winRateSpecs) {
    if (obj[spec.key] === undefined) continue;
    const val = Number(obj[spec.key]);
    if (!Number.isFinite(val) || val < 0 || val > 100) {
      throw new Error(`Taxa inválida para "${spec.game} · ${spec.name}": informe um valor entre 0 e 100.`);
    }
    result[spec.key] = Math.round(val * 100) / 100;
  }
  return result;
}

function loadInitialRates(): WinRatesMap {
  if (process.env.MATRIX_TEST_NATURAL_ODDS === 'true') {
    return { ...DEFAULT_WIN_RATES };
  }
  try {
    if (fs.existsSync(ratesPath)) {
      const parsed = JSON.parse(fs.readFileSync(ratesPath, 'utf8'));
      return sanitizeRates(parsed, DEFAULT_WIN_RATES);
    }
  } catch (err: any) {
    console.warn('[WIN_RATES] Falha ao ler win-rates.json, usando padrão 60%:', err?.message);
  }
  return { ...DEFAULT_WIN_RATES };
}

let liveWinRates: WinRatesMap = loadInitialRates();

export function getWinRates(): Readonly<WinRatesMap> {
  return liveWinRates;
}

export function updateWinRates(input: unknown): WinRatesMap {
  const next = sanitizeRates(input, liveWinRates);
  liveWinRates = next;
  const tmp = ratesPath + '.' + randomUUID();
  try {
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(tmp, ratesPath);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  return { ...liveWinRates };
}

/** Sorteia com base no fator (0 a 100). Retorna true se o prêmio natural do cliente é mantido. */
export function rollWinRate(percent: number): boolean {
  if (percent >= 100) return true;
  if (percent <= 0) return false;
  const threshold = Math.round(percent * 100);
  return secureRandomInt(1, 10000) <= threshold;
}
