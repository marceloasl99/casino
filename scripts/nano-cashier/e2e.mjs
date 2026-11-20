// Teste de integração do caixa Nano: backend real + Postgres/Redis de teste + mock do RPC.
// Uso: NANO_TEST_DATABASE_URL=postgresql://.../matrix_nano_test NANO_TEST_REDIS_URL=redis://... node scripts/nano-cashier/e2e.mjs
// O banco precisa ter "test" no nome e já ter as migrations aplicadas. Nunca aponte para produção.
import { spawn, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { startMock, addressFor } from './mock-nano.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
// NANO_TEST_BACKEND_DIR aponta para um release compilado (roda dist/main.js); sem ele, usa o código-fonte com tsx.
const RELEASE_DIR = process.env.NANO_TEST_BACKEND_DIR || '';
const BACKEND = RELEASE_DIR || path.resolve(here, '../../backend');
const DB = process.env.NANO_TEST_DATABASE_URL;
const REDIS = process.env.NANO_TEST_REDIS_URL;
if (!DB || !REDIS) { console.error('Defina NANO_TEST_DATABASE_URL e NANO_TEST_REDIS_URL.'); process.exit(2); }
if (!/test/i.test(new URL(DB).pathname)) { console.error('Recusado: o nome do banco precisa conter "test".'); process.exit(2); }

const MOCK_PORT = Number(process.env.NANO_TEST_MOCK_PORT || 18080);
const API_PORT = Number(process.env.NANO_TEST_API_PORT || 13900);
const API = `http://127.0.0.1:${API_PORT}`;
const MOCK = `http://127.0.0.1:${MOCK_PORT}`;
const WALLET = 'ab'.repeat(32);
const RATE = '7'; // Configuração legada deve ser ignorada pela cotação fixa.
const XNO = (n) => (BigInt(n) * 10n ** 30n).toString();
const sql = (q) => execFileSync('psql', [DB, '-At', '-c', q], { encoding: 'utf8' }).trim();
const ctl = (body) => fetch(MOCK + '/ctl', { method: 'POST', body: JSON.stringify(body) }).then(r => r.json());
const hex32 = () => randomBytes(16).toString('hex');
const log = (...a) => console.log(' ✔', ...a);

async function api(p, { method = 'POST', body, token } = {}) {
  const res = await fetch(API + p, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

const mock = await startMock(MOCK_PORT);
const env = {
  ...process.env, DATABASE_URL: DB + (DB.includes('?') ? '' : '?schema=public'), REDIS_URL: REDIS,
  JWT_SECRET: randomBytes(24).toString('hex'), PORT: String(API_PORT), BIND_HOST: '127.0.0.1',
  FRONTEND_URL: 'http://localhost', NODE_ENV: 'development',
  NANO_NETWORK: 'dev', NANO_RPC_URL: MOCK, NANO_WALLET_ID: WALLET, NANO_CENTS_PER_XNO: RATE,
  NANO_SIMULATOR: 'true', ALLOW_REAL_BETTING: 'true',
  // Sem SMTP: os e-mails ficam na caixa de saída do banco de teste, de onde o teste lê os códigos.
  SMTP_HOST: '', EMAIL_KEEP_BODY: 'true', TEMP_ADMIN_NO_AUTH: 'false',
  CRYPTO_ENV_FILE: path.join(process.env.TMPDIR || '/tmp', `matrix-nano-e2e-${process.pid}.env`),
};
const child = RELEASE_DIR
  ? spawn('node', ['dist/main.js'], { cwd: BACKEND, env, stdio: ['ignore', 'pipe', 'pipe'] })
  : spawn('./node_modules/.bin/tsx', ['src/main.ts'], { cwd: BACKEND, env, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
child.stdout.on('data', d => serverLog += d);
child.stderr.on('data', d => serverLog += d);

try {
  for (let i = 0; ; i++) {
    try { if ((await fetch(API + '/api/health')).ok) break; } catch {}
    if (i > 120) throw new Error('backend não subiu\n' + serverLog.slice(-2000));
    await new Promise(r => setTimeout(r, 500));
  }

  const username = 'nano_e2e_' + Date.now();
  const email = username + '@exemplo.test';
  const reg = await api('/api/auth/register', { body: { username, email, password: 'Passw0rd-teste-1' } });
  assert.equal(reg.status, 201, JSON.stringify(reg.body));
  const token = reg.body.token;
  const userId = sql(`SELECT id FROM "User" WHERE username='${username}'`);
  /** Código do e-mail mais recente daquele tipo, lido da caixa de saída do banco de teste. */
  const mailCode = (purpose) => {
    const body = sql(`SELECT body FROM "EmailMessage" WHERE "to"='${email}' AND purpose='${purpose}' ORDER BY "createdAt" DESC LIMIT 1`);
    return body.match(/\b(\d{6})\b/)[1];
  };

  // 0. Caixa fechado até o e-mail ser confirmado
  const closed = await api('/api/wallet/nano/account', { body: {}, token });
  assert.equal(closed.status, 403); assert.equal(closed.body.code, 'EMAIL_NOT_VERIFIED');
  const confirmed = await api('/api/auth/email/confirm', { body: { code: mailCode('VERIFY_EMAIL') }, token });
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
  log('caixa fechado antes da confirmação do e-mail; código do e-mail confirma a conta');
  const realWallet = () => sql(`SELECT "realBalance" FROM "Wallet" WHERE "userId"='${userId}'`);
  sql(`UPDATE "Wallet" SET "demoBalance"=0 WHERE "userId"='${userId}'`);
  const wallet = () => sql(`SELECT "demoBalance" FROM "Wallet" WHERE "userId"='${userId}'`);
  const deposits = () => Number(sql(`SELECT count(*) FROM "NanoDeposit" WHERE "userId"='${userId}'`));
  const nano = (p, body) => api('/api/wallet/nano/' + p, { body: body || {}, token });
  /** Pede o código de saque (pulando a espera de 60 s entre códigos, só neste banco de teste) e devolve o código do e-mail. */
  const withdrawCode = async (order) => {
    sql(`UPDATE "EmailToken" SET "createdAt" = "createdAt" - interval '2 minutes' WHERE "userId"='${userId}'`);
    const issued = await nano('withdraw/code', order);
    assert.equal(issued.status, 200, JSON.stringify(issued.body));
    return mailCode('WITHDRAW');
  };
  /** Saque completo: código por e-mail e criação do saque com ele. */
  const withdraw = async (order) => nano('withdraw', { ...order, code: await withdrawCode(order) });

  const status = await api('/api/wallet/nano/status', { method: 'GET', token });
  assert.equal(status.body.network, 'dev');
  assert.equal(status.body.simulator, true);
  assert.equal(status.body.realBetting, false);
  const acct0 = await nano('account');
  assert.equal(acct0.status, 200, JSON.stringify(acct0.body));
  const address = acct0.body.address;
  assert.equal(acct0.body.mxcPerXno, '1000.00');
  assert.equal(wallet(), '0');
  log('conta criada, status dev, taxa 1000.00 MXC por XNO');

  // 1. Depósito pelo fluxo de receive (20 XNO)
  await ctl({ op: 'fund', to: address, amount: XNO(20) });
  let r = await nano('receive');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(wallet(), '2000000');
  assert.equal(deposits(), 1);
  assert.equal(r.body.demoBalanceFormatted, '20000.00');
  log('depósito 20 XNO por receive → +2000000 centavos, 1 NanoDeposit');

  // 2. Repetir receive e account não duplica
  await nano('receive'); await nano('account');
  assert.equal(wallet(), '2000000'); assert.equal(deposits(), 1);
  log('receive e account repetidos não duplicam o crédito');

  // 3. Depósito pocketed pelo próprio nó (sem receive)
  const f2 = await ctl({ op: 'fund', to: address, amount: XNO(10) });
  await ctl({ op: 'autopocket', hash: f2.hash });
  await nano('account');
  assert.equal(wallet(), '3000000'); assert.equal(deposits(), 2);
  log('depósito recebido pelo nó sozinho é creditado na consulta');

  // 4. Bloco não confirmado não credita; após confirmar, credita uma vez
  const f3 = await ctl({ op: 'fund', to: address, amount: XNO(10) });
  const p3 = await ctl({ op: 'autopocket', hash: f3.hash, confirmed: false });
  await nano('account');
  assert.equal(wallet(), '3000000', 'não-confirmado não deve creditar');
  await ctl({ op: 'confirm', hash: p3.receiveHash });
  await nano('account'); await nano('account');
  assert.equal(wallet(), '4000000'); assert.equal(deposits(), 3);
  log('bloco não confirmado aguarda; após confirmar, credita uma vez');

  // 5. Consultas concorrentes creditam uma única vez
  const f4 = await ctl({ op: 'fund', to: address, amount: XNO(10) });
  await ctl({ op: 'autopocket', hash: f4.hash });
  await Promise.all([nano('account'), nano('account'), nano('receive'), nano('account')]);
  assert.equal(wallet(), '5000000'); assert.equal(deposits(), 4);
  log('quatro consultas concorrentes → crédito único');

  // 6. Saque de 10 XNO
  const dest = addressFor(999);
  const req1 = hex32();
  const tooSmall = await nano('withdraw/code', {destination: dest, amount: '9.999999999999999999999999999999', requestId: hex32()});
  assert.equal(tooSmall.status, 400); assert.match(tooSmall.body.error, /mínimo/);
  // Saque novo exige o código enviado ao e-mail, preso a este pedido (identificador, destino e valor).
  const order1 = { destination: dest, amount: '10', requestId: req1 };
  const noCode = await nano('withdraw', order1);
  assert.equal(noCode.status, 400); assert.equal(noCode.body.code, 'CODE_FORMAT');
  const code1 = await withdrawCode(order1);
  const otherAmount = await nano('withdraw', { ...order1, amount: '11', code: code1 });
  assert.equal(otherAmount.status, 409); assert.equal(otherAmount.body.code, 'CODE_MISMATCH');
  const wrongCode = await nano('withdraw', { ...order1, code: code1 === '000000' ? '111111' : '000000' });
  assert.equal(wrongCode.status, 400); assert.equal(wrongCode.body.code, 'CODE_WRONG');
  assert.equal(wallet(), '5000000', 'nada debitado sem o código certo');
  log('saque sem código, com código de outro valor ou com código errado → recusado, nada debitado');
  const w1 = await nano('withdraw', { ...order1, code: code1 });
  assert.equal(w1.status, 200, JSON.stringify(w1.body));
  assert.equal(w1.body.status, 'CONFIRMED');
  assert.equal(wallet(), '4000000');
  assert.equal(sql(`SELECT "amountDelta" FROM "CreditLedger" WHERE "userId"='${userId}' AND "eventType"='WITHDRAW_CRYPTO'`), '-1000000');
  log('saque 10 XNO → -1000000 centavos, status CONFIRMED');

  // 7. Mesmo requestId: sem novo envio e sem novo débito
  const before = await ctl({ op: 'stats' });
  const w1b = await nano('withdraw', { destination: dest, amount: '10', requestId: req1 });
  const after = await ctl({ op: 'stats' });
  assert.equal(w1b.status, 200); assert.equal(wallet(), '4000000');
  assert.equal(after.sendCalls, before.sendCalls, 'não deve reenviar');
  log('requestId repetido: sem novo envio e sem novo débito');

  // 8. Mesmo requestId com outro valor é recusado
  const w1c = await nano('withdraw', { destination: dest, amount: '11', requestId: req1 });
  assert.equal(w1c.status, 409);
  log('requestId reutilizado com outro valor → 409');

  // 9. Falha de envio: débito reservado, pedido reenviado na consulta seguinte
  await ctl({ op: 'failSend', n: 1 });
  const req2 = hex32();
  const w2 = await withdraw({ destination: dest, amount: '10', requestId: req2 });
  assert.equal(w2.status, 503);
  assert.equal(wallet(), '3000000');
  assert.equal(sql(`SELECT block IS NULL FROM "NanoWithdrawal" WHERE "requestId"='${req2}'`), 't');
  r = await nano('account');
  const row2 = r.body.withdrawals.find(w => w.requestId === req2);
  assert.equal(row2.status, 'CONFIRMED', JSON.stringify(row2));
  assert.equal(wallet(), '3000000', 'retomada não debita de novo');
  log('falha de envio: débito único, retomado e confirmado na consulta seguinte');

  // 10. Saldo de teste insuficiente bloqueia o saque
  sql(`UPDATE "Wallet" SET "demoBalance"=1000 WHERE "userId"='${userId}'`);
  const w3 = await nano('withdraw/code', { destination: dest, amount: '10', requestId: hex32() });
  assert.equal(w3.status, 400); assert.match(w3.body.error, /Saldo de teste insuficiente/);
  sql(`UPDATE "Wallet" SET "demoBalance"=3000000 WHERE "userId"='${userId}'`);
  // Código válido não dispensa a conferência final: o saldo some depois do código e o saque é recusado.
  const order3 = { destination: dest, amount: '10', requestId: hex32() };
  const code3 = await withdrawCode(order3);
  sql(`UPDATE "Wallet" SET "demoBalance"=1000 WHERE "userId"='${userId}'`);
  const sendsBefore = (await ctl({ op: 'stats' })).sendCalls;
  const w3b = await nano('withdraw', { ...order3, code: code3 });
  assert.equal(w3b.status, 400); assert.match(w3b.body.error, /Saldo de teste insuficiente/);
  assert.equal((await ctl({ op: 'stats' })).sendCalls, sendsBefore);
  sql(`UPDATE "Wallet" SET "demoBalance"=3000000 WHERE "userId"='${userId}'`);
  log('saldo de teste insuficiente → 400 já no pedido do código e também com código válido; nada enviado');

  // 11. Invariantes finais
  r = await nano('account');
  assert.equal(r.body.balance, '30');
  assert.equal(wallet(), String(BigInt(r.body.balance) * 100000n), 'real = on-chain × taxa');
  const sumCredit = Number(sql(`SELECT sum("creditedCents") FROM "NanoDeposit" WHERE "userId"='${userId}'`));
  const sumLedger = Number(sql(`SELECT sum("amountDelta") FROM "CreditLedger" WHERE "userId"='${userId}' AND "eventType"='DEPOSIT_CRYPTO'`));
  assert.equal(sumCredit, sumLedger);
  const broken = Number(sql(`SELECT count(*) FROM "CreditLedger" WHERE "userId"='${userId}' AND "balanceAfter" - "balanceBefore" <> "amountDelta"`));
  assert.equal(broken, 0);
  log('saldo on-chain 30 XNO = demoBalance 3000000; depósitos conciliados com o livro-razão; ledger consistente');

  // 12. Simulação de depósito via rota simulate-deposit (+1 XNO)
  const sim = await nano('simulate-deposit', { amount: '1' });
  assert.equal(sim.status, 200, JSON.stringify(sim.body));
  assert.equal(sim.body.balance, '31');
  assert.equal(wallet(), '3100000');
  assert.equal(deposits(), 5);
  log('simulate-deposit de 1 XNO → +100000 centavos, 5 NanoDeposits');

  // 13. Aposta em modo REAL com saldo depositado via cripto + consistência de ledger/admin
  const minesReq = hex32();
  const refused = await api('/api/games/mines/start', {body:{mode:'REAL',variant:'sentinel',betCents:10000,mineCount:1,requestId:hex32()},token});
  assert.equal(refused.status,403);
  const realBet = await api('/api/games/mines/start', {
    body: { mode: 'DEMO', variant: 'sentinel', betCents: 10000, mineCount: 1, requestId: minesReq },
    token,
  });
  assert.equal(realBet.status, 200, JSON.stringify(realBet.body));
  assert.equal(realBet.body.session.mode, 'DEMO');
  assert.equal(wallet(), '3090000');
  const realStakeDelta = sql(`SELECT "amountDelta" FROM "CreditLedger" WHERE "userId"='${userId}' AND "eventType"='GAME_STAKE' AND mode='DEMO'`);
  assert.equal(realStakeDelta, '-10000');
  const brokenAfterReal = Number(sql(`SELECT count(*) FROM "CreditLedger" WHERE "userId"='${userId}' AND "balanceAfter" - "balanceBefore" <> "amountDelta"`));
  assert.equal(brokenAfterReal, 0);
  sql(`UPDATE "User" SET role='ADMIN' WHERE id='${userId}'`);
  const adminLogin = await api('/api/auth/login', { body: { username, password: 'Passw0rd-teste-1' } });
  assert.equal(adminLogin.status, 200, JSON.stringify(adminLogin.body));
  const adminStats = await api('/api/admin/stats', { method: 'GET', token: adminLogin.body.token });
  assert.equal(adminStats.status, 200, JSON.stringify(adminStats.body));
  assert.equal(Number(adminStats.body.stats.totalDepositedMxc), 0);
  assert.equal(Number(adminStats.body.stats.totalWithdrawnMxc), 0);
  assert.equal(adminStats.body.stats.pendingNanoWithdrawalsCount, 0);
  log('aposta demo em DEV (Mines -100,00 MXC), ledger e métricas admin consistentes');

  // 14. Painel temporário admin.html e /api/crypto-admin (conta administradora)
  const htmlRes = await fetch(API + '/admin.html');
  assert.equal(htmlRes.status, 200);
  const htmlText = await htmlRes.text();
  assert.match(htmlText, /Painel de Gestão/);

  assert.equal((await api('/api/crypto-admin/state', {method:'GET'})).status, 401);
  const stateRes = await api('/api/crypto-admin/state', { method: 'GET', token: adminLogin.body.token });
  assert.equal(stateRes.status, 200, JSON.stringify(stateRes.body));
  assert.equal(stateRes.body.config.mode, 'SIM');
  assert.ok(Array.isArray(stateRes.body.users) && stateRes.body.users.length >= 1);
  assert.ok(Array.isArray(stateRes.body.deposits) && stateRes.body.deposits.length >= 5);
  assert.ok(Array.isArray(stateRes.body.withdrawals) && stateRes.body.withdrawals.length >= 2);

  const adminDep = await api('/api/crypto-admin/simulate-deposit', {
    token: adminLogin.body.token, body: { userId, amountXno: '2' },
  });
  assert.equal(adminDep.status, 200, JSON.stringify(adminDep.body));
  assert.equal(wallet(), '3290000');
  log('admin.html e /api/crypto-admin com autenticação: estado completo e depósito simulado (+2 XNO)');

  assert.equal(realWallet(), '0');
  assert.equal(sql(`SELECT count(*) FROM "CreditLedger" WHERE mode='REAL' AND "userId"='${userId}'`),'0');
  console.log('\nTODOS OS CENÁRIOS PASSARAM');
} catch (error) {
  console.error('\nFALHOU:', error.message);
  console.error('--- log do backend (fim) ---\n' + serverLog.slice(-3000));
  process.exitCode = 1;
} finally {
  child.kill('SIGTERM');
  mock.close();
}
