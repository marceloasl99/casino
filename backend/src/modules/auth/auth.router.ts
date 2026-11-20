import { Router, Request, Response } from 'express';
import siweRouter from './siwe.router';
import { AuthError, AuthService } from './auth.service';
import { CodeError } from './email-code.service';
import { requireAuth, AuthenticatedRequest } from './auth.middleware';
import { rateLimit } from '../../utils/redis';

const router = Router();

function fail(res: Response, error: unknown) {
  if (error instanceof CodeError) return res.status(error.status).json({ error: error.message, code: error.code, ...error.extra });
  if (error instanceof AuthError) return res.status(error.status).json({ error: error.message, code: error.code });
  console.error('[AUTH] Erro inesperado:', error);
  return res.status(500).json({ error: 'Não foi possível concluir. Tente de novo em instantes.' });
}

/** Limite por IP para rotas públicas que criam contas, testam senhas ou disparam e-mails. */
async function limited(req: Request, res: Response, name: string, limit: number, windowSeconds: number) {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const result = await rateLimit(`authlimit:${name}:${ip}`, limit, windowSeconds);
  if (!result.allowed) {
    res.status(429).json({ error: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.', code: 'RATE_LIMITED' });
    return true;
  }
  return false;
}

// ── Cadastro e entrada ──────────────────────────────────────────────────────

router.post('/register', async (req, res: Response) => {
  try {
    if (await limited(req, res, 'register', 10, 3600)) return;
    const { username, email, password } = req.body || {};
    return res.status(201).json(await AuthService.register({ username, email, password }));
  } catch (error) {
    return fail(res, error);
  }
});

router.post('/login', async (req, res: Response) => {
  try {
    if (await limited(req, res, 'login', 30, 600)) return;
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
      return res.status(400).json({ error: 'Informe usuário ou e-mail e a senha.' });
    }
    return res.json(await AuthService.login(username, password));
  } catch (error) {
    return fail(res, error);
  }
});

router.get('/me', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    return res.json(await AuthService.getUserProfile(req.user!.userId));
  } catch (error) {
    return fail(res, error);
  }
});

router.put('/preferences', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { preferences } = req.body;
    const updated = await AuthService.updatePreferences(req.user!.userId, preferences);
    return res.json({ preferences: updated });
  } catch (err: any) {
    return res.status(400).json({ error: err.message || 'Failed to update preferences' });
  }
});

// ── E-mail da conta ─────────────────────────────────────────────────────────

/** Reenvia o código de confirmação do e-mail cadastrado. */
router.post('/email/send-code', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    return res.json(await AuthService.sendVerification(req.user!.userId));
  } catch (error) {
    return fail(res, error);
  }
});

router.post('/email/confirm', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    return res.json({ user: await AuthService.confirmEmail(req.user!.userId, req.body?.code) });
  } catch (error) {
    return fail(res, error);
  }
});

/** Cadastra ou troca o e-mail: envia um código ao endereço novo. */
router.post('/email/change', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    return res.json(await AuthService.requestEmailChange(req.user!.userId, req.body?.email, req.body?.password));
  } catch (error) {
    return fail(res, error);
  }
});

router.post('/email/change/confirm', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    return res.json({ user: await AuthService.confirmEmailChange(req.user!.userId, req.body?.code) });
  } catch (error) {
    return fail(res, error);
  }
});

router.post('/email/change/cancel', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    return res.json({ user: await AuthService.cancelEmailChange(req.user!.userId) });
  } catch (error) {
    return fail(res, error);
  }
});

// ── Senha e sessões ─────────────────────────────────────────────────────────

router.post('/password/change', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    return res.json(await AuthService.changePassword(req.user!.userId, req.body?.currentPassword, req.body?.newPassword));
  } catch (error) {
    return fail(res, error);
  }
});

/** A resposta é sempre a mesma, exista ou não conta com o e-mail informado. */
router.post('/password/forgot', async (req, res: Response) => {
  try {
    if (await limited(req, res, 'forgot', 6, 3600)) return;
    await AuthService.requestPasswordReset(req.body?.email);
    return res.json({ ok: true, message: 'Se houver uma conta com este e-mail, enviamos um código para redefinir a senha.' });
  } catch (error) {
    return fail(res, error);
  }
});

router.post('/password/reset', async (req, res: Response) => {
  try {
    if (await limited(req, res, 'reset', 12, 3600)) return;
    return res.json(await AuthService.resetPassword(req.body?.email, req.body?.code, req.body?.newPassword));
  } catch (error) {
    return fail(res, error);
  }
});

/** Encerra todas as sessões da conta e devolve um token novo para esta. */
router.post('/sessions/revoke', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    return res.json(await AuthService.revokeSessions(req.user!.userId));
  } catch (error) {
    return fail(res, error);
  }
});

router.use('/web3', siweRouter);

export default router;
