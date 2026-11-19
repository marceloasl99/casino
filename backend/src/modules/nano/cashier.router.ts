import { Router } from 'express';
import { requireAuth, AuthenticatedRequest } from '../auth/auth.middleware';
import { accountFor, realBettingEnabled, CashierError, configuredNetwork, isLiveAllowedOnRequest, isSimulatorEnabled, receive, requestWithdrawal, simulateDeposit, snapshot } from './cashier';

const router = Router();
router.use(requireAuth);
router.get('/status', (req, res) => {
  const network = configuredNetwork();
  const activeNetwork = network === 'live' && !isLiveAllowedOnRequest(req.secure) ? null : network;
  res.json({
    network: activeNetwork,
    simulator: activeNetwork === 'dev' && isSimulatorEnabled(),
    realBetting: realBettingEnabled(),
  });
});
router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
for (const route of ['account', 'receive', 'withdraw', 'simulate-deposit'] as const) {
  router.post('/' + route, async (req: AuthenticatedRequest, res) => {
    try {
      if (req.body?.network && req.body.network !== configuredNetwork()) return res.status(409).json({error: 'O ambiente mudou. Atualize a carteira.'});
      const account = await accountFor(req.user!.userId, req.secure);
      if (route === 'withdraw') return res.json(await requestWithdrawal(account, req.body || {}));
      if (route === 'simulate-deposit') return res.json(await simulateDeposit(account, req.body?.amount));
      if (route === 'receive') await receive(account);
      return res.json(await snapshot(account));
    } catch (error) {
      if (error instanceof CashierError) return res.status(error.status).json({ error: error.message });
      return res.status(503).json({ error: 'Consulta indisponível. Atualize a carteira antes de repetir a operação.' });
    }
  });
}
export default router;
