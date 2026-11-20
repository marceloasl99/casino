// Teste de integração das contas: backend real + Postgres/Redis de teste + mock do RPC Nano.
// Cobre cadastro com e-mail, códigos de uso único, caixa fechado sem confirmação, saque com código,
// senha, sessões, troca de e-mail, recuperação de senha e a gestão de contas do painel.
// Uso: MATRIX_TEST_DATABASE_URL=postgresql://.../matrix_test MATRIX_TEST_REDIS_URL=redis://127.0.0.1:6379/5 node scripts/accounts/e2e.mjs
// O banco precisa ter "test" no nome e já ter as migrations aplicadas. Nunca aponte para produção.
// Precisa de `psql` e `redis-cli` no PATH. Sem SMTP: os e-mails ficam na caixa de saída do banco, de onde o teste lê os códigos.
import { spawn, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { startMock } from '../nano-cashier/mock-nano.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
// MATRIX_TEST_BACKEND_DIR aponta para um backend compilado (roda dist/main.js); sem ele, usa o código-fonte com tsx.
const RELEASE_DIR = process.env.MATRIX_TEST_BACKEND_DIR || process.env.NANO_TEST_BACKEND_DIR || '';
const BACKEND = RELEASE_DIR || path.resolve(here, '../../backend');
const DB = process.env.MATRIX_TEST_DATABASE_URL || process.env.NANO_TEST_DATABASE_URL;
const REDIS = process.env.MATRIX_TEST_REDIS_URL || process.env.NANO_TEST_REDIS_URL;
if (!DB || !REDIS) { console.error('Defina MATRIX_TEST_DATABASE_URL e MATRIX_TEST_REDIS_URL.'); process.exit(2); }
if (!/test/i.test(new URL(DB).pathname)) { console.error('Recusado: o nome do banco precisa conter "test".'); process.exit(2); }

const MOCK_PORT = Number(process.env.MATRIX_TEST_MOCK_PORT || 18081);
const API_PORT = Number(process.env.MATRIX_TEST_API_PORT || 13901);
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
/** Código do e-mail mais recente daquele tipo enviado para o endereço. */
const codeFor = (email, purpose) => {
  const body = sql(`SELECT body FROM "EmailMessage" WHERE "to"='${email}' AND purpose='${purpose}' ORDER BY "createdAt" DESC LIMIT 1`);
  const match = body.match(/\b(\d{6})\b/);
  assert.ok(match, `sem código ${purpose} para ${email}`);
  return match[1];
};
/** Igual a `codeFor`, esperando até 5 s: a recuperação de senha responde antes de o e-mail ser enviado. */
const waitCodeFor = async (email, purpose) => {
  for (let i = 0; ; i++) {
    try { return codeFor(email, purpose); } catch (error) { if (i >= 25) throw error; }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
};
/** Pula a espera de 60 s entre envios, só no banco de teste. */
const skipCooldown = (userId) => sql(`UPDATE "EmailToken" SET "createdAt" = "createdAt" - interval '2 minutes' WHERE "userId"='${userId}'`);
/** Zera os limites por IP das rotas públicas (cadastro, login, recuperação) no Redis de teste. */
const clearLimits = () => {
  const keys = execFileSync('redis-cli', ['-u', REDIS, '--scan', '--pattern', 'authlimit:*'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  if (keys.length) execFileSync('redis-cli', ['-u', REDIS, 'del', ...keys]);
};

const mock = await startMock(MOCK_PORT);
const env = {
  ...process.env, DATABASE_URL: DB + (DB.includes('?') ? '' : '?schema=public'), REDIS_URL: REDIS,
  JWT_SECRET: randomBytes(24).toString('hex'), PORT: String(API_PORT), BIND_HOST: '127.0.0.1',
  FRONTEND_URL: 'http://localhost', NODE_ENV: 'development',
  NANO_NETWORK: 'dev', NANO_RPC_URL: `http://127.0.0.1:${MOCK_PORT}`, NANO_WALLET_ID: 'ab'.repeat(32), NANO_SIMULATOR: 'true',
  // Painel exigindo sessão ADMIN, como em produção; e-mails só na caixa de saída, com o texto guardado.
  TEMP_ADMIN_NO_AUTH: 'false', DISABLE_TEMP_ADMIN: 'false', SMTP_HOST: '', EMAIL_KEEP_BODY: 'true',
  // O que o painel grava (configuração de e-mail, exigência de login) vai para um arquivo descartável, não para o .env do backend.
  CRYPTO_ENV_FILE: path.join(os.tmpdir(), `matrix-accounts-e2e-${process.pid}.env`),
};
const child = RELEASE_DIR
  ? spawn('node', ['dist/main.js'], { cwd: BACKEND, env, stdio: ['ignore', 'pipe', 'pipe'] })
  : spawn('./node_modules/.bin/tsx', ['src/main.ts'], { cwd: BACKEND, env, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
child.stdout.on('data', (chunk) => { serverLog += chunk; });
child.stderr.on('data', (chunk) => { serverLog += chunk; });

try {
  for (let i = 0; ; i++) {
    try { if ((await fetch(API + '/health')).ok) break; } catch {}
    if (i > 120) throw new Error('backend não subiu\n' + serverLog.slice(-2000));
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  clearLimits();
  const tag = Date.now().toString(36);
  const username = `conta_${tag}`;
  const email = `conta_${tag}@exemplo.test`;
  const password = 'Senha-forte-1';

  console.log('Cadastro');
  let r = await call('/auth/register', { body: { username, password } });
  assert.equal(r.status, 400); assert.equal(r.body.code, 'INVALID_EMAIL');
  r = await call('/auth/register', { body: { username: '<img src=x onerror=alert(1)>', email, password } });
  assert.equal(r.body.code, 'INVALID_USERNAME');
  r = await call('/auth/register', { body: { username, email: 'nao-e-email', password } });
  assert.equal(r.body.code, 'INVALID_EMAIL');
  r = await call('/auth/register', { body: { username, email, password: 'curta' } });
  assert.equal(r.body.code, 'WEAK_PASSWORD'); ok('sem e-mail, nome com HTML, e-mail malformado e senha curta são recusados');
  const reg = await call('/auth/register', { body: { username: username.toUpperCase(), email: email.toUpperCase(), password } });
  assert.equal(reg.status, 201, JSON.stringify(reg.body));
  assert.equal(reg.body.user.username, username); assert.equal(reg.body.user.email, email);
  assert.equal(reg.body.user.emailVerified, false); assert.equal(reg.body.verification.delivery, 'outbox');
  assert.ok(!/\b\d{6}\b/.test(JSON.stringify(reg.body)), 'a resposta do cadastro não pode conter o código');
  ok('cadastro cria a conta logada, não confirmada, com usuário e e-mail normalizados e sem devolver o código');
  let token = reg.body.token;
  const userId = reg.body.user.id;
  r = await call('/auth/register', { body: { username, email: `outro_${tag}@exemplo.test`, password } });
  assert.equal(r.status, 409); assert.equal(r.body.code, 'USERNAME_TAKEN');
  r = await call('/auth/register', { body: { username: `outro_${tag}`, email: email.toUpperCase(), password } });
  assert.equal(r.status, 409); assert.equal(r.body.code, 'EMAIL_TAKEN'); ok('usuário e e-mail repetidos são recusados');
  assert.match(sql(`SELECT "codeHash" FROM "EmailToken" WHERE "userId"='${userId}'`), /^[0-9a-f]{64}$/); ok('o banco guarda só o hash do código');

  console.log('Confirmação do e-mail e caixa');
  r = await call('/wallet/nano/status', { method: 'GET', token });
  assert.equal(r.body.emailVerified, false);
  r = await call('/wallet/nano/account', { body: {}, token });
  assert.equal(r.status, 403); assert.equal(r.body.code, 'EMAIL_NOT_VERIFIED'); ok('caixa fechado antes da confirmação');
  r = await call('/games/mines/start', { body: { mode: 'DEMO', variant: 'sentinel', betCents: 10000, mineCount: 1, requestId: hex32() }, token });
  assert.equal(r.status, 200, JSON.stringify(r.body)); ok('conta sem confirmação joga no modo demonstração');
  r = await call('/auth/email/send-code', { token });
  assert.equal(r.status, 429); assert.equal(r.body.code, 'CODE_COOLDOWN'); ok('reenvio antes de 60 s é recusado');
  r = await call('/auth/email/confirm', { body: { code: '12' }, token });
  assert.equal(r.body.code, 'CODE_FORMAT');
  const first = codeFor(email, 'VERIFY_EMAIL');
  const wrong = first === '000000' ? '111111' : '000000';
  for (let left = 4; left >= 1; left--) {
    r = await call('/auth/email/confirm', { body: { code: wrong }, token });
    assert.equal(r.body.code, 'CODE_WRONG'); assert.equal(r.body.attemptsLeft, left);
  }
  r = await call('/auth/email/confirm', { body: { code: wrong }, token });
  assert.equal(r.status, 429); assert.equal(r.body.code, 'CODE_LOCKED');
  r = await call('/auth/email/confirm', { body: { code: first }, token });
  assert.equal(r.body.code, 'CODE_EXPIRED'); ok('cinco erros descartam o código, mesmo o certo depois');
  skipCooldown(userId);
  r = await call('/auth/email/send-code', { token });
  assert.equal(r.status, 200); assert.match(r.body.sentTo, /^c\*+@exemplo\.test$/);
  r = await call('/auth/email/confirm', { body: { code: codeFor(email, 'VERIFY_EMAIL') }, token });
  assert.equal(r.status, 200); assert.equal(r.body.user.emailVerified, true); ok('código novo confirma o e-mail');
  r = await call('/wallet/nano/account', { body: {}, token });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.match(r.body.address, /^nano_/); ok('caixa abre logo depois da confirmação');

  console.log('Login');
  r = await call('/auth/login', { body: { username: email.toUpperCase(), password } });
  assert.equal(r.status, 200); assert.equal(r.body.user.username, username); ok('entra com o e-mail');
  r = await call('/auth/login', { body: { username, password: 'errada-123' } });
  assert.equal(r.status, 401); assert.equal(r.body.code, 'INVALID_CREDENTIALS');
  const unknown = await call('/auth/login', { body: { username: 'ninguem_' + tag, password } });
  assert.equal(unknown.status, 401); assert.deepEqual(unknown.body, r.body); ok('senha errada e conta inexistente dão a mesma resposta');

  console.log('Saque com código por e-mail');
  r = await call('/wallet/nano/simulate-deposit', { body: { amount: '40' }, token });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const destination = 'nano_3' + '1'.repeat(59);
  const order = { requestId: hex32(), destination, amount: '12' };
  r = await call('/wallet/nano/withdraw', { body: order, token });
  assert.equal(r.status, 400); assert.equal(r.body.code, 'CODE_FORMAT');
  r = await call('/wallet/nano/withdraw', { body: { ...order, code: '123456' }, token });
  assert.equal(r.status, 400); assert.equal(r.body.code, 'CODE_EXPIRED'); ok('saque sem código, ou com código que ninguém pediu, é recusado');
  r = await call('/wallet/nano/withdraw/code', { body: { ...order, amount: '5' }, token });
  assert.equal(r.status, 400); assert.match(r.body.error, /mínimo/);
  r = await call('/wallet/nano/withdraw/code', { body: { ...order, amount: '999' }, token });
  assert.equal(r.status, 400); assert.match(r.body.error, /insuficiente/i);
  assert.equal(sql(`SELECT count(*) FROM "EmailMessage" WHERE "to"='${email}' AND purpose='WITHDRAW'`), '0'); ok('pedido de código para saque inválido nem envia e-mail');
  r = await call('/wallet/nano/withdraw/code', { body: order, token });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.expiresInSeconds, 600);
  const mail = sql(`SELECT body FROM "EmailMessage" WHERE "to"='${email}' AND purpose='WITHDRAW' ORDER BY "createdAt" DESC LIMIT 1`);
  assert.match(mail, /12 XNO/); assert.ok(mail.includes(destination)); ok('e-mail do saque traz valor e destino');
  const code = codeFor(email, 'WITHDRAW');
  r = await call('/wallet/nano/withdraw', { body: { ...order, amount: '13', code }, token });
  assert.equal(r.status, 409); assert.equal(r.body.code, 'CODE_MISMATCH');
  r = await call('/wallet/nano/withdraw', { body: { ...order, destination: 'nano_1' + '3'.repeat(59), code }, token });
  assert.equal(r.body.code, 'CODE_MISMATCH');
  r = await call('/wallet/nano/withdraw', { body: { ...order, requestId: hex32(), code }, token });
  assert.equal(r.body.code, 'CODE_MISMATCH'); ok('código não serve para outro valor, outro destino nem outro pedido');
  r = await call('/wallet/nano/withdraw', { body: { ...order, code: code === '000000' ? '111111' : '000000' }, token });
  assert.equal(r.body.code, 'CODE_WRONG');
  const before = sql(`SELECT "demoBalance" FROM "Wallet" WHERE "userId"='${userId}'`);
  r = await call('/wallet/nano/withdraw', { body: { ...order, code }, token });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.ok(['BROADCAST', 'CONFIRMED'].includes(r.body.status));
  const after = sql(`SELECT "demoBalance" FROM "Wallet" WHERE "userId"='${userId}'`);
  assert.equal(BigInt(before) - BigInt(after), 1200000n); ok('código certo cria o saque e debita 12 XNO = 12.000,00 MXC');
  r = await call('/wallet/nano/withdraw', { body: order, token });
  assert.equal(r.status, 200); assert.equal(sql(`SELECT count(*) FROM "NanoWithdrawal" WHERE "userId"='${userId}'`), '1'); ok('repetir o mesmo pedido não debita de novo nem pede outro código');
  r = await call('/wallet/nano/withdraw', { body: { requestId: hex32(), destination, amount: '10', code }, token });
  assert.notEqual(r.status, 200); ok('código usado não autoriza outro saque');

  console.log('Senha e sessões');
  const newPassword = 'Outra-senha-2';
  r = await call('/auth/password/change', { body: { currentPassword: 'errada', newPassword }, token });
  assert.equal(r.status, 403); assert.equal(r.body.code, 'WRONG_PASSWORD');
  r = await call('/auth/password/change', { body: { currentPassword: password, newPassword }, token });
  assert.equal(r.status, 200); const fresh = r.body.token;
  r = await call('/auth/me', { method: 'GET', token });
  assert.equal(r.status, 401); assert.equal(r.body.code, 'SESSION_REVOKED');
  r = await call('/auth/me', { method: 'GET', token: fresh });
  assert.equal(r.status, 200); ok('trocar a senha encerra as outras sessões e mantém a atual');
  assert.equal(sql(`SELECT count(*) FROM "EmailMessage" WHERE "to"='${email}' AND purpose='PASSWORD_CHANGED'`), '1'); ok('a troca de senha é avisada por e-mail');
  r = await call('/auth/sessions/revoke', { token: fresh });
  assert.equal(r.status, 200); token = r.body.token;
  r = await call('/auth/me', { method: 'GET', token: fresh });
  assert.equal(r.status, 401); ok('encerrar sessões invalida o token anterior');

  console.log('Troca de e-mail');
  const newEmail = `novo_${tag}@exemplo.test`;
  r = await call('/auth/email/change', { body: { email: newEmail, password: 'errada' }, token });
  assert.equal(r.status, 403); assert.equal(r.body.code, 'WRONG_PASSWORD'); ok('troca de e-mail exige a senha');
  r = await call('/auth/email/change', { body: { email: newEmail, password: newPassword }, token });
  assert.equal(r.status, 200);
  r = await call('/auth/me', { method: 'GET', token });
  assert.equal(r.body.email, email); assert.equal(r.body.pendingEmail, newEmail); ok('o e-mail antigo vale até o novo ser confirmado');
  r = await call('/auth/email/change/confirm', { body: { code: codeFor(newEmail, 'CHANGE_EMAIL') }, token });
  assert.equal(r.status, 200); assert.equal(r.body.user.email, newEmail); assert.equal(r.body.user.emailVerified, true);
  assert.equal(sql(`SELECT count(*) FROM "EmailMessage" WHERE "to"='${email}' AND purpose='EMAIL_CHANGED'`), '1'); ok('troca confirmada e endereço antigo avisado');

  console.log('Recuperação de senha');
  clearLimits();
  r = await call('/auth/password/forgot', { body: { email: `ninguem_${tag}@exemplo.test` } });
  const silent = JSON.stringify(r.body);
  skipCooldown(userId);
  r = await call('/auth/password/forgot', { body: { email: newEmail } });
  assert.equal(r.status, 200); assert.equal(JSON.stringify(r.body), silent); ok('resposta igual para e-mail com e sem conta');
  const resetCode = await waitCodeFor(newEmail, 'RESET_PASSWORD');
  r = await call('/auth/password/reset', { body: { email: newEmail, code: resetCode === '000000' ? '111111' : '000000', newPassword: 'Recuperada-3' } });
  assert.equal(r.status, 400); assert.equal(r.body.code, 'CODE_WRONG');
  r = await call('/auth/password/reset', { body: { email: newEmail, code: await waitCodeFor(newEmail, 'RESET_PASSWORD'), newPassword: 'Recuperada-3' } });
  assert.equal(r.status, 200);
  r = await call('/auth/me', { method: 'GET', token });
  assert.equal(r.status, 401);
  r = await call('/auth/login', { body: { username, password: 'Recuperada-3' } });
  assert.equal(r.status, 200); token = r.body.token; ok('código redefine a senha e derruba as sessões antigas');

  console.log('Gestão pelo painel');
  r = await call('/crypto-admin/users', { method: 'GET' });
  assert.equal(r.status, 401);
  r = await call('/crypto-admin/users', { method: 'GET', token });
  assert.equal(r.status, 403); ok('gestão de contas exige sessão de administrador');
  const adminName = `gestor_${tag}`;
  r = await call('/auth/register', { body: { username: adminName, email: `${adminName}@exemplo.test`, password } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  sql(`UPDATE "User" SET role='ADMIN' WHERE id='${r.body.user.id}'`);
  r = await call('/auth/login', { body: { username: adminName, password } });
  assert.equal(r.status, 200);
  const admin = r.body.token;
  const manage = (route, options = {}) => call('/crypto-admin' + route, { ...options, token: admin });

  r = await manage(`/users?search=${username}`, { method: 'GET' });
  assert.equal(r.status, 200); assert.equal(r.body.users.length, 1);
  const row = r.body.users[0];
  assert.equal(row.email, newEmail); assert.equal(row.emailVerified, true); assert.equal(row.status, 'ACTIVE'); assert.match(row.nanoAddress, /^nano_/);
  assert.ok(!('password_hash' in row)); ok('lista traz e-mail, confirmação, situação e endereço, sem o hash da senha');
  r = await manage('/users?filter=unverified', { method: 'GET' });
  assert.ok(r.body.users.length >= 1 && r.body.users.every((user) => user.email && !user.emailVerified)); ok('filtro de não confirmados');
  const pageOne = await manage('/users?pageSize=5&page=1', { method: 'GET' });
  const pageTwo = await manage('/users?pageSize=5&page=2', { method: 'GET' });
  assert.equal(pageOne.body.users.length, Math.min(5, pageOne.body.total));
  assert.ok(pageTwo.body.users.every((user) => !pageOne.body.users.some((other) => other.id === user.id))); ok('páginas não repetem contas');
  r = await manage(`/users/${userId}/block`, { body: {} });
  assert.equal(r.status, 400); assert.equal(r.body.code, 'REASON_REQUIRED');
  r = await manage(`/users/${userId}/block`, { body: { reason: 'teste de bloqueio' } });
  assert.equal(r.status, 200);
  r = await call('/auth/me', { method: 'GET', token });
  assert.equal(r.status, 403); assert.equal(r.body.code, 'ACCOUNT_BLOCKED');
  r = await call('/auth/login', { body: { username, password: 'Recuperada-3' } });
  assert.equal(r.status, 403); assert.equal(r.body.code, 'ACCOUNT_BLOCKED');
  r = await call('/auth/login', { body: { username, password: 'senha-errada-9' } });
  assert.equal(r.status, 401); ok('bloqueio vale na hora para a sessão aberta e para novo login; senha errada não revela o bloqueio');
  r = await manage(`/users/${userId}/unblock`, { body: {} });
  r = await call('/auth/me', { method: 'GET', token });
  assert.equal(r.status, 200); ok('desbloqueio devolve o acesso');
  r = await manage(`/users/${userId}/verify-email`, { body: { verified: false } });
  r = await call('/wallet/nano/account', { body: {}, token });
  assert.equal(r.status, 403);
  skipCooldown(userId);
  r = await manage(`/users/${userId}/resend-verification`, { body: {} });
  assert.equal(r.status, 200);
  r = await call('/auth/email/confirm', { body: { code: codeFor(newEmail, 'VERIFY_EMAIL') }, token });
  assert.equal(r.status, 200); ok('gestor desmarca a confirmação, reenvia o código e a pessoa confirma de novo');
  r = await manage(`/users/${userId}/email`, { body: { email: `corrigido_${tag}@exemplo.test`, verified: true } });
  assert.equal(r.status, 200);
  r = await call('/auth/me', { method: 'GET', token });
  assert.equal(r.body.email, `corrigido_${tag}@exemplo.test`); assert.equal(r.body.emailVerified, true); ok('gestor corrige o e-mail');
  r = await manage(`/users/${userId}/revoke-sessions`, { body: {} });
  r = await call('/auth/me', { method: 'GET', token });
  assert.equal(r.status, 401); ok('gestor encerra as sessões');
  skipCooldown(userId);
  r = await manage(`/users/${userId}/send-password-reset`, { body: {} });
  assert.equal(r.status, 200);
  r = await manage(`/users/${userId}`, { method: 'GET' });
  assert.equal(r.status, 200); assert.ok(r.body.actions.length >= 6); assert.ok(r.body.emails.length >= 1);
  assert.ok(r.body.actions.every((action) => action.actor === adminName));
  assert.ok(r.body.pendingCodes.every((item) => !('codeHash' in item))); ok('ficha traz e-mails e o registro das ações com o nome do gestor, sem hash de código');
  r = await manage('/emails?limit=5', { method: 'GET' });
  assert.equal(r.body.config.transport, 'outbox'); assert.ok(r.body.messages[0].body);
  assert.ok(!JSON.stringify(r.body.config).includes('pass')); ok('caixa de saída guarda o texto em modo de teste e não expõe credenciais');
  r = await manage('/email-test', { body: { to: `teste_${tag}@exemplo.test` } });
  assert.equal(r.body.status, 'STORED'); ok('teste de envio registra na caixa de saída');
  r = await manage('/create-test-user', { body: {} });
  assert.equal(r.status, 201); assert.match(r.body.email, /@teste\.local$/); assert.equal(r.body.user.emailVerified, true);
  assert.ok(r.body.password.length >= 10 && r.body.password !== 'Test1234!'); ok('usuário de teste nasce com e-mail confirmado e senha sorteada');
  r = await manage(`/users/${sql(`SELECT id FROM "User" WHERE username='${adminName}'`)}/block`, { body: { reason: 'x' } });
  assert.equal(r.status, 400); assert.equal(r.body.code, 'ADMIN_TARGET'); ok('conta administradora não é bloqueada pelo painel');

  console.log('Papel de administrador e configuração do envio');
  r = await manage(`/users/${userId}/role`, { body: { role: 'ADMIN' } });
  assert.equal(r.status, 200);
  r = await call('/auth/login', { body: { username, password: 'Recuperada-3' } });
  const promoted = r.body.token;
  r = await call('/admin/stats', { method: 'GET', token: promoted });
  assert.equal(r.status, 200); ok('conta promovida pelo painel passa a ter acesso administrativo');
  r = await call(`/crypto-admin/users/${userId}/role`, { body: { role: 'USER' }, token: promoted });
  assert.equal(r.status, 400); assert.equal(r.body.code, 'SELF_DEMOTE');
  r = await manage(`/users/${userId}/role`, { body: { role: 'USER' } });
  assert.equal(r.status, 200);
  r = await call('/admin/stats', { method: 'GET', token: promoted });
  assert.equal(r.status, 403); ok('ninguém remove a própria administração; rebaixar por outra conta vale na hora');
  r = await manage('/email-config', { body: { host: '127.0.0.1', port: 1, user: 'x', pass: 'y', from: 'Teste <t@exemplo.test>' } });
  assert.equal(r.status, 400); assert.equal(r.body.code, 'SMTP_REJECTED');
  r = await manage('/email-config', { method: 'GET' });
  assert.equal(r.body.transport, 'outbox'); ok('configuração de envio que o servidor não aceita não é gravada');
  r = await manage('/state', { method: 'GET' });
  assert.equal(r.body.access.noAuth, false); assert.equal(r.body.access.operator.username, adminName); ok('o painel informa que exige login e quem está operando');

  console.log('Contas antigas, sem e-mail');
  const legacy = `antiga_${tag}`;
  const made = await call('/auth/register', { body: { username: legacy, email: `tmp_${tag}@exemplo.test`, password } });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  sql(`UPDATE "User" SET email=NULL, "emailVerifiedAt"=NULL WHERE id='${made.body.user.id}'`);
  sql(`DELETE FROM "EmailToken" WHERE "userId"='${made.body.user.id}'`);
  r = await call('/auth/login', { body: { username: legacy, password } });
  assert.equal(r.status, 200); assert.equal(r.body.user.email, null);
  const old = r.body.token;
  r = await call('/wallet/nano/account', { body: {}, token: old });
  assert.equal(r.status, 403);
  r = await call('/auth/email/change', { body: { email: `antiga_${tag}@exemplo.test`, password }, token: old });
  assert.equal(r.status, 200);
  r = await call('/auth/email/change/confirm', { body: { code: codeFor(`antiga_${tag}@exemplo.test`, 'CHANGE_EMAIL') }, token: old });
  assert.equal(r.body.user.emailVerified, true);
  r = await call('/wallet/nano/account', { body: {}, token: old });
  assert.equal(r.status, 200); ok('conta antiga continua entrando, cadastra o e-mail, confirma e libera o caixa');

  console.log(`\nTODOS OS CENÁRIOS PASSARAM (${passed} verificações)`);
} catch (error) {
  console.error('\nFALHOU:', error.message);
  console.error('--- log do backend (fim) ---\n' + serverLog.slice(-3000));
  process.exitCode = 1;
} finally {
  child.kill('SIGTERM');
  mock.close();
}
