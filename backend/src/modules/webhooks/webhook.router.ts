import { Router, Request, Response } from 'express';
import { WebhookService } from './webhook.service';
import { WalletService } from '../wallet/wallet.service';
import { requireAuth, AuthenticatedRequest } from '../auth/auth.middleware';
import prisma from '../../utils/db';
import { emitWalletUpdate } from '../../utils/liveFeed';

const router = Router();

/**
 * Public Webhook endpoint for NOWPayments / Crypto Gateway IPN
 */
router.post('/crypto-payment', async (req: Request, res: Response) => {
  try {
    const paymentId = req.body.payment_id || req.body.paymentId || req.body.order_id;
    const paymentStatus = req.body.payment_status || req.body.status;
    const txHash = req.body.payin_extra_id || req.body.txHash;

    if (!paymentId) {
      return res.status(400).json({ error: 'Missing payment identifier in payload' });
    }

    if (paymentStatus === 'finished' || paymentStatus === 'confirmed' || paymentStatus === 'CONFIRMED') {
      const result = await WebhookService.processPaymentConfirmation(paymentId, txHash);
      if (result.wallet) {
        emitWalletUpdate(result.invoice.userId, result.wallet);
      }
      return res.json({ status: 'ok', confirmed: true, result });
    }

    return res.json({ status: 'received', message: `Status ${paymentStatus} acknowledged` });
  } catch (err: any) {
    console.error('[WEBHOOK ERROR]', err);
    return res.status(500).json({ error: err.message });
  }
});

/**
 * Create a crypto invoice for user deposit
 */
router.post('/invoice', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { currency, amountMxc } = req.body;
    if (!currency || !amountMxc) {
      return res.status(400).json({ error: 'Currency and amountMxc are required' });
    }

    const invoice = await WebhookService.createInvoice({
      userId: req.user!.userId,
      currency,
      amountMxc: parseFloat(amountMxc),
    });

    return res.status(201).json(invoice);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

/**
 * User / Admin simulate payment for testing (with strict ownership check)
 */
router.post('/simulate-payment', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { paymentId } = req.body;
    if (!paymentId) {
      return res.status(400).json({ error: 'paymentId is required' });
    }

    const existingInvoice = await prisma.cryptoInvoice.findUnique({
      where: { paymentId },
    });
    if (!existingInvoice) {
      return res.status(404).json({ error: `Invoice ${paymentId} not found` });
    }

    if (existingInvoice.userId !== req.user!.userId && req.user!.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Forbidden: You do not own this crypto invoice' });
    }

    const result = await WebhookService.processPaymentConfirmation(paymentId);
    const wallet = result.wallet || (await WalletService.getWallet(existingInvoice.userId));
    emitWalletUpdate(existingInvoice.userId, wallet);

    return res.json({
      success: true,
      message: 'Payment simulated and confirmed on blockchain!',
      invoice: result.invoice,
      newRealBalance: Number(wallet.realBalance),
      newRealBalanceFormatted: (Number(wallet.realBalance) / 100).toFixed(2),
    });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

/**
 * Get user's crypto invoices
 */
router.get('/invoices', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const invoices = await prisma.cryptoInvoice.findMany({
      where: { userId: req.user!.userId },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    return res.json({ invoices });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

export default router;
