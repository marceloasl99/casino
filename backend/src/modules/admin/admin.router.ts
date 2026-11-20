import { Router, Response } from 'express';
import { AdminService } from './admin.service';
import { requireAuth, requireAdmin, AuthenticatedRequest } from '../auth/auth.middleware';
import { WalletService } from '../wallet/wallet.service';
import { emitWalletUpdate } from '../../utils/liveFeed';

import { activitySnapshot } from './activity';
import prisma from '../../utils/db';
import { gameOdds, savedOdds, stageOdds } from '../../config/gameOdds';
import { getWinRates, updateWinRates, winRateSpecs } from '../../config/winRates';
import { BankService } from '../bank/bank.service';
import { recordAdminAction } from './audit';

const router = Router();

// All routes require ADMIN role
router.use(requireAuth, requireAdmin);

router.get('/activity', async (_req, res, next) => {
  try { res.set('Cache-Control', 'no-store').json(await activitySnapshot()); }
  catch (error) { next(error); }
});
// ── Banca do cassino: só administradores, mesmo quando o painel de gestão está aberto sem login ──
router.get('/bank', async (_req, res) => {
  try {
    res.set('Cache-Control', 'no-store').json(await BankService.summary());
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Falha ao consultar a banca.' });
  }
});

const bankMoves = {
  allocate: ['BANK_ALLOCATE', BankService.allocate.bind(BankService)],
  withdraw: ['BANK_WITHDRAW_POOL', BankService.withdrawPool.bind(BankService)],
  'retained-to-pool': ['BANK_RETAINED_TO_POOL', BankService.retainedToPool.bind(BankService)],
  'withdraw-retained': ['BANK_WITHDRAW_RETAINED', BankService.withdrawRetained.bind(BankService)],
  'set-base-xno': ['BANK_ALLOCATE', BankService.setBaseXno.bind(BankService)],
} as const;

router.post('/bank/:move', async (req: AuthenticatedRequest, res) => {
  const move = bankMoves[req.params.move as keyof typeof bankMoves];
  if (!move) return res.status(404).json({ error: 'Operação desconhecida.' });
  try {
    const note = typeof req.body?.note === 'string' ? req.body.note : undefined;
    const rawAmount = req.params.move === 'set-base-xno' ? (req.body?.amountXno ?? req.body?.amountMxc) : req.body?.amountMxc;
    const summary = await move[1](rawAmount, req.user!.username, note);
    await recordAdminAction(req, move[0], null, {
      ...(req.params.move === 'set-base-xno' ? { amountXno: Number(rawAmount) } : { amountMxc: Number(rawAmount) }),
      ...(note ? { reason: note.slice(0, 200) } : {}),
    });
    return res.json(summary);
  } catch (error) {
    return res.status(400).json({ error: error instanceof Error ? error.message : 'Operação recusada.' });
  }
});

router.put('/bank/config', async (req: AuthenticatedRequest, res) => {
  try {
    const summary = await BankService.configure({ retainPercent: req.body?.retainPercent, maxRoundPercent: req.body?.maxRoundPercent }, req.user!.username);
    await recordAdminAction(req, 'BANK_CONFIG', null, { retainPercent: summary.retainPercent, maxRoundPercent: summary.maxRoundPercent });
    return res.json(summary);
  } catch (error) {
    return res.status(400).json({ error: error instanceof Error ? error.message : 'Configuração recusada.' });
  }
});

router.get('/game-odds', (_req, res) => res.json({ active: gameOdds, saved: savedOdds() }));
router.put('/game-odds', (req, res) => {
  try {
    return res.json({ saved: stageOdds(req.body), active: gameOdds });
  } catch (error) {
    return res.status(400).json({ error: error instanceof Error ? error.message : 'Falha ao salvar.' });
  }
});
router.get('/win-rates', (_req, res) => res.json({ rates: getWinRates(), specs: winRateSpecs }));
router.put('/win-rates', async (req: AuthenticatedRequest, res) => {
  try {
    const rates = updateWinRates(req.body);
    await recordAdminAction(req, 'WIN_RATES_UPDATED', null);
    return res.json({ rates, specs: winRateSpecs });
  } catch (error) {
    return res.status(400).json({ error: error instanceof Error ? error.message : 'Falha ao salvar taxas.' });
  }
});
router.get('/monthly-games', async (req, res, next) => {
  const month = String(req.query.month || '');
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({ error: 'Informe o mês (AAAA-MM).' });
  const start = new Date(month + '-01T00:00:00Z');
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);
  try {
    const rows = await prisma.$queryRaw`SELECT s."gameType" AS game, count(*)::text AS rounds,
      SUM(r."betAmount")::text AS bets, SUM(r."winAmount")::text AS prizes
      FROM "GameRound" r JOIN "GameSession" s ON s.id = r."sessionId"
      WHERE s.mode = 'REAL' AND r."createdAt" >= ${start} AND r."createdAt" < ${end}
      GROUP BY s."gameType" ORDER BY s."gameType"`;
    return res.json({ month, rows });
  } catch (error) { next(error); }
});

router.get('/stats', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const stats = await AdminService.getSystemStats();
    return res.json({ stats });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

router.get('/users', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const users = await AdminService.listUsers();
    return res.json({
      users: users.map((u) => ({
        id: u.id,
        username: u.username,
        role: u.role,
        demoBalanceFormatted: (Number(u.wallets?.demoBalance || 0n) / 100).toFixed(2),
        realBalanceFormatted: (Number(u.wallets?.realBalance || 0n) / 100).toFixed(2),
        createdAt: u.createdAt,
      })),
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/adjust-balance', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { targetUserId, mode, deltaCents, reason } = req.body;
    if (mode === 'REAL') {
      return res.status(403).json({ error: 'Ajustes em saldo real estão indisponíveis durante a homologação.' });
    }
    if (!targetUserId || !mode || deltaCents === undefined) {
      return res.status(400).json({ error: 'targetUserId, mode, deltaCents are required' });
    }

    const result = await AdminService.adjustBalance({
      targetUserId,
      mode,
      deltaCents: Math.round(Number(deltaCents)),
      reason: reason || 'Admin manual balance adjustment',
    });

    const wallet = await WalletService.getWallet(targetUserId);
    emitWalletUpdate(targetUserId, wallet);

    return res.json({
      success: true,
      newBalanceFormatted: (Number(result.balanceAfter) / 100).toFixed(2),
      ledger: result.ledger,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

router.get('/rounds', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rounds = await AdminService.getAuditRounds(100);
    return res.json({ rounds });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

router.get('/invoices', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const invoices = await AdminService.getInvoices(50);
    return res.json({ invoices });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

export default router;
