import prisma from '../../utils/db';
import { WalletService } from '../wallet/wallet.service';
import type { NanoWithdrawal } from '@prisma/client';

export class CashierError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const units = 10n ** 30n; // raw por XNO
const hash = /^[0-9A-F]{64}$/i;
const address = /^nano_[13][13456789abcdefghijkmnopqrstuwxyz]{59}$/;
const unavailable = () => new CashierError(503, 'Não foi possível consultar o nó Nano.');

export function amountRaw(input: unknown) {
  if (typeof input !== 'string' || !/^\d{1,9}([.,]\d{1,30})?$/.test(input))
    throw new CashierError(400, 'Informe um valor válido em XNO.');
  const [whole, frac = ''] = input.replace(',', '.').split('.');
  const raw = BigInt(whole) * units + BigInt(frac.padEnd(30, '0'));
  if (raw <= 0n || raw >= 2n ** 128n) throw new CashierError(400, 'Valor fora do intervalo.');
  return raw.toString();
}
function display(raw: string) {
  if (!/^\d{1,39}$/.test(raw)) throw unavailable();
  const value = BigInt(raw);
  const fraction = (value % units).toString().padStart(30, '0').replace(/0+$/, '');
  return (value / units).toString() + (fraction ? '.' + fraction : '');
}
function formatCents(cents: bigint) {
  return `${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`;
}

const genesis: Record<string, string> = {
  dev: '04270D7F11C4B2B472F2854C5A59F2A7E84226CE9ED799DE75744BD7D85FC9D9',
  live: '991CF190094C00F0B68E2E5F75F6BEE95A2E0BD93CEAA4A6734DB9F19B728948',
};

export const CENTS_PER_XNO = 100000n;
export function realBettingEnabled() {
  return process.env.NANO_NETWORK === 'live' && process.env.ALLOW_REAL_BETTING === 'true';
}
export function isColdWalletPayoutMode() {
  return process.env.NANO_CASHOUT_MODE !== 'hot_wallet';
}
export function coldWalletAddress() {
  const raw = String(process.env.NANO_COLD_WALLET_ADDRESS || '').trim();
  return address.test(raw) ? raw : '';
}
export function isValidNanoAddress(addr: string) {
  return address.test(addr);
}

export function configuredNetwork() {
  const name = process.env.NANO_NETWORK || '';
  if (!Object.hasOwn(genesis, name) || !process.env.NANO_RPC_URL ||
      !hash.test(process.env.NANO_WALLET_ID || '')) return null;
  return name;
}

export function isSimulatorEnabled() {
  return configuredNetwork() === 'dev' && process.env.NANO_SIMULATOR === 'true';
}

export function isLiveAllowedOnRequest(secure: boolean) {
  return secure || process.env.NANO_ALLOW_HTTP_LIVE === 'true';
}

/** Converte raw em centavos de MXC. Crédito arredonda para baixo; débito, para cima. */
export function centsFor(raw: string | bigint, rounding: 'floor' | 'ceil') {
  const value = BigInt(raw) * CENTS_PER_XNO;
  return rounding === 'floor' ? value / units : (value + units - 1n) / units;
}

async function rpc(url: string, action: string, fields: Record<string, string | string[]> = {}, allowErrors: string[] = []) {
  const response = await fetch(url, {
    method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...fields }), signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw unavailable();
  const data = await response.json();
  if (!data || (data.error && !allowErrors.includes(String(data.error)))) throw unavailable();
  return data;
}

export async function accountFor(userId: string, secure: boolean) {
  const network = configuredNetwork();
  if (!network || (network === 'live' && !isLiveAllowedOnRequest(secure))) throw new CashierError(503, 'Caixa cripto indisponível neste ambiente.');
  const rpcUrl = process.env.NANO_RPC_URL!;
  const wallet = process.env.NANO_WALLET_ID!.toUpperCase();
  const version = await rpc(rpcUrl, 'version');
  if (version.network !== network || version.network_identifier !== genesis[network]) throw unavailable();
  const where = { userId_network: { userId, network } };
  let entry = await prisma.nanoAccount.upsert({ where, create: { userId, network, wallet }, update: {} });
  if (entry.wallet !== wallet || entry.network !== network) {
    const pendingWithdrawal = await prisma.nanoWithdrawal.findFirst({ where: { userId, network, confirmed: false } });
    if (pendingWithdrawal) throw new CashierError(409, 'Há saque pendente na carteira anterior antes da troca de rede/carteira.');
    entry = await prisma.nanoAccount.update({ where, data: { network, wallet, address: null } });
  }
  if (entry.address) return { rpcUrl, userId, wallet, account: entry.address, network };
  const result = await rpc(rpcUrl, 'account_create', { wallet, index: String(entry.index), work: 'false' });
  if (!address.test(result.account)) throw unavailable();
  await prisma.nanoAccount.update({ where, data: { address: result.account } });
  return { rpcUrl, userId, wallet, account: result.account as string, network };
}
type Account = Awaited<ReturnType<typeof accountFor>>;
async function balances(a: Account) {
  const data = await rpc(a.rpcUrl, 'accounts_balances', { accounts: [a.account], include_only_confirmed: 'true' });
  const balance = data.balances?.[a.account];
  if (!balance) throw unavailable();
  return { balance: display(balance.balance), receivable: display(balance.receivable) };
}

/** Puxa para a carteira do nó os blocos pendentes de recebimento. O crédito é feito depois, por creditIncoming. */
export async function receive(a: Account) {
  const result = await rpc(a.rpcUrl, 'receivable', { account: a.account, count: '8', include_only_confirmed: 'true' });
  for (const block of result.blocks || []) {
    if (!hash.test(block)) throw unavailable();
    // O nó pode já ter recebido este bloco pelo scanner da própria carteira.
    try { await rpc(a.rpcUrl, 'receive', { wallet: a.wallet, account: a.account, block }); }
    catch (error) {
      const remaining = await rpc(a.rpcUrl, 'receivable_exists', { hash: block });
      if (remaining.exists !== '0') throw error;
    }
  }
}

/** Lista os blocos de recebimento da conta desde o bloco de abertura, paginando pelo campo `next`. */
async function incomingBlocks(a: Account) {
  const blocks: string[] = [];
  let head: string | undefined;
  for (let page = 0; page < 10000; page++) {
    const data = await rpc(a.rpcUrl,
      'account_history',
      { account: a.account, count: '500', reverse: 'true', ...(head ? { head } : {}) },
      head ? [] : ['Account not found'],
    );
    if (data.error === 'Account not found') return blocks;
    for (const entry of Array.isArray(data.history) ? data.history : []) {
      if (entry.type !== 'receive') continue;
      if (!hash.test(entry.hash)) throw unavailable();
      blocks.push(entry.hash);
    }
    if (!data.next) return blocks;
    if (data.next === head) throw unavailable();
    head = data.next;
  }
  throw unavailable();
}

/** Credita uma vez cada bloco recebido. A chave única de NanoDeposit impede crédito duplicado em chamadas concorrentes. */
async function creditBlock(a: Account, block: string, amount: string) {
  const {userId, network} = a;
  const balanceKey = network === 'dev' ? 'demoBalance' : 'realBalance';
  const cents = centsFor(amount, 'floor');
  try {
    await prisma.$transaction(async tx => {
      await tx.nanoDeposit.create({ data: { userId, network, block, amountRaw: amount, creditedCents: cents } });
      if (cents === 0n) return;
      await WalletService.lockWallet(tx, userId);
      const wallet = await tx.wallet.findUnique({ where: { userId } });
      if (!wallet) throw unavailable();
      const balanceBefore = wallet[balanceKey];
      const balanceAfter = balanceBefore + cents;
      await tx.wallet.update({ where: { userId }, data: { [balanceKey]: balanceAfter } });
      await tx.creditLedger.create({
        data: { userId, eventType: 'DEPOSIT_CRYPTO', amountDelta: cents, balanceBefore, balanceAfter, mode: a.network === 'dev' ? 'DEMO' : 'REAL' },
      });
    });
  } catch (error: any) {
    if (error?.code === 'P2002') return; // já creditado por outra requisição
    throw error;
  }
}

/** Credita depósitos confirmados que ainda não estão em NanoDeposit, inclusive os recebidos automaticamente pelo nó. */
export async function creditIncoming(a: Account) {
  const blocks = await incomingBlocks(a);
  if (!blocks.length) return;
  const known = new Set((await prisma.nanoDeposit.findMany({
    where: { network: a.network, block: { in: blocks } }, select: { block: true },
  })).map(row => row.block));
  for (const block of blocks.reverse()) {
    if (known.has(block)) continue;
    const info = await rpc(a.rpcUrl, 'block_info', { hash: block, json_block: 'true' });
    if (info.confirmed !== 'true') continue; // tenta de novo na próxima consulta
    if (info.block_account !== a.account || !['receive', 'open'].includes(info.subtype)) throw unavailable();
    if (!/^[1-9]\d{0,38}$/.test(info.amount)) continue; // bloco de valor zero
    await creditBlock(a, block, info.amount);
  }
}

async function confirm(a: Account, row: NanoWithdrawal) {
  if (!row.block || row.confirmed) return row;
  const info = await rpc(a.rpcUrl, 'block_info', { hash: row.block, json_block: 'true' });
  if (info.block_account !== row.source || info.amount !== row.amountRaw || info.subtype !== 'send' ||
      info.contents?.link_as_account !== row.destination) throw unavailable();
  if (info.confirmed !== 'true') return row;
  return prisma.nanoWithdrawal.update({ where: { id: row.id }, data: { confirmed: true } });
}
function withdrawal(row: NanoWithdrawal) {
  const status = row.status && row.status !== 'PENDING'
    ? row.status
    : row.confirmed ? 'CONFIRMED' : row.block ? 'BROADCAST' : 'PENDING_AUDIT';
  return {
    id: row.id,
    requestId: row.requestId,
    destination: row.destination,
    amount: display(row.amountRaw),
    status,
    payoutMode: row.payoutMode || 'COLD_WALLET',
    block: row.block,
    createdAt: row.createdAt,
    auditedAt: row.auditedAt,
    rejectedReason: row.rejectedReason,
  };
}

/** Envia o saque. Reenviar com o mesmo `id` não duplica o envio (idempotência do RPC `send`, a confirmar na doc oficial). */
async function broadcast(a: Account, row: NanoWithdrawal) {
  if (row.payoutMode === 'COLD_WALLET' || row.status === 'PENDING_AUDIT' || row.status === 'REJECTED') {
    return row;
  }
  const result = await rpc(a.rpcUrl, 'send', { wallet: a.wallet, source: a.account, destination: row.destination, amount: row.amountRaw, id: row.id });
  if (!hash.test(result.block)) throw unavailable();
  const sent = await prisma.nanoWithdrawal.update({ where: { id: row.id }, data: { block: result.block, status: 'BROADCAST' } });
  return confirm(a, sent);
}

export async function snapshot(a: Account) {
  await creditIncoming(a);
  const pending = await prisma.nanoWithdrawal.findFirst({
    where: { userId: a.userId, network: a.network, confirmed: false, status: { not: 'REJECTED' } },
  });
  if (pending && !pending.block && pending.payoutMode === 'HOT_WALLET' && !isColdWalletPayoutMode()) {
    await broadcast(a, pending).catch(() => undefined); // tentará de novo na próxima consulta
  } else if (pending?.block) {
    await confirm(a, pending).catch(() => undefined);
  }
  const [wallet, recent] = await Promise.all([
    prisma.wallet.findUnique({ where: { userId: a.userId } }),
    prisma.nanoWithdrawal.findMany({ where: { userId: a.userId, network: a.network }, orderBy: { createdAt: 'desc' }, take: 15 }),
  ]);
  return {
    address: a.account, network: a.network, ...await balances(a),
    realBalanceFormatted: formatCents(wallet?.realBalance ?? 0n),
    demoBalanceFormatted: formatCents(wallet?.demoBalance ?? 0n),
    mxcPerXno: formatCents(CENTS_PER_XNO),
    payoutMode: isColdWalletPayoutMode() ? 'COLD_WALLET' : 'HOT_WALLET',
    withdrawals: recent.map(withdrawal),
  };
}

export interface WithdrawalDraft { destination: string; requestId: string; amount: string }

/** Lê e valida o formato do pedido de saque (endereço, identificador e valor em raw). */
export function parseWithdrawal(a: Account, input: Record<string, unknown>): WithdrawalDraft {
  const { destination, requestId } = input;
  const amount = amountRaw(input.amount);
  if (typeof requestId !== 'string' || !/^[a-f\d]{32}$/i.test(requestId) || typeof destination !== 'string' ||
      !address.test(destination) || destination === a.account || destination === 'nano_1111111111111111111111111111111111111111111111111111hifc8npp')
    throw new CashierError(400, 'Confira o endereço de destino e a identificação do saque.');
  return { destination, requestId, amount };
}

export function findWithdrawal(a: Account, requestId: string) {
  return prisma.nanoWithdrawal.findUnique({ where: { userId_network_requestId: { userId: a.userId, network: a.network, requestId } } });
}

/** Valor em XNO, como aparece para o jogador. */
export function formatXno(raw: string) {
  return display(raw);
}

async function assertValidNanoDestination(a: Account, destination: string) {
  if (!address.test(destination)) throw new CashierError(400, 'Endereço Nano inválido.');
  try {
    if ((await rpc(a.rpcUrl, 'validate_account_number', { account: destination })).valid !== '1') {
      throw new CashierError(400, 'Endereço Nano inválido.');
    }
  } catch (err) {
    if (err instanceof CashierError) throw err;
    if (!isColdWalletPayoutMode()) throw unavailable();
  }
}

/**
 * Confere, sem debitar nada, se o saque passaria agora: endereço válido, mínimo de 10 XNO, nenhum saque ativo em aberto
 * e saldo suficiente (no modo Cold Wallet valida apenas o saldo interno da conta do jogador).
 */
export async function precheckWithdrawal(a: Account, draft: WithdrawalDraft) {
  await assertValidNanoDestination(a, draft.destination);
  if (BigInt(draft.amount) < 10n * units) throw new CashierError(400, 'O saque mínimo é de 10 XNO.');
  if (await prisma.nanoWithdrawal.findFirst({
    where: { userId: a.userId, network: a.network, confirmed: false, status: { not: 'REJECTED' } },
  })) {
    throw new CashierError(409, 'Aguarde a auditoria ou confirmação do saque anterior.');
  }
  if (!isColdWalletPayoutMode()) {
    const current = await balances(a);
    if (BigInt(draft.amount) > (current.balance === '0' ? 0n : BigInt(amountRaw(current.balance))))
      throw new CashierError(400, 'Saldo confirmado insuficiente.');
  }
  const wallet = await prisma.wallet.findUnique({ where: { userId: a.userId } });
  const balanceKey = a.network === 'dev' ? 'demoBalance' : 'realBalance';
  if (!wallet || wallet[balanceKey] < centsFor(draft.amount, 'ceil'))
    throw new CashierError(400, a.network === 'dev' ? 'Saldo de teste insuficiente para este saque.' : 'Saldo real insuficiente para este saque.');
}

export async function requestWithdrawal(a: Account, input: Record<string, unknown>) {
  const { destination, requestId, amount } = parseWithdrawal(a, input);
  await assertValidNanoDestination(a, destination);
  const cold = isColdWalletPayoutMode();
  const row = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "index" FROM "NanoAccount" WHERE "userId" = ${a.userId} AND network = ${a.network} FOR UPDATE`;
    const existing = await tx.nanoWithdrawal.findUnique({ where: { userId_network_requestId: { userId: a.userId, network: a.network, requestId } } });
    if (existing) {
      if (existing.amountRaw !== amount || existing.destination !== destination)
        throw new CashierError(409, 'Identificador já utilizado para outro saque.');
      return existing;
    }
    if (BigInt(amount) < 10n * units) throw new CashierError(400, 'O saque mínimo é de 10 XNO.');
    if (await tx.nanoWithdrawal.findFirst({
      where: { userId: a.userId, network: a.network, confirmed: false, status: { not: 'REJECTED' } },
    })) {
      throw new CashierError(409, 'Aguarde a auditoria ou confirmação do saque anterior.');
    }
    if (!cold) {
      const current = await balances(a);
      if (BigInt(amount) > (current.balance === '0' ? 0n : BigInt(amountRaw(current.balance))))
        throw new CashierError(400, 'Saldo confirmado insuficiente.');
    }
    const debit = centsFor(amount, 'ceil');
    await WalletService.lockWallet(tx, a.userId);
    const wallet = await tx.wallet.findUnique({ where: { userId: a.userId } });
    if (!wallet) throw unavailable();
    const balanceKey = a.network === 'dev' ? 'demoBalance' : 'realBalance';
    if (wallet[balanceKey] < debit) throw new CashierError(400, a.network === 'dev' ? 'Saldo de teste insuficiente para este saque.' : 'Saldo real insuficiente para este saque.');
    const balanceAfter = wallet[balanceKey] - debit;
    await tx.wallet.update({ where: { userId: a.userId }, data: { [balanceKey]: balanceAfter } });
    await tx.creditLedger.create({
      data: { userId: a.userId, eventType: 'WITHDRAW_CRYPTO', amountDelta: -debit, balanceBefore: wallet[balanceKey], balanceAfter, mode: a.network === 'dev' ? 'DEMO' : 'REAL' },
    });
    return tx.nanoWithdrawal.create({
      data: {
        userId: a.userId,
        network: a.network,
        source: a.account,
        requestId,
        destination,
        amountRaw: amount,
        debitedCents: debit,
        status: cold ? 'PENDING_AUDIT' : 'PENDING',
        payoutMode: cold ? 'COLD_WALLET' : 'HOT_WALLET',
      },
    });
  }, { timeout: 16000 });
  if (cold || row.payoutMode === 'COLD_WALLET') return withdrawal(row);
  if (row.block) return withdrawal(await confirm(a, row));
  return withdrawal(await broadcast(a, row));
}

export async function simulateDeposit(a: Account, inputAmount?: unknown) {
  if (!isSimulatorEnabled()) throw new CashierError(403, 'Simulador indisponível neste ambiente.');
  const raw = amountRaw(typeof inputAmount === 'string' && inputAmount.trim() ? inputAmount.trim() : '10');
  const ctlUrl = new URL('/ctl', a.rpcUrl).toString();
  const response = await fetch(ctlUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ op: 'fund', to: a.account, amount: raw }),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw unavailable();
  const data = await response.json();
  if (!data || data.error) throw unavailable();
  await receive(a);
  return snapshot(a);
}
