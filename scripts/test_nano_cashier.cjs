// Requires an isolated, migrated PostgreSQL database and a funded Nano dev wallet.
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const cashier = require('../backend/dist/modules/nano/cashier');
const prisma = require('../backend/dist/utils/db').default;
const requestId = () => randomBytes(16).toString('hex');

async function rpc(action, fields = {}) {
  const response = await fetch(process.env.NANO_RPC_URL, {
    method: 'POST', body: JSON.stringify({ action, ...fields }), signal: AbortSignal.timeout(15000),
  });
  const data = await response.json();
  assert.ok(!data.error, data.error);
  return data;
}
async function until(ready) {
  for (let i = 0; i < 60; i++) {
    if (await ready()) return;
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw Error('Tempo de confirmação excedido.');
}
async function main() {
  assert.equal(process.env.NANO_NETWORK, 'dev');
  assert.equal((await rpc('version')).network, 'dev');
  const bank = process.env.NANO_TEST_FAUCET;
  assert.ok(bank && process.env.NANO_WALLET_ID && process.env.DATABASE_URL);
  const user = await prisma.user.create({ data: { username: 'qa-' + randomUUID(), password_hash: 'test-only' } });
  const account = await cashier.accountFor(user.id, false);
  assert.equal((await cashier.snapshot(account)).balance, '0');
  assert.equal((await cashier.accountFor(user.id, false)).account, account.account);
  await rpc('send', { wallet: process.env.NANO_WALLET_ID, source: bank, destination: account.account,
    amount: cashier.amountRaw('20.1234567'), id: randomUUID() });
  await until(async () => {
    await cashier.receive(account);
    return (await cashier.snapshot(account)).balance === '20.1234567';
  });
  const order = { requestId: requestId(), destination: bank, amount: '10.001' };
  await assert.rejects(cashier.requestWithdrawal(account, { ...order, amount: '9' }), /mínimo/);
  const fetchNormally = global.fetch;
  try {
    global.fetch = async (url, options) => {
      const result = await fetchNormally(url, options);
      if (JSON.parse(options.body).action === 'send') {
        assert.match((await result.json()).block, /^[A-F0-9]{64}$/);
        throw Error('Resposta perdida após transmissão.');
      }
      return result;
    };
    await assert.rejects(cashier.requestWithdrawal(account, order), /Resposta perdida/);
  } finally {
    global.fetch = fetchNormally;
  }
  assert.equal((await cashier.snapshot(account)).withdrawals[0].status, 'PENDING');
  await assert.rejects(cashier.requestWithdrawal(account, { ...order, requestId: requestId() }), /saque anterior/);
  const sent = await cashier.requestWithdrawal(account, order);
  assert.equal((await cashier.requestWithdrawal(account, order)).block, sent.block);
  await assert.rejects(cashier.requestWithdrawal(account, { ...order, amount: '1' }), /Identificador/);
  await until(async () => {
    const result = await cashier.snapshot(account);
    return result.balance === '10.1224567' && result.withdrawals.length === 1 && result.withdrawals[0].status === 'CONFIRMED';
  });
  assert.throws(() => cashier.amountRaw('0'));
  assert.equal(cashier.amountRaw('0,' + '0'.repeat(29) + '1'), '1');
  process.env.NANO_NETWORK = 'live';
  await assert.rejects(cashier.accountFor(user.id, false));
  await assert.rejects(cashier.accountFor(user.id, true));
  console.log('Depósito, saque, saldo, idempotência, recuperação e isolamento de rede verificados.');
}
main().catch(err => { console.error(err); process.exitCode = 1; }).finally(() => prisma.$disconnect());
