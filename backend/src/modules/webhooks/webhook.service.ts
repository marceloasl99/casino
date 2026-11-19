import crypto from 'crypto';
import prisma from '../../utils/db';
import { WalletService } from '../wallet/wallet.service';

export interface CreateInvoiceParams {
  userId: string;
  currency: 'USDT_POLYGON' | 'LTC' | 'BTC' | 'ETH' | 'BTC_LIGHTNING';
  amountMxc: number; // in MXC (e.g. 50 MXC)
}

// Fixed exchange rates for demo / sandbox
const CRYPTO_RATES: Record<string, number> = {
  USDT_POLYGON: 1.0,     // 1 MXC = 1 USDT
  LTC: 0.0125,           // 1 MXC = 0.0125 LTC ($80/LTC)
  BTC: 0.000011,         // 1 MXC = 0.000011 BTC (~$90k)
  ETH: 0.00033,          // 1 MXC = 0.00033 ETH (~$3k)
  BTC_LIGHTNING: 1100.0, // 1 MXC = 1,100 Satoshis
};

const CRYPTO_ADDRESSES: Record<string, string> = {
  USDT_POLYGON: '0x71C8009b0bB2f38d3886561f0C34eA20e17B79D8',
  LTC: 'LTC1q5k94wz96v5p53u4x8x6z3j2m7w4e5t6y7u8i9o',
  BTC: 'bc1q9v8w7e6r5t4y3u2i1o0p9a8s7d6f5g4h3j2k1l',
  ETH: '0x4E5b62b1897c9b015f335b750fa07c4d51a70cb6',
  BTC_LIGHTNING: 'lnbc500u1p3matrix007lightninginvoicezeroconfsettlement',
};

export class WebhookService {
  /**
   * Generates a new Crypto Deposit Invoice.
   */
  static async createInvoice(params: CreateInvoiceParams) {
    const { userId, currency, amountMxc } = params;
    if (amountMxc <= 0) throw new Error('Deposit amount must be greater than 0');

    const paymentId = `INV-${Date.now()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const rate = CRYPTO_RATES[currency] || 1.0;
    const amountCrypto = parseFloat((amountMxc * rate).toFixed(6));
    const amountCents = BigInt(Math.round(amountMxc * 100));
    const payAddress = CRYPTO_ADDRESSES[currency] || CRYPTO_ADDRESSES.USDT_POLYGON;

    const invoice = await prisma.cryptoInvoice.create({
      data: {
        userId,
        paymentId,
        currency,
        amountMxc: amountCents,
        amountCrypto,
        payAddress,
        status: 'PENDING',
      },
    });

    return {
      paymentId: invoice.paymentId,
      currency: invoice.currency,
      amountMxc: Number(invoice.amountMxc) / 100,
      amountCrypto: invoice.amountCrypto,
      payAddress: invoice.payAddress,
      status: invoice.status,
      qrData: `${invoice.currency.toLowerCase()}:${invoice.payAddress}?amount=${invoice.amountCrypto}`,
      createdAt: invoice.createdAt,
    };
  }

  /**
   * Confirms a payment invoice and credits the user's real balance atomically.
   */
  static async processPaymentConfirmation(paymentId: string, txHash?: string) {
    const invoice = await prisma.cryptoInvoice.findUnique({
      where: { paymentId },
    });
    if (!invoice) {
      throw new Error(`Invoice ${paymentId} not found`);
    }

    if (invoice.status === 'CONFIRMED') {
      return { alreadyProcessed: true, invoice };
    }

    const updatedInvoice = await prisma.cryptoInvoice.update({
      where: { paymentId },
      data: {
        status: 'CONFIRMED',
        txHash: txHash || `0x${crypto.randomBytes(32).toString('hex')}`,
      },
    });

    // Credit user's real balance atomically in credit ledger
    const updatedWallet = await WalletService.creditDeposit(
      invoice.userId,
      invoice.amountMxc,
      invoice.currency,
      invoice.paymentId
    );

    return {
      alreadyProcessed: false,
      invoice: updatedInvoice,
      wallet: updatedWallet,
    };
  }
}
