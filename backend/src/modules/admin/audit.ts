import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import prisma from '../../utils/db';
import type { AuthenticatedRequest } from '../auth/auth.middleware';

/** Quem está operando o painel: o usuário da sessão ADMIN, ou "painel sem login" quando TEMP_ADMIN_NO_AUTH=true. */
export const adminActor = (req: Request) => (req as AuthenticatedRequest).user?.username ?? 'painel sem login';

/**
 * Grava uma ação de gestão no registro (`AdminAction`). Chamado depois que a ação deu certo;
 * uma falha ao gravar vai para o log e não transforma em erro uma operação que já foi feita.
 */
export async function recordAdminAction(req: Request, action: string, targetUserId: string | null, details?: Prisma.InputJsonValue) {
  try {
    await prisma.adminAction.create({ data: { actor: adminActor(req), action, targetUserId, details } });
  } catch (error: any) {
    console.error(`[ADMIN] Falha ao registrar a ação ${action}:`, error?.message);
  }
}
