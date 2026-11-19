import { JWT_SECRET } from '../../config/auth';
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import type { TokenPayload } from './auth.service';
import prisma from '../../utils/db';

export interface AuthenticatedRequest extends Request {
  user?: TokenPayload;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Access token missing' });
  }

  const token = authHeader.substring(7);
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as TokenPayload;
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
  }
}

export async function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user || req.user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Acesso administrativo necessário.' });
  }
  try {
    const account = await prisma.user.findUnique({
      where: { id: req.user.userId },
      select: { role: true },
    });
    if (account?.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Acesso administrativo necessário.' });
    }
    return next();
  } catch (error) {
    return next(error);
  }
}
