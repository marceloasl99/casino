import { Router, Response } from 'express';
import { WalletService } from './wallet.service';
import { requireAuth, AuthenticatedRequest } from '../auth/auth.middleware';

const router = Router();

router.get('/', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const wallet = await WalletService.getWallet(req.user!.userId);
    return res.json({
      demoBalance: Number(wallet.demoBalance),
      realBalance: Number(wallet.realBalance),
      demoBalanceFormatted: (Number(wallet.demoBalance) / 100).toFixed(2),
      realBalanceFormatted: (Number(wallet.realBalance) / 100).toFixed(2),
      lastDemoRefillAt: wallet.lastDemoRefillAt,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/refill-demo', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const updated = await WalletService.refillDemo(req.user!.userId);
    return res.json({
      success: true,
      message: 'Demo balance replenished to 10,000.00 MXC',
      demoBalance: Number(updated.demoBalance),
      demoBalanceFormatted: (Number(updated.demoBalance) / 100).toFixed(2),
    });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

router.get('/ledger', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const limit = Math.max(1, Number.parseInt(String(req.query.limit), 10) || 50);
    const mode = req.query.mode === 'DEMO' || req.query.mode === 'REAL' ? req.query.mode : undefined;
    const days = req.query.days === '7' ? 7 : req.query.days === '30' ? 30 : undefined;
    const records = await WalletService.getLedgerHistory(req.user!.userId, limit, mode, days);
    return res.json({
      records: records.map((r) => ({
        ...r,
        amountDeltaFormatted: (Number(r.amountDelta) / 100).toFixed(2),
        balanceBeforeFormatted: (Number(r.balanceBefore) / 100).toFixed(2),
        balanceAfterFormatted: (Number(r.balanceAfter) / 100).toFixed(2),
      })),
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

export default router;
