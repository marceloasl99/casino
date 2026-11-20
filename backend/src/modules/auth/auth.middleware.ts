import { JWT_SECRET } from '../../config/auth';
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import type { TokenPayload } from './auth.service';
import { accountState, type AccountState } from './account-state';
import { touchPlayerActivity } from '../admin/activity';

function describeRequestActivity(req: Request): { game?: string | null; action?: string } {
  const full = `${req.baseUrl || ''}${req.path || ''}`;
  const gameMatch = /^\/api\/games\/(blackjack|roulette|slots|crash|plinko|mines)\b/.exec(full);
  if (gameMatch) return { game: gameMatch[1], action: `Jogando ${gameMatch[1]}` };
  if (full.startsWith('/api/wallet/nano')) return { action: 'No caixa Nano (XNO)' };
  if (full.startsWith('/api/wallet')) return { action: 'Na carteira' };
  if (full.startsWith('/api/games/history') || full.startsWith('/api/games/stats')) return { action: 'Vendo histórico / estatísticas' };
  if (full.startsWith('/api/auth')) return { action: 'Em Minha conta' };
  return {};
}

export interface AuthenticatedRequest extends Request {
  user?: TokenPayload;
  account?: AccountState;
}

/**
 * Preenche `req.user` e `req.account` quando a requisição traz uma sessão válida, sem recusar nada.
 * Serve para rotas que funcionam sem login mas querem saber quem está operando.
 */
export async function attachSession(req: AuthenticatedRequest): Promise<boolean> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  try {
    const decoded = jwt.verify(authHeader.substring(7), JWT_SECRET) as TokenPayload;
    const state = await accountState(decoded.userId);
    if (!state || state.status === 'BLOCKED' || (decoded.tv ?? 0) !== state.tokenVersion) return false;
    req.user = decoded;
    req.account = state;
    return true;
  } catch {
    return false;
  }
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
    touchPlayerActivity({ userId: decoded.userId, username: decoded.username, ...describeRequestActivity(req) });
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

/**
 * Exige o papel ADMIN conforme está na conta agora, não o que o token dizia quando foi emitido:
 * promover ou rebaixar uma conta vale na hora, sem a pessoa precisar entrar de novo.
 */
export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user || req.account?.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Acesso administrativo necessário.' });
  }
  return next();
}
