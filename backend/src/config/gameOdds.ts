import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import defaults from './game-odds.json';

type Game = keyof typeof defaults;
export const oddsSpecs = {
  blackjack: { name: 'Blackjack', label: 'Retorno total do blackjack natural (×)', min: 2, max: 2.5, step: 0.1, formula: 'Natural vencedor devolve aposta × fator. Empate devolve a aposta. O retorno médio depende das decisões do jogador.' },
  roulette: { name: 'Roleta', label: 'Retorno total do número pleno (×)', min: 30, max: 36, step: 1, formula: 'RTP do pleno = fator / 37 na europeia e rápida, ou fator / 38 na americana. As demais apostas seguem a tabela da mesa.' },
  mines: { name: 'Mines', label: 'Numerador do multiplicador (%)', min: 90, max: 99, step: 1, formula: 'Multiplicador = (percentual / 100) / probabilidade de abrir todas as casas escolhidas com segurança, truncado a 2 casas e com piso de 1,01×.' },
  crash: { name: 'Crash', label: 'Teto do ponto de queda (×)', min: 2, max: 10000, step: 1, formula: 'Para U uniforme, queda em 1× se U < 0,03. Caso contrário, 0,97 / (1 − U), truncado a 2 casas, entre 1,01× e o teto. A retirada precisa ocorrer antes da queda.' },
  plinko: { name: 'Plinko', label: 'Escala da tabela de prêmios (%)', min: 50, max: 100, step: 1, formula: 'Cada faixa paga o multiplicador base × escala / 100. RTP por tabela = soma dos multiplicadores ponderados pelas probabilidades binomiais das faixas.' },
  slots: { name: 'Caça-níqueis', label: 'Escala dos prêmios de símbolos (%)', min: 50, max: 100, step: 1, formula: 'Os multiplicadores de símbolos da máquina são multiplicados pela escala / 100. Linhas e cascatas usam a tabela resultante. O bônus scatter do Oracle tem pagamento separado.' },
} satisfies Record<Game, {name: string; label: string; min: number; max: number; step: number; formula: string}>;

export function validateOdds(input: unknown): typeof defaults {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== Object.keys(defaults).length) throw new Error('Informe um valor para cada jogo.');
  const result = { ...defaults };
  for (const key of Object.keys(defaults) as Game[]) {
    const value = (input as Record<Game, unknown>)[key];
    const { min, max, step, name } = oddsSpecs[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || Math.abs(value / step - Math.round(value / step)) > 1e-8) throw new Error('Valor inválido para ' + name);
    result[key] = value;
  }
  return result;
}

const rulesPath = path.resolve(process.env.GAME_ODDS_FILE || 'game-odds.json');
export function savedOdds() {
  return validateOdds(fs.existsSync(rulesPath) ? JSON.parse(fs.readFileSync(rulesPath, 'utf8')) : defaults);
}
export const gameOdds = Object.freeze(savedOdds());
export function stageOdds(input: unknown) {
  const rules = validateOdds(input);
  const temporary = rulesPath + '.' + randomUUID();
  try {
    fs.writeFileSync(temporary, JSON.stringify(rules, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(temporary, rulesPath);
  } finally { fs.rmSync(temporary, { force: true }); }
  return rules;
}
