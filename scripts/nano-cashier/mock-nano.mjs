// Mock local do RPC Nano usado somente pelos testes do caixa. Não acessa rede externa.
import http from 'node:http';
import { randomBytes } from 'node:crypto';

const ALPH = '13456789abcdefghijkmnopqrstuwxyz';
const ADDR = /^nano_[13][13456789abcdefghijkmnopqrstuwxyz]{59}$/;
const DEV_GENESIS = '04270D7F11C4B2B472F2854C5A59F2A7E84226CE9ED799DE75744BD7D85FC9D9';

export function addressFor(index) {
  let n = BigInt(index) + 1n, s = '';
  for (let i = 0; i < 59; i++) { s += ALPH[Number(n % 32n)]; n = n / 32n + 7n; }
  return 'nano_1' + s.slice(0, 59);
}
const FAUCET = addressFor(0);

export const state = {
  indexes: new Map(),   // conta -> índice
  chains: new Map(),    // conta -> [{type, hash, amount, counterparty, confirmed}]
  pending: new Map(),   // hash do envio -> {to, from, amount, confirmed, pocketed}
  blockInfo: new Map(), // hash -> {block_account, amount, subtype, confirmed, link}
  sendsById: new Map(), // id -> hash
  sendCalls: 0,
  failSends: 0,
};

function newHash() { return randomBytes(32).toString('hex').toUpperCase(); }
function chain(acct) { if (!state.chains.has(acct)) state.chains.set(acct, []); return state.chains.get(acct); }
function balanceOf(acct) {
  let bal = 0n;
  for (const e of chain(acct)) if (e.confirmed) bal += e.type === 'receive' ? e.amount : -e.amount;
  return bal;
}
function receivableOf(acct) {
  let r = 0n;
  for (const p of state.pending.values()) if (p.to === acct && p.confirmed && !p.pocketed) r += p.amount;
  return r;
}
function pocket(sendHash, acct, confirmed) {
  const p = state.pending.get(sendHash);
  const hash = newHash();
  const first = chain(acct).length === 0;
  chain(acct).push({ type: 'receive', hash, amount: p.amount, counterparty: p.from, confirmed });
  state.blockInfo.set(hash, { block_account: acct, amount: p.amount.toString(), subtype: first ? 'open' : 'receive', confirmed: String(confirmed) });
  p.pocketed = true;
  return hash;
}
function setConfirmed(hash) {
  const info = state.blockInfo.get(hash);
  if (info) info.confirmed = 'true';
  for (const list of state.chains.values()) for (const e of list) if (e.hash === hash) e.confirmed = true;
  const p = state.pending.get(hash);
  if (p) p.confirmed = true;
}

function rpcAction(body) {
  switch (body.action) {
    case 'version':
      return { network: 'dev', network_identifier: DEV_GENESIS };
    case 'account_create':
      return { account: addressFor(Number(body.index) || 0) };
    case 'accounts_balances': {
      const out = {};
      for (const a of body.accounts) out[a] = { balance: balanceOf(a).toString(), receivable: receivableOf(a).toString() };
      return { balances: out };
    }
    case 'receivable': {
      const blocks = [];
      for (const [h, p] of state.pending) if (p.to === body.account && p.confirmed && !p.pocketed) blocks.push(h);
      return { blocks };
    }
    case 'receivable_exists': {
      const p = state.pending.get(body.hash);
      return { exists: p && !p.pocketed ? '1' : '0' };
    }
    case 'receive': {
      const p = state.pending.get(body.block);
      if (!p || p.pocketed || p.to !== body.account || !p.confirmed) throw new Error('Block not receivable');
      return { block: pocket(body.block, body.account, true) };
    }
    case 'validate_account_number':
      return { valid: ADDR.test(body.account) ? '1' : '0' };
    case 'account_history': {
      if (body.reverse !== 'true' && body.reverse !== true) throw new Error('mock exige reverse=true');
      const list = chain(body.account);
      if (list.length === 0) return { error: 'Account not found' };
      const count = Number(body.count);
      let start = 0;
      if (body.head) {
        start = list.findIndex(e => e.hash === body.head);
        if (start < 0) throw new Error('head desconhecido');
      }
      const res = { account: body.account, history: list.slice(start, start + count).map(e => ({
        type: e.type, account: e.counterparty, amount: e.amount.toString(), hash: e.hash, confirmed: String(e.confirmed) })) };
      if (start + count < list.length) res.next = list[start + count].hash;
      return res;
    }
    case 'block_info': {
      const info = state.blockInfo.get(body.hash);
      if (!info) throw new Error('Block not found');
      const res = { block_account: info.block_account, amount: info.amount, subtype: info.subtype, confirmed: info.confirmed };
      if (info.link) res.contents = { link_as_account: info.link };
      return res;
    }
    case 'send': {
      state.sendCalls++;
      if (state.failSends > 0) { state.failSends--; const e = new Error('simulated node failure'); e.status = 500; throw e; }
      if (body.id && state.sendsById.has(body.id)) return { block: state.sendsById.get(body.id) };
      if (balanceOf(body.source) < BigInt(body.amount)) throw new Error('Insufficient balance');
      const hash = newHash();
      chain(body.source).push({ type: 'send', hash, amount: BigInt(body.amount), counterparty: body.destination, confirmed: true });
      state.blockInfo.set(hash, { block_account: body.source, amount: body.amount, subtype: 'send', confirmed: 'true', link: body.destination });
      state.pending.set(hash, { to: body.destination, from: body.source, amount: BigInt(body.amount), confirmed: true, pocketed: false });
      if (body.id) state.sendsById.set(body.id, hash);
      return { block: hash };
    }
    default:
      throw new Error('unsupported action ' + body.action);
  }
}

function controlAction(op) {
  if (op.op === 'fund') {
    const hash = newHash();
    const amount = BigInt(op.amount);
    chain(FAUCET).push({ type: 'send', hash, amount, counterparty: op.to, confirmed: true });
    state.blockInfo.set(hash, { block_account: FAUCET, amount: op.amount, subtype: 'send', confirmed: 'true', link: op.to });
    state.pending.set(hash, { to: op.to, from: FAUCET, amount, confirmed: op.confirmed !== false, pocketed: false });
    return { hash };
  }
  if (op.op === 'autopocket') return { receiveHash: pocket(op.hash, state.pending.get(op.hash).to, op.confirmed !== false) };
  if (op.op === 'confirm') { setConfirmed(op.hash); return { ok: true }; }
  if (op.op === 'failSend') { state.failSends = op.n || 1; return { failSends: state.failSends }; }
  if (op.op === 'stats') return { sendCalls: state.sendCalls, sends: state.sendsById.size };
  throw new Error('unknown ctl op');
}

export function startMock(port) {
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', c => raw += c);
    req.on('end', () => {
      try {
        const body = raw ? JSON.parse(raw) : {};
        const result = req.url === '/ctl' ? controlAction(body) : rpcAction(body);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result));
      } catch (e) {
        res.writeHead(e.status || 200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
  });
  return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve(server)));
}
