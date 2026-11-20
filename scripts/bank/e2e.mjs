// Teste de integração da banca: backend real + Postgres/Redis de teste, com apostas em saldo REAL.
// Confere que nenhum prêmio sai sem saldo reservado, a repartição do lucro, os limites por rodada em cada jogo,
// o teto de Mines e Crash, o jackpot formado só por contribuições, as operações do administrador e a devolução
// de rodadas interrompidas.
// Uso: MATRIX_TEST_DATABASE_URL=postgresql://.../matrix_test MATRIX_TEST_REDIS_URL=redis://127.0.0.1:6379/5 node scripts/bank/e2e.mjs
// O banco precisa ter "test" no nome e as migrations aplicadas. O teste zera a banca desse banco. Nunca aponte para produção.
import { spawn, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { startMock } from '../nano-cashier/mock-nano.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const RELEASE_DIR = process.env.MATRIX_TEST_BACKEND_DIR || '';
const BACKEND = RELEASE_DIR || path.resolve(here, '../../backend');
const DB = process.env.MATRIX_TEST_DATABASE_URL;
const REDIS = process.env.MATRIX_TEST_REDIS_URL;
if (!DB || !REDIS) { console.error('Defina MATRIX_TEST_DATABASE_URL e MATRIX_TEST_REDIS_URL.'); process.exit(2); }
if (!/test/i.test(new URL(DB).pathname)) { console.error('Recusado: o nome do banco precisa conter "test".'); process.exit(2); }

const MOCK_PORT = Number(process.env.MATRIX_TEST_MOCK_PORT || 18082);
const API_PORT = Number(process.env.MATRIX_TEST_API_PORT || 13902);
const API = `http://127.0.0.1:${API_PORT}/api`;
const sql = (query) => execFileSync('psql', [DB.replace(/\?.*$/, ''), '-At', '-c', query], { encoding: 'utf8' }).trim();
const hex32 = () => randomBytes(16).toString('hex');
let passed = 0;
const ok = (name) => { passed++; console.log(' ✔ ' + name); };

async function call(route, { method = 'POST', body, token } = {}) {
  const res = await fetch(API + route, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
const codeFor = (email) => sql(`SELECT body FROM "EmailMessage" WHERE "to"='${email}' AND purpose='VERIFY_EMAIL' ORDER BY "createdAt" DESC LIMIT 1`).match(/\b(\d{6})\b/)[1];
const clearLimits = () => {
  const keys = execFileSync('redis-cli', ['-u', REDIS, '--scan', '--pattern', '*limit:*'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  if (keys.length) execFileSync('redis-cli', ['-u', REDIS, 'del', ...keys]);
};

const mock = await startMock(MOCK_PORT);
const env = {
  ...process.env, DATABASE_URL: DB + (DB.includes('?') ? '' : '?schema=public'), REDIS_URL: REDIS,
  JWT_SECRET: randomBytes(24).toString('hex'), PORT: String(API_PORT), BIND_HOST: '127.0.0.1',
  FRONTEND_URL: 'http://localhost', NODE_ENV: 'development',
  // Apostas com saldo real ligadas; o "nó" é o simulador local e o caixa não é usado neste teste.
  NANO_NETWORK: 'live', NANO_RPC_URL: `http://127.0.0.1:${MOCK_PORT}`, NANO_WALLET_ID: 'ab'.repeat(32),
  ALLOW_REAL_BETTING: 'true', NANO_ALLOW_HTTP_LIVE: 'true', NANO_SIMULATOR: 'false',
  TEMP_ADMIN_NO_AUTH: 'false', DISABLE_TEMP_ADMIN: 'false', SMTP_HOST: '', EMAIL_KEEP_BODY: 'true',
  CRYPTO_ENV_FILE: path.join(os.tmpdir(), `matrix-bank-e2e-${process.pid}.env`),
};
let child;
let serverLog = '';
async function startBackend() {
  serverLog = '';
  child = RELEASE_DIR
    ? spawn('node', ['dist/main.js'], { cwd: BACKEND, env, stdio: ['ignore', 'pipe', 'pipe'] })
    : spawn('./node_modules/.bin/tsx', ['src/main.ts'], { cwd: BACKEND, env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (chunk) => { serverLog += chunk; });
  child.stderr.on('data', (chunk) => { serverLog += chunk; });
  for (let i = 0; ; i++) {
    try { if ((await fetch(API + '/health')).ok) break; } catch {}
    if (i > 120) throw new Error('backend não subiu\n' + serverLog.slice(-2000));
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  // A banca abre logo depois de o servidor começar a escutar.
  for (let i = 0; i < 40 && !/\[BANCA\] (Saldo de prêmios|Falha)/.test(serverLog); i++) await new Promise((resolve) => setTimeout(resolve, 250));
}
async function stopBackend() {
  const done = new Promise((resolve) => child.once('exit', resolve));
  child.kill('SIGTERM');
  await done;
}

try {
  // Banca e apostas reais deste banco de teste zeradas: a banca abre do zero, sem lucro nem saldo de prêmios.
  sql(`DELETE FROM "BankEntry"; DELETE FROM "HouseBank"; UPDATE "GameSession" SET "bankReserve"=0, status='COMPLETED' WHERE status='ACTIVE';
       DELETE FROM "CreditLedger" WHERE mode='REAL' AND "eventType" IN ('GAME_STAKE','GAME_RESULT')`);
  execFileSync('redis-cli', ['-u', REDIS, 'del', 'jackpot:slots:REAL']);
  await startBackend();
  clearLimits();
  const tag = Date.now().toString(36);
  const password = 'Senha-forte-1';
  const account = async (name) => {
    const email = `${name}_${tag}@exemplo.test`;
    let r = await call('/auth/register', { body: { username: `${name}_${tag}`, email, password } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const id = r.body.user.id;
    r = await call('/auth/email/confirm', { body: { code: codeFor(email) }, token: r.body.token });
    assert.equal(r.status, 200);
    return { id, username: `${name}_${tag}` };
  };
  const player = await account('jogador');
  const boss = await account('dona');
  sql(`UPDATE "User" SET role='ADMIN' WHERE id='${boss.id}'`);
  sql(`UPDATE "Wallet" SET "realBalance"=10000000 WHERE "userId"='${player.id}'`);
  const token = (await call('/auth/login', { body: { username: player.username, password } })).body.token;
  const admin = (await call('/auth/login', { body: { username: boss.username, password } })).body.token;
  const bank = async () => (await call('/admin/bank', { method: 'GET', token: admin })).body;
  const wallet = () => BigInt(sql(`SELECT "realBalance" FROM "Wallet" WHERE "userId"='${player.id}'`));
  const reservedInSessions = () => Number(sql(`SELECT coalesce(sum("bankReserve"),0) FROM "GameSession" WHERE status='ACTIVE'`));
  const play = (route, body) => call('/games' + route, { body: { mode: 'REAL', ...body }, token });
  const mxc = (cents) => (cents / 100).toFixed(2);

  console.log('Acesso');
  let r = await call('/admin/bank', { method: 'GET' });
  assert.equal(r.status, 401);
  r = await call('/admin/bank', { method: 'GET', token });
  assert.equal(r.status, 403);
  let b = await bank();
  assert.equal(b.prizePoolCents, 0); assert.equal(b.retainedCents, 0); assert.equal(b.retainPercent, 40); assert.equal(b.maxRoundPercent, 25);
  ok('a banca só aparece para administradores; começa vazia, com retenção de 40% e limite de 25% por rodada');

  console.log('Sem saldo de prêmios não há aposta com saldo real');
  const before = wallet();
  r = await play('/plinko/drop', { betCents: 100, rows: 8, risk: 'low' });
  assert.equal(r.status, 409); assert.equal(r.body.code, 'BANK_LIMIT');
  r = await play('/roulette/spin', { variant: 'european', bets: [{ type: 'red', amountCents: 100 }] });
  assert.equal(r.status, 409);
  r = await play('/slots/spin', { machine: 'red_pill', betCents: 100 });
  assert.equal(r.status, 409);
  r = await play('/mines/start', { betCents: 100, mineCount: 3, requestId: hex32() });
  assert.equal(r.status, 409);
  r = await play('/crash/start', { betCents: 100 });
  assert.equal(r.status, 409);
  r = await play('/blackjack/deal', { variant: 'classic', betsCents: [100] });
  assert.equal(r.status, 409);
  assert.equal(wallet(), before); assert.equal(sql(`SELECT count(*) FROM "GameSession" WHERE "userId"='${player.id}' AND mode='REAL'`), '0');
  ok('os seis jogos recusam a aposta, nada é debitado e nenhuma rodada fica aberta');
  r = await call('/games/plinko/drop', { body: { mode: 'DEMO', betCents: 100, rows: 8, risk: 'low' }, token });
  assert.equal(r.status, 200); ok('o modo demonstração não depende da banca');

  console.log('Aporte e limite por rodada');
  r = await call('/admin/bank/allocate', { body: { amountMxc: 1000, note: 'aporte inicial de teste' }, token: admin });
  assert.equal(r.status, 200); assert.equal(r.body.prizePoolCents, 100000); assert.equal(r.body.roundLimitCents, 25000);
  r = await play('/plinko/drop', { betCents: 100, rows: 16, risk: 'high' });
  assert.equal(r.status, 409); assert.equal(r.body.maxBetCents, 25); assert.match(r.body.error, /Máximo agora: 0,25 MXC/);
  ok('Plinko de 1.000×: com limite de 250,00 MXC por rodada a aposta máxima é 0,25 MXC, e a mensagem diz isso');
  let state = await bank();
  r = await play('/plinko/drop', { betCents: 25, rows: 16, risk: 'high' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  b = await bank();
  assert.equal(b.reservedCents, 0);
  assert.equal(b.prizePoolCents + b.retainedCents - state.prizePoolCents - state.retainedCents, 25 - r.body.result.payoutCents);
  ok('aposta dentro do limite é aceita; depois do giro a reserva volta a zero e a banca muda exatamente em aposta − prêmio');

  console.log('Repartição do lucro (Mines, com resultado escolhido pelo teste)');
  // Zera o resultado acumulado para os números ficarem redondos.
  sql(`UPDATE "HouseBank" SET "prizePool"=100000, retained=0, "gameResult"=0, "peakResult"=0`);
  const mines = async (betCents, mineCount, safeReveals, thenMine) => {
    const id = hex32();
    let step = await play('/mines/start', { betCents, mineCount, requestId: id });
    assert.equal(step.status, 200, JSON.stringify(step.body));
    const placed = JSON.parse(sql(`SELECT state->'minePositions' FROM "GameSession" WHERE id='${id}'`));
    const safe = Array.from({ length: 25 }, (_, tile) => tile).filter((tile) => !placed.includes(tile));
    for (let i = 0; i < safeReveals; i++) {
      step = await play('/mines/reveal', { sessionId: id, tileIndex: safe[i] });
      if (step.status !== 200) return { id, step, safe, placed };
    }
    if (thenMine) step = await play('/mines/reveal', { sessionId: id, tileIndex: placed[0] });
    return { id, step, safe, placed };
  };
  let round = await mines(1000, 3, 0, true);
  assert.equal(round.step.body.session.status, 'LOST');
  b = await bank();
  assert.equal(b.retainedCents, 400); assert.equal(b.prizePoolCents, 100600); assert.equal(b.peakResultCents, 1000);
  ok('casa ganha 10,00: 40% (4,00) ficam retidos e 60% (6,00) vão para o saldo de prêmios');
  round = await mines(1000, 3, 1, false);
  assert.equal((await bank()).reservedCents, 100); assert.equal(reservedInSessions(), 100);
  r = await play('/mines/cashout', { sessionId: round.id });
  assert.equal(r.body.session.payoutCents, 1100);
  b = await bank();
  assert.equal(b.prizePoolCents, 100500); assert.equal(b.retainedCents, 400); assert.equal(b.reservedCents, 0);
  ok('jogador ganha 1,00 líquido: sai inteiro do saldo de prêmios; o retido não é tocado; a reserva da rodada aberta era 1,00');
  round = await mines(1000, 3, 0, true);
  b = await bank();
  assert.equal(b.prizePoolCents, 101140); assert.equal(b.retainedCents, 760); assert.equal(b.gameResultCents, 1900); assert.equal(b.peakResultCents, 1900);
  ok('casa ganha 10,00 de novo: primeiro repõe o 1,00 que o saldo de prêmios pagou; os 9,00 de lucro novo são repartidos 40/60');

  console.log('Teto da rodada no Mines');
  round = await mines(10000, 12, 1, false);
  assert.equal(round.step.status, 200);
  b = await bank();
  assert.equal(b.reservedCents, 8600);
  r = await play('/mines/reveal', { sessionId: round.id, tileIndex: round.safe[1] });
  assert.equal(r.status, 409); assert.equal(r.body.code, 'BANK_LIMIT'); assert.match(r.body.error, /Retire para receber 186,00 MXC/);
  assert.deepEqual(JSON.parse(sql(`SELECT state->'minePositions' FROM "GameSession" WHERE id='${round.id}'`)), round.placed);
  r = await play('/mines/cashout', { sessionId: round.id });
  assert.equal(r.body.session.payoutCents, 18600);
  assert.equal((await bank()).reservedCents, 0);
  ok('quando a casa seguinte não cabe na banca a rodada para de crescer, as minas não mudam e o jogador retira o acumulado');

  console.log('Teto da rodada no Crash');
  b = await bank();
  r = await play('/crash/start', { betCents: 5000 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const cap = r.body.session.autoCashoutMultiplier;
  assert.equal(r.body.session.cashoutCapped, true);
  assert.equal(cap, Math.floor(((5000 + b.roundLimitCents) / 5000) * 100) / 100);
  const reserved = (await bank()).reservedCents;
  assert.ok(reserved <= b.roundLimitCents && reserved === Math.floor(5000 * Math.round(cap * 100) / 100) - 5000);
  const crashId = r.body.session.sessionId;
  for (let i = 0; i < 80; i++) {
    r = await call('/games/crash/sync', { body: { sessionId: crashId }, token });
    if (r.body.session?.isGameOver) break;
    await new Promise((resolve) => setTimeout(resolve, 700));
  }
  assert.equal(r.body.session.isGameOver, true);
  assert.ok(r.body.session.payoutCents <= 5000 + b.roundLimitCents);
  assert.equal((await bank()).reservedCents, 0);
  ok(`Crash sem retirada automática nasce com retirada em ${cap}× (o que a banca cobre); o prêmio nunca passa do reservado`);
  r = await play('/crash/start', { betCents: b.roundLimitCents * 2 });
  assert.equal(r.status, 409); ok('Crash recusa a aposta quando a banca não cobre nem 2×');

  console.log('Roleta, blackjack e caça-níqueis');
  b = await bank();
  const tooMuch = Math.ceil(b.roundLimitCents / 35) + 100;
  r = await play('/roulette/spin', { variant: 'european', bets: [{ type: 'straight', value: 7, amountCents: tooMuch }] });
  assert.equal(r.status, 409); assert.match(r.body.error, /Total apostado acima do limite/);
  r = await play('/roulette/spin', { variant: 'european', bets: [{ type: 'straight', value: 7, amountCents: 100 }, { type: 'red', amountCents: 100 }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let after = await bank();
  assert.equal(after.gameResultCents - b.gameResultCents, 200 - r.body.spinResult.totalWinCents);
  ok('roleta: aposta em número pleno acima do limite é recusada; dentro do limite, a banca registra aposta − prêmio');

  r = await play('/blackjack/deal', { variant: 'classic', betsCents: [Math.ceil(after.roundLimitCents / 1.5) + 200] });
  assert.equal(r.status, 409);
  b = await bank();
  r = await play('/blackjack/deal', { variant: 'classic', betsCents: [1000] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  if (!r.body.session.isGameOver) {
    assert.equal((await bank()).reservedCents, 1500);
    r = await call('/games/blackjack/action', { body: { action: 'stand' }, token });
    assert.equal(r.body.session.isGameOver, true);
  }
  after = await bank();
  const handWin = r.body.session.hands.reduce((sum, hand) => sum + hand.payoutCents, 0);
  assert.equal(after.reservedCents, 0); assert.equal(after.gameResultCents - b.gameResultCents, 1000 - handWin);
  ok('blackjack: reserva de 1,5× a aposta enquanto a mão está aberta; ao fechar, reserva zerada e resultado lançado');

  b = await bank();
  r = await play('/slots/spin', { machine: 'neon_vault', betCents: 1000 });
  assert.equal(r.status, 409); assert.ok(r.body.maxBetCents > 0 && r.body.maxBetCents < 1000);
  const slotBet = Math.max(1, Math.floor(Math.min(50, r.body.maxBetCents) * 0.9));
  r = await play('/slots/spin', { machine: 'neon_vault', betCents: slotBet });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  after = await bank();
  const contribution = Math.max(1, Math.round(slotBet * 0.02));
  assert.equal(after.jackpotPotCents - b.jackpotPotCents, contribution);
  assert.equal(after.gameResultCents - b.gameResultCents, slotBet - contribution - r.body.spinResult.totalWinCents);
  assert.equal(r.body.jackpot.jackpotCents, Math.floor(after.jackpotPotCents * 0.7));
  r = await call('/games/slots/jackpot?mode=REAL', { method: 'GET' });
  ok(`caça-níqueis: 2% do giro (${mxc(contribution)} MXC) vão para o pote do jackpot, que fica fora do saldo de prêmios; o prêmio exibido é 70% do pote`);

  console.log('Jackpot real pago só com o que há no pote');
  sql(`UPDATE "HouseBank" SET "jackpotPot"=50000, "peakResult"="gameResult", "retainPercent"=40`);
  const poolBefore = (await bank()).prizePoolCents;
  // Fecha um giro com acerto direto no serviço da banca, pela mesma função que o giro usa.
  const sessionId = sql(`INSERT INTO "GameSession" (id, "userId", "gameType", variant, mode, status) VALUES (gen_random_uuid(), '${player.id}', 'SLOTS', 'red_pill', 'REAL', 'ACTIVE') RETURNING id`).split('\n')[0];
  const [runner, tree] = RELEASE_DIR ? ['node', 'dist'] : ['./node_modules/.bin/tsx', 'src'];
  const hit = execFileSync(runner, ['-e', `
    process.env.DATABASE_URL = ${JSON.stringify(env.DATABASE_URL)}; process.env.REDIS_URL = ${JSON.stringify(REDIS)}; process.env.JWT_SECRET = 'x'.repeat(40);
    const prisma = require('./${tree}/utils/db').default; const { BankService } = require('./${tree}/modules/bank/bank.service');
    prisma.$transaction((tx) => BankService.settle(tx, ${JSON.stringify(sessionId)}, 100n, 0n, { contribution: 2n, hit: true }))
      .then((out) => { console.log(JSON.stringify({ prize: Number(out.jackpotPrize), pot: Number(out.jackpotPot) })); process.exit(0); });
  `], { cwd: BACKEND, encoding: 'utf8' });
  const paid = JSON.parse(hit.trim().split('\n').pop());
  assert.equal(paid.prize, Math.floor(50002 * 0.7)); assert.equal(paid.pot, 50002 - paid.prize);
  b = await bank();
  assert.equal(b.jackpotPotCents, paid.pot); assert.equal(b.prizePoolCents - poolBefore, 98 - Math.floor(98 * 0.4));
  sql(`UPDATE "GameSession" SET status='COMPLETED' WHERE id='${sessionId}'`);
  ok('acerto do jackpot: o vencedor leva 70% do pote, os 30% restantes ficam como ponto de partida do próximo, e o saldo de prêmios não paga nada');

  console.log('Operações do administrador');
  b = await bank();
  r = await call('/admin/bank/withdraw', { body: { amountMxc: (b.freeCents + 100) / 100 }, token: admin });
  assert.equal(r.status, 400); assert.match(r.body.error, /saldo livre/);
  r = await call('/admin/bank/retained-to-pool', { body: { amountMxc: 1 }, token: admin });
  assert.equal(r.status, 200); assert.equal(r.body.retainedCents, b.retainedCents - 100); assert.equal(r.body.prizePoolCents, b.prizePoolCents + 100);
  r = await call('/admin/bank/withdraw-retained', { body: { amountMxc: 2, note: 'retirada de lucro' }, token: admin });
  assert.equal(r.status, 200); assert.equal(r.body.retainedCents, b.retainedCents - 300);
  r = await call('/admin/bank/withdraw-retained', { body: { amountMxc: 999999 }, token: admin });
  assert.equal(r.status, 400);
  r = await call('/admin/bank/config', { method: 'PUT', body: { retainPercent: 140 }, token: admin });
  assert.equal(r.status, 400);
  r = await call('/admin/bank/config', { method: 'PUT', body: { retainPercent: 50, maxRoundPercent: 50 }, token: admin });
  assert.equal(r.status, 200); assert.equal(r.body.retainPercent, 50); assert.equal(r.body.roundLimitCents, Math.floor(r.body.freeCents / 2));
  assert.ok(r.body.entries.some((entry) => entry.kind === 'ALLOCATE' && entry.actor === boss.username && entry.note === 'aporte inicial de teste'));
  assert.ok(r.body.entries.some((entry) => entry.kind === 'CONFIG' && /Retenção do lucro: 50%/.test(entry.note)));
  r = await call('/admin/bank/allocate', { body: { amountMxc: 5 }, token });
  assert.equal(r.status, 403);
  ok('retirada limitada ao saldo livre, retido para prêmios, saque do lucro, percentuais validados e tudo no extrato com o nome de quem fez');

  console.log('Rodada interrompida por reinício do backend');
  b = await bank();
  const walletBefore = wallet();
  for (;;) {
    r = await play('/blackjack/deal', { variant: 'classic', betsCents: [1000] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    if (!r.body.session.isGameOver) break;
  }
  const open = r.body.session.sessionId;
  assert.equal((await bank()).reservedCents, 1500);
  const walletOpen = wallet();
  sql(`UPDATE "GameSession" SET "createdAt" = now() - interval '5 minutes' WHERE id='${open}'`);
  await stopBackend();
  await startBackend();
  assert.equal(sql(`SELECT status FROM "GameSession" WHERE id='${open}'`), 'CANCELLED');
  assert.equal(wallet(), walletOpen + 1000n);
  after = await bank();
  assert.equal(after.reservedCents, 0); assert.equal(reservedInSessions(), 0);
  ok('mão de blackjack que ficou aberta no reinício: aposta devolvida ao jogador e reserva solta na banca');

  console.log('Apostas concorrentes de vários jogadores');
  clearLimits();
  const others = [];
  for (const name of ['rapido', 'sortudo', 'teimoso']) {
    const other = await account(name);
    sql(`UPDATE "Wallet" SET "realBalance"=5000000 WHERE "userId"='${other.id}'`);
    others.push((await call('/auth/login', { body: { username: other.username, password } })).body.token);
  }
  const start = await bank();
  const ledgerBefore = sql(`SELECT coalesce(sum("amountDelta"),0) FROM "CreditLedger" WHERE mode='REAL' AND "eventType" IN ('GAME_STAKE','GAME_RESULT')`);
  const bets = [
    (cents) => ['/plinko/drop', { betCents: cents, rows: 12, risk: 'high' }],
    (cents) => ['/plinko/drop', { betCents: cents * 20, rows: 8, risk: 'low' }],
    (cents) => ['/roulette/spin', { variant: 'european', bets: [{ type: 'straight', value: 17, amountCents: cents * 5 }, { type: 'black', amountCents: cents * 30 }] }],
    (cents) => ['/slots/spin', { machine: 'red_pill', betCents: cents * 2 }],
    (cents) => ['/slots/spin', { machine: 'morpheus', betCents: cents }],
  ];
  let accepted = 0, refused = 0;
  await Promise.all(others.map(async (playerToken, who) => {
    for (let i = 0; i < 42; i++) {
      const [route, body] = bets[(i + who) % bets.length](5 + ((i * 7 + who * 3) % 40));
      const out = await call('/games' + route, { body: { mode: 'REAL', ...body }, token: playerToken });
      if (out.status === 200) accepted++;
      else { assert.equal(out.status, 409, JSON.stringify(out.body)); assert.equal(out.body.code, 'BANK_LIMIT'); refused++; }
    }
  }));
  const end = await bank();
  const ledgerAfter = sql(`SELECT coalesce(sum("amountDelta"),0) FROM "CreditLedger" WHERE mode='REAL' AND "eventType" IN ('GAME_STAKE','GAME_RESULT')`);
  // No livro-razão, aposta é negativa e prêmio é positivo: o que a casa ganhou é o oposto da soma.
  const houseNet = Number(BigInt(ledgerBefore) - BigInt(ledgerAfter));
  const toJackpot = end.jackpotPotCents - start.jackpotPotCents;
  assert.equal(end.gameResultCents - start.gameResultCents, houseNet - toJackpot);
  assert.equal(end.prizePoolCents + end.retainedCents - start.prizePoolCents - start.retainedCents, houseNet - toJackpot);
  assert.equal(end.reservedCents, 0); assert.equal(reservedInSessions(), 0); assert.ok(end.prizePoolCents >= 0);
  assert.ok(accepted > 60, `aceitas: ${accepted}`);
  ok(`${accepted} apostas aceitas e ${refused} recusadas por limite, de três jogadores ao mesmo tempo: a banca fecha no centavo com o livro-razão e nada fica reservado`);

  console.log('Conferência final');
  const entries = (await bank()).entries;
  assert.ok(!entries.some((entry) => entry.kind === 'SHORTFALL'));
  after = await bank();
  assert.ok(after.prizePoolCents >= 0 && after.reservedCents === 0 && after.retainedCents >= 0);
  ok('nenhum prêmio passou da reserva em todo o teste; saldo de prêmios e retido nunca ficaram negativos');
  assert.ok(walletBefore > 0n);

  console.log(`\nTODOS OS CENÁRIOS PASSARAM (${passed} verificações)`);
} catch (error) {
  console.error('\nFALHOU:', error.message);
  console.error('--- log do backend (fim) ---\n' + serverLog.slice(-2500));
  process.exitCode = 1;
} finally {
  child?.kill('SIGTERM');
  mock.close();
}
