// Mede o retorno ao jogador de cada jogo a partir dos motores do backend, sem banco e sem servidor.
// Os números de docs/jogos.md e docs/banca.md saem daqui: rode de novo depois de mexer em tabela de prêmios,
// pesos de símbolos ou parâmetros de pagamento.
//
// Uso (na raiz do repositório, depois de `npm ci` em backend/):
//   backend/node_modules/.bin/tsx scripts/measure_returns.ts            # 300 mil giros por máquina (~15 s)
//   backend/node_modules/.bin/tsx scripts/measure_returns.ts 1500000    # 1,5 milhão, como na documentação
//
// Parâmetros de pagamento: os padrões do projeto, ou os do arquivo apontado por GAME_ODDS_FILE.
// Caça-níqueis são simulados (o resultado varia alguns décimos entre execuções); Plinko e Mines são calculados
// de forma exata; o Crash traz a fórmula e uma simulação para conferência. O blackjack não é medido: o retorno
// depende das decisões do jogador.
import { randomBytes } from 'node:crypto';
import { gameOdds } from '../backend/src/config/gameOdds';
import { SlotsEngine, SLOT_CONFIGS, SlotMachineType } from '../backend/src/modules/games/slots/slots.engine';
import { PLINKO_PAYOUTS } from '../backend/src/modules/games/plinko/plinko.engine';
import { MinesEngine } from '../backend/src/modules/games/mines/mines.engine';
import { CrashEngine } from '../backend/src/modules/games/crash/crash.engine';

const spins = Number(process.argv[2] || 300_000);
if (!Number.isInteger(spins) || spins < 1000) {
  console.error('Informe a quantidade de giros por máquina (inteiro, 1000 ou mais).');
  process.exit(2);
}
const percent = (value: number) => (value * 100).toFixed(2).replace('.', ',') + '%';
const times = (value: number, digits = 2) => value.toLocaleString('pt-BR', { maximumFractionDigits: digits }) + '×';

console.log('Parâmetros de pagamento em uso:', JSON.stringify(gameOdds));

// ── Caça-níqueis ────────────────────────────────────────────────────────────
// Aposta de 20,00 MXC: divide sem resto pelas 5 e pelas 20 linhas. As rodadas grátis do Oracle entram na conta
// como no servidor: giram com a aposta que as gerou e não custam nada.
const bet = 2000;
console.log(`\nCaça-níqueis: ${spins.toLocaleString('pt-BR')} giros pagos por máquina (sem os 2% do jackpot)`);
console.log('máquina        retorno   giros com prêmio   maior prêmio visto   reservado pela banca   acima do reservado');
for (const machine of Object.keys(SLOT_CONFIGS) as SlotMachineType[]) {
  const reserved = SlotsEngine.maxWinCents(machine, bet);
  let staked = 0, won = 0, free = 0, played = 0, hits = 0, biggest = 0, above = 0;
  for (let paid = 0; paid < spins;) {
    if (free > 0) free--; else { staked += bet; paid++; }
    const result = SlotsEngine.spin(machine, bet);
    played++;
    won += result.totalWinCents;
    if (result.totalWinCents > 0) hits++;
    if (result.totalWinCents > biggest) biggest = result.totalWinCents;
    if (result.totalWinCents > reserved) above++;
    if (result.freeSpinsWon) free += result.freeSpinsWon;
  }
  console.log(
    machine.padEnd(14), percent(won / staked).padStart(7), percent(hits / played).padStart(18),
    times(biggest / bet, 1).padStart(20), times(reserved / bet).padStart(22), String(above).padStart(20),
  );
}

// ── Plinko: valor exato pela distribuição binomial das faixas ────────────────
const combinations = (n: number, k: number) => { let total = 1; for (let i = 1; i <= k; i++) total = total * (n - k + i) / i; return total; };
console.log('\nPlinko (cálculo exato)');
console.log('fileiras  risco    retorno   maior faixa   menor faixa');
for (const rows of [8, 12, 16]) {
  for (const risk of ['low', 'medium', 'high'] as const) {
    const table = PLINKO_PAYOUTS[rows][risk];
    const expected = table.reduce((sum, multiplier, slot) => sum + multiplier * combinations(rows, slot) / 2 ** rows, 0);
    console.log(String(rows).padStart(8), ' ' + risk.padEnd(7), percent(expected).padStart(8), times(Math.max(...table)).padStart(13), times(Math.min(...table)).padStart(13));
  }
}

// ── Mines: retorno de retirar depois de k casas = multiplicador(k) × chance de abrir k casas seguras ──
let lowest = { value: Infinity, at: '' }, highest = { value: 0, at: '' }, top = 0;
for (let mines = 1; mines <= 24; mines++) {
  for (let tiles = 1; tiles <= 25 - mines; tiles++) {
    let chance = 1;
    for (let i = 0; i < tiles; i++) chance *= (25 - mines - i) / (25 - i);
    const multiplier = MinesEngine.calculateMultiplier(tiles, mines, gameOdds.mines);
    const expected = multiplier * chance;
    const at = `${mines} minas, retirada depois de ${tiles} casas`;
    if (expected < lowest.value) lowest = { value: expected, at };
    if (expected > highest.value) highest = { value: expected, at };
    if (multiplier > top) top = multiplier;
  }
}
console.log('\nMines (cálculo exato)');
console.log('menor retorno:', percent(lowest.value), `(${lowest.at})`);
console.log('maior retorno:', percent(highest.value), `(${highest.at})`);
console.log('maior multiplicador da tabela:', times(top, 0));

// ── Crash: a retirada em m× é paga quando o ponto de queda passa de m ────────
const rounds = Math.min(spins, 1_000_000);
const points: number[] = [];
for (let i = 0; i < rounds; i++) points.push(CrashEngine.generateCrashPoint(randomBytes(32).toString('hex'), 'matrix-default', gameOdds.crash));
console.log(`\nCrash: fórmula e ${rounds.toLocaleString('pt-BR')} rodadas simuladas`);
console.log('retirada em   rodadas pagas   retorno simulado   retorno pela fórmula');
for (const target of [1.01, 1.5, 2, 5, 10, 100]) {
  const paid = points.filter((point) => point > target).length / rounds;
  console.log(times(target).padStart(11), percent(paid).padStart(15), percent(paid * target).padStart(18), percent(target * 0.97 / (target + 0.01)).padStart(22));
}
console.log('queda imediata em 1,00×:', percent(points.filter((point) => point === 1).length / rounds));
