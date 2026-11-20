import { JWT_SECRET } from '../../config/auth';
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import type { TokenPayload } from './auth.service';
import { accountState, type AccountState } from './account-state';

export interface AuthenticatedRequest extends Request {
  user?: TokenPayload;
  account?: AccountState;
}

/**
 * Exige um token válido de uma conta que ainda existe, não está bloqueada e não teve as sessões encerradas.
 * A versão do token (`tv`) é comparada com a da conta: trocar a senha ou encerrar sessões invalida os tokens antigos.
 */
export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Access token missing' });
  }

  let decoded: TokenPayload;
  try {
    decoded = jwt.verify(authHeader.substring(7), JWT_SECRET) as TokenPayload;
  } catch {
    return res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
  }

  try {
    const state = await accountState(decoded.userId);
    if (!state) return res.status(401).json({ error: 'Sessão inválida. Entre novamente.', code: 'SESSION_REVOKED' });
    if (state.status === 'BLOCKED') {
      return res.status(403).json({ error: 'Conta bloqueada. Fale com o suporte.', code: 'ACCOUNT_BLOCKED' });
    }
    if ((decoded.tv ?? 0) !== state.tokenVersion) {
      return res.status(401).json({ error: 'Sessão encerrada. Entre novamente.', code: 'SESSION_REVOKED' });
    }
    req.user = decoded;
    req.account = state;
    return next();
  } catch (error) {
    return next(error);
  }
}

/** Caixa (depósito e saque): só para contas com e-mail confirmado. Use depois de `requireAuth`. */
export function requireVerifiedEmail(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.account?.emailVerified) {
    return res.status(403).json({ error: 'Confirme seu e-mail em Minha conta para usar o caixa.', code: 'EMAIL_NOT_VERIFIED' });
  }
  return next();
}

/** Exige o papel ADMIN na conta, não só no token: rebaixar um administrador vale na hora. */
export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user || req.user.role !== 'ADMIN' || req.account?.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Acesso administrativo necessário.' });
  }
  return next();
}
