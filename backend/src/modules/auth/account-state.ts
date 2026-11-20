import prisma from '../../utils/db';

/** O que cada requisição autenticada precisa saber da conta, além do que está no token. */
export interface AccountState {
  status: string;
  tokenVersion: number;
  emailVerified: boolean;
  role: 'USER' | 'ADMIN';
}

const TTL_MS = 15_000;
const cache = new Map<string, { at: number; state: AccountState | null }>();

/**
 * Situação atual da conta, com cache curto para não consultar o banco a cada requisição.
 * Quem altera a conta (bloqueio, confirmação de e-mail, troca de senha) chama `forgetAccountState`
 * para que a mudança valha na requisição seguinte.
 */
export async function accountState(userId: string): Promise<AccountState | null> {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.state;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { status: true, tokenVersion: true, emailVerifiedAt: true, role: true },
  });
  const state = user
    ? { status: user.status, tokenVersion: user.tokenVersion, emailVerified: user.emailVerifiedAt !== null, role: user.role }
    : null;
  if (cache.size > 5000) cache.clear();
  cache.set(userId, { at: Date.now(), state });
  return state;
}

export function forgetAccountState(userId: string) {
  cache.delete(userId);
}
