import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import prisma from '../../utils/db';
import { requireAuth, requireVerifiedEmail, AuthenticatedRequest } from '../auth/auth.middleware';
import { CodeError, issueCode, redeemCode } from '../auth/email-code.service';
import {
  accountFor, realBettingEnabled, isColdWalletPayoutMode, CashierError, configuredNetwork, isLiveAllowedOnRequest, isSimulatorEnabled, receive,
  requestWithdrawal, simulateDeposit, snapshot, parseWithdrawal, findWithdrawal, precheckWithdrawal, formatXno,
} from './cashier';

const router = Router();
router.use(requireAuth);
router.get('/status', (req: AuthenticatedRequest, res) => {
  const network = configuredNetwork();
  const activeNetwork = network === 'live' && !isLiveAllowedOnRequest(req.secure) ? null : network;
  res.json({
    network: activeNetwork,
    simulator: activeNetwork === 'dev' && isSimulatorEnabled(),
    realBetting: realBettingEnabled(),
    payoutMode: isColdWalletPayoutMode() ? 'COLD_WALLET' : 'HOT_WALLET',
    processingWindowHours: 24,
    // O caixa (depósito e saque) só abre para contas com e-mail confirmado.
    emailVerified: req.account?.emailVerified ?? false,
  });
});
router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.use(requireVerifiedEmail);

function fail(res: any, error: unknown) {
  if (error instanceof CashierError) return res.status(error.status).json({ error: error.message });
  if (error instanceof CodeError) return res.status(error.status).json({ error: error.message, code: error.code, ...error.extra });
  return res.status(503).json({ error: 'Consulta indisponível. Atualize a carteira antes de repetir a operação.' });
}

/**
 * Primeiro passo do saque: confere se ele passaria e envia ao e-mail da conta um código que só
 * autoriza este pedido (mesmo identificador, destino, valor e rede).
 */
router.post('/withdraw/code', async (req: AuthenticatedRequest, res) => {
  try {
    if (req.body?.network && req.body.network !== configuredNetwork()) return res.status(409).json({ error: 'O ambiente mudou. Atualize a carteira.' });
    const account = await accountFor(req.user!.userId, req.secure);
    const draft = parseWithdrawal(account, req.body || {});
    if (await findWithdrawal(account, draft.requestId)) return res.status(409).json({ error: 'Este saque já foi criado. Atualize a carteira.' });
    await precheckWithdrawal(account, draft);

    const user = await prisma.user.findUnique({ where: { id: req.user!.userId }, select: { id: true, username: true, email: true, emailVerifiedAt: true } });
    if (!user?.email || !user.emailVerifiedAt) {
      return res.status(403).json({ error: 'Confirme seu e-mail em Minha conta para usar o caixa.', code: 'EMAIL_NOT_VERIFIED' });
    }
    return res.json(await issueCode({
      user,
      purpose: 'WITHDRAW',
      email: user.email,
      payload: { requestId: draft.requestId, destination: draft.destination, amountRaw: draft.amount, network: account.network },
      withdrawal: { amountXno: formatXno(draft.amount), destination: draft.destination },
    }));
  } catch (error) {
    return fail(res, error);
  }
});

for (const route of ['account', 'receive', 'withdraw', 'simulate-deposit'] as const) {
  router.post('/' + route, async (req: AuthenticatedRequest, res) => {
    try {
      if (req.body?.network && req.body.network !== configuredNetwork()) return res.status(409).json({error: 'O ambiente mudou. Atualize a carteira.'});
      const account = await accountFor(req.user!.userId, req.secure);
      if (route === 'withdraw') {
        const draft = parseWithdrawal(account, req.body || {});
        // Um saque já criado com este identificador só é retomado: o código foi conferido quando ele nasceu.
        if (!await findWithdrawal(account, draft.requestId)) {
          await redeemCode({
            userId: req.user!.userId,
            purpose: 'WITHDRAW',
            code: req.body?.code,
            matches: (payload: Prisma.JsonValue | null) => {
              const bound = payload as { requestId?: string; destination?: string; amountRaw?: string; network?: string } | null;
              return !!bound && bound.requestId === draft.requestId && bound.destination === draft.destination
                && bound.amountRaw === draft.amount && bound.network === account.network;
            },
          });
        }
        return res.json(await requestWithdrawal(account, req.body || {}));
      }
      if (route === 'simulate-deposit') return res.json(await simulateDeposit(account, req.body?.amount));
      if (route === 'receive') await receive(account);
      return res.json(await snapshot(account));
    } catch (error) {
      return fail(res, error);
    }
  });
}
export default router;
