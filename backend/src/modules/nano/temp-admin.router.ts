import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Router, Request, Response } from 'express';
import prisma from '../../utils/db';
import { getIO } from '../../utils/socket';
import { emitWalletUpdate } from '../../utils/liveFeed';
import { AdminService } from '../admin/admin.service';
import { AuthService } from '../auth/auth.service';
import { requireAuth, requireAdmin, attachSession, type AuthenticatedRequest } from '../auth/auth.middleware';
import { persistEnvKey as writeEnvKey } from '../../utils/env-file';
import accountsAdminRouter from '../admin/accounts.admin.router';
import { adminActor, recordAdminAction } from '../admin/audit';
import { activitySnapshot, playerLiveDetail } from '../admin/activity';
import { BankService } from '../bank/bank.service';
import { getWinRates, updateWinRates, winRateSpecs } from '../../config/winRates';
import { WalletService } from '../wallet/wallet.service';
import {
  accountFor, CENTS_PER_XNO, realBettingEnabled, isColdWalletPayoutMode, coldWalletAddress, isValidNanoAddress,
  CashierError,
  configuredNetwork,
  isSimulatorEnabled,
  requestWithdrawal,
  simulateDeposit,
  snapshot,
} from './cashier';
import {
  listCashouts,
  buildDailyCashoutExport,
  approveCashout,
  rejectCashout,
  importSettlement,
} from './cashout-audit.service';

const router = Router();

const UNITS = 10n ** 30n;
const HEX_64 = /^[0-9A-Fa-f]{64}$/;
const SIM_WALLET_ID = 'ab'.repeat(32);
const LIVE_DEFAULT_RPC = 'http://127.0.0.1:7076';
const LIVE_DIR = '/var/lib/nano-live';
const LIVE_WALLET_FILE = path.join(LIVE_DIR, 'wallet-id.txt');
const LIVE_SEED_FILE = path.join(LIVE_DIR, 'wallet-seed.txt');

async function rpcCall(rpcUrl: string, body: Record<string, unknown>, timeoutMs = 4000) {
  const response = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  if (!data || data.error) throw new Error(data?.error || 'Erro no RPC Nano');
  return data;
}

function readSavedLiveWalletId() {
  try {
    if (!fs.existsSync(LIVE_WALLET_FILE)) return '';
    const value = fs.readFileSync(LIVE_WALLET_FILE, 'utf8').trim().toUpperCase();
    return HEX_64.test(value) ? value : '';
  } catch {
    return '';
  }
}

async function ensureLiveWallet(rpcUrl: string, preferredWalletId?: string, forceNew = false) {
  const candidates = forceNew
    ? []
    : [preferredWalletId?.trim().toUpperCase() || '', readSavedLiveWalletId()].filter(
        (id) => HEX_64.test(id) && id.toLowerCase() !== SIM_WALLET_ID
      );
  for (const candidate of candidates) {
    try {
      await rpcCall(rpcUrl, { action: 'wallet_info', wallet: candidate }, 3000);
      return candidate;
    } catch {
      // Try next candidate or create a fresh wallet in the node.
    }
  }
  const created = await rpcCall(rpcUrl, { action: 'wallet_create' }, 5000);
  const walletId = String(created.wallet || '').toUpperCase();
  if (!HEX_64.test(walletId)) throw new Error('Falha ao criar carteira no nó Nano.');
  try {
    const exported = await rpcCall(rpcUrl, { action: 'wallet_export', wallet: walletId }, 5000);
    const parsed = JSON.parse(String(exported.json || '{}'));
    fs.mkdirSync(LIVE_DIR, { recursive: true });
    fs.writeFileSync(LIVE_WALLET_FILE, `${walletId}\n`, { mode: 0o600 });
    if (parsed.seed) {
      fs.writeFileSync(LIVE_SEED_FILE, `${parsed.seed}\n`, { mode: 0o600 });
    }
  } catch {
    // Best-effort local backup of wallet ID and seed.
  }
  return walletId;
}

function resolveRepoRoot() {
  const candidates = [
    path.resolve(__dirname, '../../../../'),
    path.resolve(process.cwd(), '..'),
    '/root/xcyber-matrix-casino',
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'scripts/crypto-mode.sh'))) return dir;
  }
  return '/root/xcyber-matrix-casino';
}

function resolveEnvFile() {
  if (process.env.CRYPTO_ENV_FILE) return process.env.CRYPTO_ENV_FILE;
  const cwdEnv = path.resolve(process.cwd(), '.env');
  if (fs.existsSync(cwdEnv)) return cwdEnv;
  return path.join(resolveRepoRoot(), 'backend/.env');
}

function resolveAdminHtml() {
  const candidates = [
    path.resolve(process.cwd(), '../admin.html'),
    path.join(resolveRepoRoot(), 'admin.html'),
    path.join(resolveRepoRoot(), 'frontend/public/admin.html'),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) return file;
  }
  return candidates[1];
}

function formatCentsMxc(cents: bigint) {
  const sign = cents < 0n ? '-' : '';
  const abs = cents < 0n ? -cents : cents;
  return `${sign}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
}

function formatRawXno(raw: string) {
  if (!/^\d{1,39}$/.test(raw)) return raw;
  const val = BigInt(raw);
  const frac = (val % UNITS).toString().padStart(30, '0').replace(/0+$/, '');
  return `${val / UNITS}${frac ? `.${frac}` : ''}`;
}

function runCryptoMode(args: string[]): Promise<string> {
  const root = resolveRepoRoot();
  const script = path.join(root, 'scripts/crypto-mode.sh');
  return new Promise((resolve, reject) => {
    const child = spawn('bash', [script, ...args], {
      cwd: root,
      env: { ...process.env, CRYPTO_ENV_FILE: resolveEnvFile() },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Tempo limite excedido ao executar scripts/crypto-mode.sh'));
    }, 15000);
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stderr.on('data', (chunk) => { err += chunk; });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out.trim());
      else reject(new Error(err.trim() || out.trim() || `crypto-mode.sh saiu com código ${code}`));
    });
  });
}

function persistEnvKey(key: string, value: string) {
  writeEnvKey(key, value, resolveEnvFile());
}

function currentMode(): 'OFF' | 'SIM' | 'DEV' | 'LIVE' {
  const net = configuredNetwork();
  if (!net) return 'OFF';
  if (net === 'dev' && isSimulatorEnabled()) return 'SIM';
  if (net === 'dev') return 'DEV';
  return 'LIVE';
}

async function checkRpcHealth() {
  const rpcUrl = process.env.NANO_RPC_URL || '';
  if (!rpcUrl) return { ok: false, error: 'NANO_RPC_URL não configurado' };
  try {
    const data = await rpcCall(rpcUrl, { action: 'version' }, 2500);
    let blockCount: { count?: string; unchecked?: string; cemented?: string } | null = null;
    try {
      const bc = await rpcCall(rpcUrl, { action: 'block_count' }, 2000);
      blockCount = {
        count: String(bc.count || '0'),
        unchecked: String(bc.unchecked || '0'),
        cemented: String(bc.cemented || '0'),
      };
    } catch {
      // Optional on mock RPC.
    }
    let walletInfo: { balanceXno: string; accountsCount: number } | null = null;
    const walletId = process.env.NANO_WALLET_ID || '';
    if (HEX_64.test(walletId)) {
      try {
        const wi = await rpcCall(rpcUrl, { action: 'wallet_info', wallet: walletId }, 2000);
        walletInfo = {
          balanceXno: formatRawXno(String(wi.balance || '0')),
          accountsCount: Number(wi.accounts_count || 0),
        };
      } catch {
        // Optional on mock RPC.
      }
    }
    return {
      ok: true,
      network: String(data.network || ''),
      identifier: String(data.network_identifier || ''),
      blockCount,
      walletInfo,
    };
  } catch (error: any) {
    return { ok: false, error: error?.message || 'Falha de conexão com RPC' };
  }
}

async function buildFullState() {
  const activeNet = configuredNetwork() ?? 'live';
  const [rpcHealth, stats, users, deposits, withdrawals, pendingAuditCashoutsCount] = await Promise.all([
    checkRpcHealth(),
    AdminService.getSystemStats(),
    prisma.user.findMany({
      take: 50,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        username: true,
        role: true,
        createdAt: true,
        wallets: { select: { demoBalance: true, realBalance: true } },
        nanoAccounts: { where: { network: activeNet }, select: { index: true, network: true, address: true } },
      },
    }),
    prisma.nanoDeposit.findMany({
      where: { network: activeNet },
      take: 25,
      orderBy: { createdAt: 'desc' },
      include: { user: { select: { username: true } } },
    }),
    prisma.nanoWithdrawal.findMany({
      where: { network: activeNet },
      take: 25,
      orderBy: { createdAt: 'desc' },
      include: { account: { select: { user: { select: { username: true } } } } },
    }),
    prisma.nanoWithdrawal.count({
      where: { network: activeNet, confirmed: false, status: { in: ['PENDING_AUDIT', 'PENDING'] } },
    }),
  ]);

  return {
    config: {
      mode: currentMode(),
      network: configuredNetwork(),
      rpcUrl: process.env.NANO_RPC_URL || '',
      walletId: process.env.NANO_WALLET_ID || '',
      centsPerXno: CENTS_PER_XNO.toString(),
      simulator: isSimulatorEnabled(),
      allowRealBetting: realBettingEnabled(),
      allowHttpLive: process.env.NANO_ALLOW_HTTP_LIVE === 'true',
      liveDefaultRpc: LIVE_DEFAULT_RPC,
      savedLiveWalletId: readSavedLiveWalletId(),
      cashoutMode: isColdWalletPayoutMode() ? 'cold_wallet' : 'hot_wallet',
      coldWalletAddress: coldWalletAddress(),
    },
    rpcHealth,
    stats: { ...stats, pendingAuditCashoutsCount },
    users: users.map((u) => ({
      id: u.id,
      username: u.username,
      role: u.role,
      createdAt: u.createdAt,
      demoBalanceMxc: formatCentsMxc(u.wallets?.demoBalance ?? 0n),
      realBalanceMxc: formatCentsMxc(u.wallets?.realBalance ?? 0n),
      nanoAccount: u.nanoAccounts[0] ?? null,
    })),
    deposits: deposits.map((d) => ({
      id: d.id,
      userId: d.userId,
      username: d.user?.username || 'unknown',
      block: d.block,
      amountXno: formatRawXno(d.amountRaw),
      creditedMxc: formatCentsMxc(d.creditedCents),
      createdAt: d.createdAt,
    })),
    withdrawals: withdrawals.map((w) => ({
      id: w.id,
      userId: w.userId,
      username: w.account?.user?.username || 'unknown',
      requestId: w.requestId,
      source: w.source,
      destination: w.destination,
      amountXno: formatRawXno(w.amountRaw),
      block: w.block,
      confirmed: w.confirmed,
      payoutMode: w.payoutMode || 'COLD_WALLET',
      rejectedReason: w.rejectedReason || null,
      status: w.status && w.status !== 'PENDING' ? w.status : (w.confirmed ? 'CONFIRMED' : w.block ? 'BROADCAST' : 'PENDING_AUDIT'),
      createdAt: w.createdAt,
    })),
  };
}

function handleError(res: Response, error: unknown, fallbackStatus = 400) {
  if (error instanceof CashierError) return res.status(error.status).json({ error: error.message });
  const message = error instanceof Error ? error.message : 'Erro inesperado na gestão crypto.';
  return res.status(fallbackStatus).json({ error: message });
}

router.use((_req, res, next) => {
  if (process.env.DISABLE_TEMP_ADMIN === 'true') {
    return res.status(404).json({ error: 'Painel temporário desabilitado.' });
  }
  res.set('Cache-Control', 'no-store');
  return next();
});

router.get(['/', '/panel'], (_req: Request, res: Response) => {
  const htmlPath = resolveAdminHtml();
  if (!fs.existsSync(htmlPath)) {
    return res.status(404).json({ error: 'Arquivo admin.html não encontrado.' });
  }
  return res.sendFile(htmlPath);
});

// A página do painel é pública; todas as rotas de dados e de operação abaixo exigem sessão ADMIN.
// TEMP_ADMIN_NO_AUTH=true devolve o acesso sem login e só deve ser usado em máquina isolada de desenvolvimento.
// A conferência é feita a cada requisição: o painel pode passar a exigir login sem reiniciar o backend.
const panelOpen = () => process.env.TEMP_ADMIN_NO_AUTH === 'true';
if (panelOpen()) {
  console.warn('[TEMP_ADMIN] TEMP_ADMIN_NO_AUTH=true: /api/crypto-admin está sem autenticação.');
}
router.use(async (req: AuthenticatedRequest, res: Response, next) => {
  if (!panelOpen()) return requireAuth(req, res, () => requireAdmin(req, res, next));
  // Painel aberto: ninguém é recusado, mas a sessão de quem opera (se houver) entra no registro de ações.
  await attachSession(req);
  return next();
});

/**
 * Fecha o painel: daqui em diante só entra quem tem sessão de administrador. Só aceita o pedido de quem já
 * está no site como administrador, para ninguém se trancar do lado de fora. O caminho de volta (painel sem
 * login) não existe pela API: exige editar o .env no servidor.
 */
router.post('/require-login', async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user || req.account?.role !== 'ADMIN') {
      return res.status(403).json({
        error: 'Entre no site com uma conta administradora, neste navegador, antes de exigir login no painel.',
        code: 'ADMIN_SESSION_REQUIRED',
      });
    }
    process.env.TEMP_ADMIN_NO_AUTH = 'false';
    persistEnvKey('TEMP_ADMIN_NO_AUTH', 'false');
    await recordAdminAction(req, 'PANEL_LOGIN_REQUIRED', null);
    return res.json({ ok: true });
  } catch (error) {
    return handleError(res, error, 500);
  }
});

// Gestão de contas, e-mails e trilha de ações (seção "Usuários" do painel).
router.use(accountsAdminRouter);

// ── Banca do cassino (disponível no painel de gestão, com suporte a base inicial em XNO) ──
router.get('/bank', async (_req: Request, res: Response) => {
  try {
    return res.json(await BankService.summary());
  } catch (error) {
    return handleError(res, error, 500);
  }
});

router.put('/bank/config', async (req: Request, res: Response) => {
  try {
    const summary = await BankService.configure(
      { retainPercent: req.body?.retainPercent, maxRoundPercent: req.body?.maxRoundPercent },
      adminActor(req),
    );
    await recordAdminAction(req, 'BANK_CONFIG', null, { retainPercent: summary.retainPercent, maxRoundPercent: summary.maxRoundPercent });
    return res.json(summary);
  } catch (error) {
    return handleError(res, error, 400);
  }
});

const tempBankMoves = {
  allocate: ['BANK_ALLOCATE', BankService.allocate.bind(BankService)],
  withdraw: ['BANK_WITHDRAW_POOL', BankService.withdrawPool.bind(BankService)],
  'retained-to-pool': ['BANK_RETAINED_TO_POOL', BankService.retainedToPool.bind(BankService)],
  'withdraw-retained': ['BANK_WITHDRAW_RETAINED', BankService.withdrawRetained.bind(BankService)],
  'set-base-xno': ['BANK_ALLOCATE', BankService.setBaseXno.bind(BankService)],
} as const;

router.post('/bank/:move', async (req: Request, res: Response) => {
  const move = tempBankMoves[req.params.move as keyof typeof tempBankMoves];
  if (!move) return res.status(404).json({ error: 'Operação de banca desconhecida.' });
  try {
    const note = typeof req.body?.note === 'string' ? req.body.note : undefined;
    const rawAmount = req.params.move === 'set-base-xno' ? (req.body?.amountXno ?? req.body?.amountMxc) : req.body?.amountMxc;
    const summary = await move[1](rawAmount, adminActor(req), note);
    await recordAdminAction(req, move[0], null, {
      ...(req.params.move === 'set-base-xno' ? { amountXno: Number(rawAmount) } : { amountMxc: Number(rawAmount) }),
      ...(note ? { reason: note.slice(0, 200) } : {}),
    });
    return res.json(summary);
  } catch (error) {
    return handleError(res, error, 400);
  }
});

// ── Odds / Taxas de acerto selecionáveis por jogo e tipo de escolha ──
router.get('/win-rates', (_req: Request, res: Response) => {
  return res.json({ rates: getWinRates(), specs: winRateSpecs });
});

router.put('/win-rates', async (req: Request, res: Response) => {
  try {
    const rates = updateWinRates(req.body);
    await recordAdminAction(req, 'WIN_RATES_UPDATED', null);
    getIO()?.emit('environment:changed');
    return res.json({ rates, specs: winRateSpecs });
  } catch (error) {
    return handleError(res, error, 400);
  }
});

// ── Jogadores online e atividade em tempo real ──
router.get('/online-players', async (_req: Request, res: Response) => {
  try {
    return res.json(await activitySnapshot());
  } catch (error) {
    return handleError(res, error, 500);
  }
});

router.get('/online-players/:id', async (req: Request, res: Response) => {
  try {
    const detail = await playerLiveDetail(req.params.id);
    if (!detail) return res.status(404).json({ error: 'Jogador não encontrado.' });
    return res.json(detail);
  } catch (error) {
    return handleError(res, error, 500);
  }
});

router.get('/state', async (req: AuthenticatedRequest, res: Response) => {
  try {
    // `access`: como o painel está protegido e quem está operando, para a tela avisar quando ele está aberto.
    const access = {
      noAuth: panelOpen(),
      operator: req.user && req.account ? { id: req.user.userId, username: req.user.username, role: req.account.role } : null,
    };
    return res.json({ ...(await buildFullState()), access });
  } catch (error) {
    return handleError(res, error, 500);
  }
});

router.post('/mode', async (req: Request, res: Response) => {
  try {
    const mode = String(req.body?.mode || '').toLowerCase();
    const rpcUrl = String(req.body?.rpcUrl || '').trim();
    const walletId = String(req.body?.walletId || '').trim();
    if (req.body?.centsPerXno !== undefined && String(req.body.centsPerXno) !== CENTS_PER_XNO.toString()) return res.status(400).json({ error: 'A cotação é fixa em 1 XNO = 1.000 MXC.' });

    if (mode === 'off') {
      await runCryptoMode(['off']);
      process.env.NANO_NETWORK = '';
      process.env.NANO_RPC_URL = '';
      process.env.NANO_WALLET_ID = '';
      process.env.NANO_SIMULATOR = 'false';
      process.env.ALLOW_REAL_BETTING = 'false';
      process.env.NANO_ALLOW_HTTP_LIVE = 'false';
      persistEnvKey('NANO_ALLOW_HTTP_LIVE', 'false');
    } else if (mode === 'sim') {
      await runCryptoMode(['sim']);
      const simPort = process.env.NANO_SIM_PORT || '18080';
      process.env.NANO_NETWORK = 'dev';
      process.env.NANO_RPC_URL = `http://127.0.0.1:${simPort}`;
      process.env.NANO_WALLET_ID = SIM_WALLET_ID;
      process.env.NANO_SIMULATOR = 'true';
      process.env.ALLOW_REAL_BETTING = 'false';
    } else if (mode === 'dev') {
      if (!rpcUrl) throw new Error('Informe a RPC URL do nó Nano.');
      if (!HEX_64.test(walletId)) throw new Error('Wallet ID deve conter 64 caracteres hexadecimais.');
      await runCryptoMode(['dev', rpcUrl, walletId]);
      process.env.NANO_NETWORK = 'dev';
      process.env.NANO_RPC_URL = rpcUrl;
      process.env.NANO_WALLET_ID = walletId;
      process.env.NANO_SIMULATOR = 'false';
      process.env.ALLOW_REAL_BETTING = 'false';
    } else if (mode === 'live') {
      const targetRpc = rpcUrl || LIVE_DEFAULT_RPC;
      const preferred = walletId && walletId.toLowerCase() !== SIM_WALLET_ID ? walletId : undefined;
      const targetWallet = await ensureLiveWallet(targetRpc, preferred);
      await runCryptoMode(['live', targetRpc, targetWallet]);
      process.env.NANO_NETWORK = 'live';
      process.env.NANO_RPC_URL = targetRpc;
      process.env.NANO_WALLET_ID = targetWallet;
      process.env.NANO_SIMULATOR = 'false';
      process.env.ALLOW_REAL_BETTING = 'true';
      process.env.NANO_ALLOW_HTTP_LIVE = 'true';
      persistEnvKey('NANO_ALLOW_HTTP_LIVE', 'true');
    } else {
      return res.status(400).json({ error: 'Modo inválido. Use off, sim, dev ou live.' });
    }

    getIO()?.emit('environment:changed');
    await recordAdminAction(req, 'MODE_CHANGED', null, { mode });
    return res.json(await buildFullState());
  } catch (error) {
    return handleError(res, error);
  }
});

router.post('/toggle-real-betting', async (req: Request, res: Response) => {
  try {
    const allow = Boolean(req.body?.allow);
    if (allow && configuredNetwork() !== 'live') return res.status(409).json({error:'Apostas reais exigem o ambiente LIVE.'});
    const val = allow ? 'true' : 'false';
    process.env.ALLOW_REAL_BETTING = val;
    persistEnvKey('ALLOW_REAL_BETTING', val);
    getIO()?.emit('environment:changed');
    await recordAdminAction(req, 'REAL_BETTING_SET', null, { allow });
    return res.json(await buildFullState());
  } catch (error) {
    return handleError(res, error, 500);
  }
});

router.post('/open-account', async (req: Request, res: Response) => {
  try {
    const userId = String(req.body?.userId || '');
    if (!userId) return res.status(400).json({ error: 'userId é obrigatório.' });
    const account = await accountFor(userId, true);
    const snap = await snapshot(account);
    const wallet = await WalletService.getWallet(userId);
    emitWalletUpdate(userId, wallet);
    return res.json({ account: snap });
  } catch (error) {
    return handleError(res, error);
  }
});

router.post('/simulate-deposit', async (req: Request, res: Response) => {
  try {
    const userId = String(req.body?.userId || '');
    const amountXno = req.body?.amountXno !== undefined ? String(req.body.amountXno) : '10';
    if (!userId) return res.status(400).json({ error: 'userId é obrigatório.' });
    const account = await accountFor(userId, true);
    const snap = await simulateDeposit(account, amountXno);
    const wallet = await WalletService.getWallet(userId);
    emitWalletUpdate(userId, wallet);
    await recordAdminAction(req, 'DEPOSIT_SIMULATED', userId, { amountXno });
    return res.json({ account: snap });
  } catch (error) {
    return handleError(res, error);
  }
});

router.post('/test-withdraw', async (req: Request, res: Response) => {
  try {
    const userId = String(req.body?.userId || '');
    const destination = String(req.body?.destination || '').trim();
    const amountXno = String(req.body?.amountXno || '').trim();
    if (!userId || !destination || !amountXno) {
      return res.status(400).json({ error: 'userId, destination e amountXno são obrigatórios.' });
    }
    const account = await accountFor(userId, true);
    const requestId = randomBytes(16).toString('hex');
    // Operação da gestão: não passa pelo código de e-mail do jogador, por isso fica sempre no registro.
    const withdrawal = await requestWithdrawal(account, { destination, amount: amountXno, requestId });
    const wallet = await WalletService.getWallet(userId);
    emitWalletUpdate(userId, wallet);
    await recordAdminAction(req, 'TEST_WITHDRAWAL', userId, { amountXno, destination });
    return res.json({ withdrawal });
  } catch (error) {
    return handleError(res, error);
  }
});

router.post('/adjust-balance', async (req: Request, res: Response) => {
  try {
    const userId = String(req.body?.userId || '');
    const mode = req.body?.mode === 'DEMO' ? 'DEMO' : 'REAL';
    if (mode === 'REAL' && configuredNetwork() !== 'live') return res.status(409).json({error:'Em DEV, ajuste apenas o saldo demo.'});
    const deltaMxc = Number(req.body?.deltaMxc);
    const reason = String(req.body?.reason || 'Ajuste pelo painel temporário de gestão');
    if (!userId || !Number.isFinite(deltaMxc) || deltaMxc === 0) {
      return res.status(400).json({ error: 'Informe userId e deltaMxc diferente de zero.' });
    }
    const deltaCents = BigInt(Math.round(deltaMxc * 100));
    const result = await WalletService.adminAdjust(userId, mode, deltaCents, reason);
    const wallet = await WalletService.getWallet(userId);
    emitWalletUpdate(userId, wallet);
    await recordAdminAction(req, 'BALANCE_ADJUSTED', userId, { balance: mode, deltaMxc: formatCentsMxc(deltaCents), reason });
    return res.json({
      success: true,
      newBalanceMxc: formatCentsMxc(result.balanceAfter),
    });
  } catch (error) {
    return handleError(res, error);
  }
});

router.post('/create-test-user', async (req: Request, res: Response) => {
  try {
    const role = req.body?.role === 'ADMIN' ? 'ADMIN' : 'USER';
    const rawUsername = typeof req.body?.username === 'string' && req.body.username.trim()
      ? req.body.username.trim()
      : `${role === 'ADMIN' ? 'admin' : 'tester'}_${Date.now()}`;
    // Senha aleatória por conta (quando não informada), mostrada uma única vez no painel. O e-mail já nasce confirmado,
    // então a conta pode usar o caixa; os códigos de saque dela aparecem na caixa de saída do painel.
    const customPassword = typeof req.body?.password === 'string' && req.body.password.length >= 8 ? req.body.password : '';
    const password = customPassword || randomBytes(9).toString('base64url');
    const customEmail = typeof req.body?.email === 'string' && req.body.email.trim() ? req.body.email.trim() : '';
    const email = customEmail || `${rawUsername.toLowerCase()}@teste.local`;
    const result = await AuthService.createOperatorAccount(rawUsername, password, email, role);
    await recordAdminAction(req, role === 'ADMIN' ? 'ADMIN_USER_CREATED' : 'TEST_USER_CREATED', result.user.id, { role });
    return res.status(201).json({
      username: result.user.username,
      email: result.user.email,
      password,
      token: result.token,
      user: result.user,
    });
  } catch (error) {
    return handleError(res, error);
  }
});

router.post('/wallet-create', async (req: Request, res: Response) => {
  try {
    const rpcUrl = String(req.body?.rpcUrl || process.env.NANO_RPC_URL || LIVE_DEFAULT_RPC).trim();
    const forceNew = Boolean(req.body?.forceNew);
    const walletId = await ensureLiveWallet(rpcUrl, undefined, forceNew);
    await recordAdminAction(req, 'WALLET_CREATED', null, { forceNew });
    return res.json({ walletId });
  } catch (error) {
    return handleError(res, error);
  }
});

router.get('/wallet-seed', async (req: Request, res: Response) => {
  try {
    // A consulta à seed fica no registro, tenha dado certo ou não (a seed em si nunca é gravada).
    await recordAdminAction(req, 'SEED_REVEALED', null);
    const rpcUrl = process.env.NANO_RPC_URL || LIVE_DEFAULT_RPC;
    const walletId = process.env.NANO_WALLET_ID || readSavedLiveWalletId();
    if (HEX_64.test(walletId)) {
      try {
        const exported = await rpcCall(rpcUrl, { action: 'wallet_export', wallet: walletId }, 4000);
        const parsed = JSON.parse(String(exported.json || '{}'));
        if (parsed.seed) return res.json({ walletId, seed: String(parsed.seed) });
      } catch {
        // Fallback to saved seed file.
      }
    }
    if (fs.existsSync(LIVE_SEED_FILE)) {
      const seed = fs.readFileSync(LIVE_SEED_FILE, 'utf8').trim();
      if (seed) return res.json({ walletId, seed });
    }
    return res.status(404).json({ error: 'Seed indisponível para a carteira atual.' });
  } catch (error) {
    return handleError(res, error, 500);
  }
});

router.post('/reset-dev-accounts', async (req: Request, res: Response) => {
  try {
    const removed = await prisma.$transaction(async (tx) => {
      const withdrawals = await tx.nanoWithdrawal.deleteMany({where: {network: 'dev'}});
      const deposits = await tx.nanoDeposit.deleteMany({where: {network: 'dev'}});
      const accounts = await tx.nanoAccount.deleteMany({ where: { network: 'dev' } });
      return {
        accounts: accounts.count,
        deposits: deposits.count,
        withdrawals: withdrawals.count,
      };
    });
    await recordAdminAction(req, 'DEV_ACCOUNTS_RESET', null, removed);
    return res.json({ removed });
  } catch (error) {
    return handleError(res, error, 500);
  }
});

// ── Auditoria diária de cashouts e Cold Wallet offline ──
router.get('/cashouts', async (req: Request, res: Response) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const date = typeof req.query.date === 'string' ? req.query.date : undefined;
    const cashouts = await listCashouts({ status, date });
    return res.json({ cashouts });
  } catch (error) {
    return handleError(res, error, 500);
  }
});

router.get('/cashouts/export', async (req: Request, res: Response) => {
  try {
    const date = typeof req.query.date === 'string' ? req.query.date : undefined;
    const includeAllPending = req.query.pendingOnly === '1' || req.query.pendingOnly === 'true' || !date;
    const payload = await buildDailyCashoutExport({
      date,
      includeAllPending,
      actor: adminActor(req),
    });
    await recordAdminAction(req, 'CASHOUT_BATCH_EXPORTED', null, {
      batchId: payload.batchId,
      items: payload.summary.totalItems,
      totalXno: payload.summary.totalAmountXno,
    });
    if (req.query.download === '1') {
      const tag = date || new Date().toISOString().slice(0, 10);
      res.set('Content-Disposition', `attachment; filename="cashouts-${tag}.json"`);
    }
    return res.json(payload);
  } catch (error) {
    return handleError(res, error, 500);
  }
});

router.post('/cashouts/:id/approve', async (req: Request, res: Response) => {
  try {
    const txHash = String(req.body?.txHash || '').trim();
    const note = typeof req.body?.note === 'string' ? req.body.note : undefined;
    const out = await approveCashout({
      withdrawalId: req.params.id,
      txHash,
      note,
      actor: adminActor(req),
      req,
    });
    return res.json(out);
  } catch (error) {
    return handleError(res, error, 400);
  }
});

router.post('/cashouts/:id/reject', async (req: Request, res: Response) => {
  try {
    const reason = String(req.body?.reason || '').trim();
    const out = await rejectCashout({
      withdrawalId: req.params.id,
      reason,
      actor: adminActor(req),
      req,
    });
    return res.json(out);
  } catch (error) {
    return handleError(res, error, 400);
  }
});

router.post('/cashouts/import-settlement', async (req: Request, res: Response) => {
  try {
    const out = await importSettlement({
      payload: req.body,
      actor: adminActor(req),
      req,
    });
    return res.json(out);
  } catch (error) {
    return handleError(res, error, 400);
  }
});

router.post('/cold-wallet-config', async (req: Request, res: Response) => {
  try {
    const mode = req.body?.cashoutMode === 'hot_wallet' ? 'hot_wallet' : 'cold_wallet';
    const coldAddr = typeof req.body?.coldWalletAddress === 'string' ? req.body.coldWalletAddress.trim() : '';
    if (coldAddr && !isValidNanoAddress(coldAddr)) {
      return res.status(400).json({ error: 'Endereço Cold Wallet Nano inválido.' });
    }
    process.env.NANO_CASHOUT_MODE = mode;
    persistEnvKey('NANO_CASHOUT_MODE', mode);
    if (coldAddr) {
      process.env.NANO_COLD_WALLET_ADDRESS = coldAddr;
      persistEnvKey('NANO_COLD_WALLET_ADDRESS', coldAddr);
    }
    await recordAdminAction(req, 'COLD_WALLET_CONFIG_UPDATED', null, { mode, hasAddress: Boolean(coldAddr) });
    return res.json(await buildFullState());
  } catch (error) {
    return handleError(res, error, 400);
  }
});

export default router;
