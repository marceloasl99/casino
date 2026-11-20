import { JWT_SECRET } from '../../config/auth';
import { createHash, randomBytes } from 'node:crypto';
import type { User, Wallet } from '@prisma/client';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import prisma from '../../utils/db';
import { forgetAccountState } from './account-state';
import { issueCode, redeemCode, type IssuedCode } from './email-code.service';
import { sendEmail } from '../email/mailer';
import { noticeEmail } from '../email/templates';

const INITIAL_DEMO_BALANCE = 1000000n; // 10,000.00 MXC (stored in cents)

// Disable the publicly documented seed passwords without changing account records.
const legacySeedLogins = new Set([
  '8f80df0729414c4210c8b077bd116eef6a181c52a1d7aa2ef645b2887e1e9860',
  'a01b31c0b335000cbcb4ed40dbadca36d4f5eec79a65fec3447c0542b2882bec',
  'a61dcc800446db181e9a01c1c1aed62c95f9d5f79c5e85728ba598336773c0ba',
  '0079363043f2fae005f8de3b05e61839afff16aa2e0df3fcf20f4aace9333323',
]);

// Comparado quando o usuário não existe, para o tempo de resposta não revelar quais contas existem.
const DUMMY_HASH = bcrypt.hashSync(randomBytes(16).toString('hex'), 10);

export interface TokenPayload {
  userId: string;
  username: string;
  role: 'USER' | 'ADMIN';
  /** Versão das sessões da conta. Tokens emitidos antes deste campo valem como versão 0. */
  tv?: number;
}

/** Erro de conta com status HTTP e um código estável para a interface. */
export class AuthError extends Error {
  constructor(public status: number, message: string, public code = 'AUTH_ERROR') {
    super(message);
  }
}

type Account = User & { wallets: Wallet | null };

const USERNAME = /^[a-z0-9][a-z0-9_.-]{2,23}$/;
const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

/** E-mail em minúsculas e sem espaços, ou null se não tiver formato de endereço. */
export function normalizeEmail(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const email = input.trim().toLowerCase();
  return email.length <= 254 && EMAIL.test(email) ? email : null;
}

function assertPassword(password: unknown): asserts password is string {
  if (typeof password !== 'string' || password.length < 8) {
    throw new AuthError(400, 'A senha precisa ter pelo menos 8 caracteres.', 'WEAK_PASSWORD');
  }
  if (password.length > 200) throw new AuthError(400, 'A senha pode ter no máximo 200 caracteres.', 'WEAK_PASSWORD');
}

function uniqueViolation(error: any): string | null {
  if (error?.code !== 'P2002') return null;
  const target = String(error.meta?.target ?? '');
  return target.includes('email') ? 'email' : target.includes('username') ? 'username' : 'other';
}

export class AuthService {
  // ── Cadastro e entrada ────────────────────────────────────────────────────

  /**
   * Cria a conta e envia o código de confirmação para o e-mail informado.
   * A conta já nasce logada; o caixa fica fechado até o e-mail ser confirmado.
   */
  static async register(input: { username: unknown; email: unknown; password: unknown }) {
    const username = typeof input.username === 'string' ? input.username.trim().toLowerCase() : '';
    if (!USERNAME.test(username)) {
      throw new AuthError(400, 'O nome de usuário precisa ter de 3 a 24 caracteres: letras, números, ponto, hífen ou sublinhado.', 'INVALID_USERNAME');
    }
    const email = normalizeEmail(input.email);
    if (!email) throw new AuthError(400, 'Informe um e-mail válido.', 'INVALID_EMAIL');
    assertPassword(input.password);

    // Sem diferenciar maiúsculas: uma conta antiga "Neo" impede o cadastro de "neo".
    const taken = await prisma.user.findFirst({
      where: { OR: [{ username: { equals: username, mode: 'insensitive' } }, { email }] },
      select: { username: true },
    });
    if (taken) {
      throw taken.username.toLowerCase() === username
        ? new AuthError(409, 'Este nome de usuário já está em uso.', 'USERNAME_TAKEN')
        : new AuthError(409, 'Este e-mail já tem conta. Entre ou recupere a senha.', 'EMAIL_TAKEN');
    }

    let user: Account;
    try {
      user = await this.createAccount(username, input.password, { email });
    } catch (error) {
      const field = uniqueViolation(error);
      if (field === 'email') throw new AuthError(409, 'Este e-mail já tem conta. Entre ou recupere a senha.', 'EMAIL_TAKEN');
      if (field) throw new AuthError(409, 'Este nome de usuário já está em uso.', 'USERNAME_TAKEN');
      throw error;
    }

    // A conta existe mesmo que o e-mail falhe agora: o código pode ser pedido de novo em Minha conta.
    const verification = await issueCode({ user, purpose: 'VERIFY_EMAIL', email }).catch(() => null);
    return { ...this.issueSession(user), verification };
  }

  /** Conta criada pela operação (seed, usuário de teste do painel). Com e-mail, já nasce confirmada. */
  static async createOperatorAccount(usernameInput: string, password: string, emailInput?: string, role: 'USER' | 'ADMIN' = 'USER') {
    const username = usernameInput.trim().toLowerCase();
    if (!USERNAME.test(username)) throw new AuthError(400, 'Nome de usuário inválido: use de 3 a 24 letras, números, ponto, hífen ou sublinhado.', 'INVALID_USERNAME');
    assertPassword(password);
    const email = emailInput ? normalizeEmail(emailInput) : undefined;
    if (emailInput && !email) throw new AuthError(400, 'Informe um e-mail válido.', 'INVALID_EMAIL');
    try {
      const user = await this.createAccount(username, password, { email: email ?? undefined, verified: Boolean(email), role });
      return this.issueSession(user);
    } catch (error) {
      if (uniqueViolation(error)) throw new AuthError(409, 'Usuário ou e-mail já cadastrado.', 'USERNAME_TAKEN');
      throw error;
    }
  }

  private static async createAccount(
    username: string,
    password: string,
    extra: { ethAddress?: string; email?: string; verified?: boolean; role?: 'USER' | 'ADMIN' } = {},
  ): Promise<Account> {
    const passwordHash = await bcrypt.hash(password, 10);

    // Atomic user & wallet & initial grant creation
    return prisma.$transaction(async (tx) => {
      const newUser = await tx.user.create({
        data: {
          username,
          ethAddress: extra.ethAddress,
          email: extra.email,
          emailVerifiedAt: extra.email && extra.verified ? new Date() : null,
          password_hash: passwordHash,
          role: extra.role ?? 'USER',
          preferences: {
            theme: 'neon',
            volume: 0.6,
            soundMuted: false,
            reducedMotion: false,
          },
        },
      });

      const wallet = await tx.wallet.create({
        data: {
          userId: newUser.id,
          demoBalance: INITIAL_DEMO_BALANCE,
          realBalance: 0n,
        },
      });

      await tx.creditLedger.create({
        data: {
          userId: newUser.id,
          eventType: 'DEMO_INITIAL_GRANT',
          amountDelta: INITIAL_DEMO_BALANCE,
          balanceBefore: 0n,
          balanceAfter: INITIAL_DEMO_BALANCE,
          mode: 'DEMO',
        },
      });

      return {
        ...newUser,
        wallets: wallet,
      };
    });
  }

  private static publicUser(user: Account) {
    return {
      id: user.id,
      username: user.username,
      role: user.role,
      preferences: user.preferences,
      wallets: user.wallets,
      email: user.email,
      emailVerified: user.emailVerifiedAt !== null,
      pendingEmail: user.pendingEmail,
      // Contas de carteira Web3 entram por assinatura e não têm senha própria.
      hasPassword: !user.ethAddress,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
    };
  }

  private static issueSession(user: Account) {
    const token = jwt.sign(
      { userId: user.id, username: user.username, role: user.role, tv: user.tokenVersion } as TokenPayload,
      JWT_SECRET,
      { expiresIn: '7d' }
    );
    return { token, user: this.publicUser(user) };
  }

  /** Entra com nome de usuário ou e-mail. */
  static async login(identifier: string, password: string) {
    const typed = identifier.trim();
    const clean = typed.toLowerCase();
    // Nome como foi digitado primeiro (contas antigas podem ter maiúsculas), depois em minúsculas (padrão desde a 6.0).
    const user = typed.includes('@')
      ? await prisma.user.findUnique({ where: { email: clean }, include: { wallets: true } })
      : (await prisma.user.findUnique({ where: { username: typed }, include: { wallets: true } }))
        ?? (typed === clean ? null : await prisma.user.findUnique({ where: { username: clean }, include: { wallets: true } }));

    const credential = createHash('sha256').update((user?.username ?? clean) + '\0' + password).digest('hex');
    const valid = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
    if (!user || user.ethAddress || legacySeedLogins.has(credential) || !valid) {
      throw new AuthError(401, 'Usuário, e-mail ou senha inválidos.', 'INVALID_CREDENTIALS');
    }
    // Só depois da senha certa: quem não é o dono não descobre que a conta está bloqueada.
    if (user.status === 'BLOCKED') throw new AuthError(403, 'Conta bloqueada. Fale com o suporte.', 'ACCOUNT_BLOCKED');

    const lastLoginAt = new Date();
    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt } });
    // Quem acabou de entrar não herda o estado em cache: papel ou situação mudados direto no banco já valem.
    forgetAccountState(user.id);
    return this.issueSession({ ...user, lastLoginAt });
  }

  static async loginWithVerifiedAddress(ethAddress: string) {
    const findAccount = () => prisma.user.findUnique({
      where: { ethAddress },
      include: { wallets: true },
    });
    let user = await findAccount();
    if (!user) {
      try {
        user = await this.createAccount(
          `wallet_${randomBytes(12).toString('hex')}`,
          randomBytes(32).toString('hex'),
          { ethAddress },
        );
      } catch (error) {
        user = await findAccount();
        if (!user) throw error;
      }
    }
    if (user.role !== 'USER') throw new Error('Carteira vinculada a uma conta administrativa.');
    if (user.status === 'BLOCKED') throw new AuthError(403, 'Conta bloqueada. Fale com o suporte.', 'ACCOUNT_BLOCKED');
    const lastLoginAt = new Date();
    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt } });
    forgetAccountState(user.id);
    return this.issueSession({ ...user, lastLoginAt });
  }

  private static async account(userId: string): Promise<Account> {
    const user = await prisma.user.findUnique({ where: { id: userId }, include: { wallets: true } });
    if (!user) throw new AuthError(404, 'Conta não encontrada.', 'NOT_FOUND');
    return user;
  }

  static async getUserProfile(userId: string) {
    return this.publicUser(await this.account(userId));
  }

  /** Emite uma sessão para uma conta existente (uso do painel de gestão em testes). */
  static async issueSessionForUser(userId: string) {
    const user = await this.account(userId);
    if (user.status === 'BLOCKED') throw new AuthError(403, 'Conta bloqueada. Desbloqueie antes de entrar.', 'ACCOUNT_BLOCKED');
    forgetAccountState(user.id);
    return this.issueSession(user);
  }

  static async updatePreferences(userId: string, preferences: any) {
    const user = await prisma.user.update({
      where: { id: userId },
      data: { preferences },
    });
    return user.preferences;
  }

  // ── E-mail ────────────────────────────────────────────────────────────────

  /** Reenvia o código de confirmação do e-mail cadastrado. */
  static async sendVerification(userId: string): Promise<IssuedCode> {
    const user = await this.account(userId);
    if (!user.email) throw new AuthError(400, 'Cadastre um e-mail antes de confirmar.', 'NO_EMAIL');
    if (user.emailVerifiedAt) throw new AuthError(409, 'Este e-mail já está confirmado.', 'ALREADY_VERIFIED');
    return issueCode({ user, purpose: 'VERIFY_EMAIL', email: user.email });
  }

  static async confirmEmail(userId: string, code: unknown) {
    const user = await this.account(userId);
    if (user.emailVerifiedAt) return this.publicUser(user);
    if (!user.email) throw new AuthError(400, 'Cadastre um e-mail antes de confirmar.', 'NO_EMAIL');
    const token = await redeemCode({ userId, purpose: 'VERIFY_EMAIL', code });
    // O código vale para o endereço ao qual foi enviado, não para outro cadastrado depois.
    if (token.email !== user.email) throw new AuthError(409, 'Este código é de outro endereço. Peça um novo.', 'CODE_MISMATCH');
    const updated = await prisma.user.update({
      where: { id: userId },
      data: { emailVerifiedAt: new Date() },
      include: { wallets: true },
    });
    forgetAccountState(userId);
    return this.publicUser(updated);
  }

  /**
   * Cadastra ou troca o e-mail. O endereço novo só passa a valer depois de confirmado com o código
   * enviado para ele. Contas com senha precisam informá-la: quem só roubou a sessão não consegue
   * desviar os códigos de saque para outro endereço.
   */
  static async requestEmailChange(userId: string, emailInput: unknown, password: unknown): Promise<IssuedCode> {
    const user = await this.account(userId);
    const email = normalizeEmail(emailInput);
    if (!email) throw new AuthError(400, 'Informe um e-mail válido.', 'INVALID_EMAIL');
    if (email === user.email && user.emailVerifiedAt) throw new AuthError(409, 'Este já é o e-mail confirmado da conta.', 'SAME_EMAIL');
    if (!user.ethAddress) {
      const valid = typeof password === 'string' && await bcrypt.compare(password, user.password_hash);
      if (!valid) throw new AuthError(403, 'Senha atual incorreta.', 'WRONG_PASSWORD');
    }
    const owner = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (owner && owner.id !== userId) throw new AuthError(409, 'Este e-mail já está em uso por outra conta.', 'EMAIL_TAKEN');

    await prisma.user.update({ where: { id: userId }, data: { pendingEmail: email } });
    return issueCode({ user, purpose: 'CHANGE_EMAIL', email });
  }

  static async confirmEmailChange(userId: string, code: unknown) {
    const user = await this.account(userId);
    if (!user.pendingEmail) throw new AuthError(400, 'Não há troca de e-mail em andamento.', 'NO_PENDING_EMAIL');
    const token = await redeemCode({ userId, purpose: 'CHANGE_EMAIL', code });
    if (token.email !== user.pendingEmail) throw new AuthError(409, 'Este código é de outro endereço. Peça um novo.', 'CODE_MISMATCH');

    let updated: Account;
    try {
      updated = await prisma.user.update({
        where: { id: userId },
        data: { email: user.pendingEmail, emailVerifiedAt: new Date(), pendingEmail: null },
        include: { wallets: true },
      });
    } catch (error) {
      if (uniqueViolation(error)) throw new AuthError(409, 'Este e-mail já está em uso por outra conta.', 'EMAIL_TAKEN');
      throw error;
    }
    forgetAccountState(userId);
    await this.discardPendingCodes(userId);
    // O endereço antigo, se era confirmado, é avisado da troca.
    if (user.email && user.emailVerifiedAt && user.email !== updated.email) {
      void sendEmail({ to: user.email, purpose: 'EMAIL_CHANGED', userId, ...noticeEmail('EMAIL_CHANGED', user.username, updated.email!) });
    }
    return this.publicUser(updated);
  }

  static async cancelEmailChange(userId: string) {
    const updated = await prisma.user.update({ where: { id: userId }, data: { pendingEmail: null }, include: { wallets: true } });
    await prisma.emailToken.updateMany({ where: { userId, purpose: 'CHANGE_EMAIL', consumedAt: null }, data: { consumedAt: new Date() } });
    return this.publicUser(updated);
  }

  // ── Senha e sessões ───────────────────────────────────────────────────────

  /** Troca a senha, encerra as outras sessões e devolve um token novo para a sessão atual. */
  static async changePassword(userId: string, currentPassword: unknown, newPassword: unknown) {
    const user = await this.account(userId);
    if (user.ethAddress) throw new AuthError(400, 'Esta conta entra por carteira e não tem senha.', 'NO_PASSWORD');
    const valid = typeof currentPassword === 'string' && await bcrypt.compare(currentPassword, user.password_hash);
    if (!valid) throw new AuthError(403, 'Senha atual incorreta.', 'WRONG_PASSWORD');
    assertPassword(newPassword);
    if (newPassword === currentPassword) throw new AuthError(400, 'A senha nova precisa ser diferente da atual.', 'SAME_PASSWORD');

    const updated = await prisma.user.update({
      where: { id: userId },
      data: { password_hash: await bcrypt.hash(newPassword, 10), tokenVersion: { increment: 1 } },
      include: { wallets: true },
    });
    forgetAccountState(userId);
    await this.discardPendingCodes(userId);
    if (updated.email && updated.emailVerifiedAt) {
      void sendEmail({ to: updated.email, purpose: 'PASSWORD_CHANGED', userId, ...noticeEmail('PASSWORD_CHANGED', updated.username) });
    }
    return this.issueSession(updated);
  }

  /** Invalida os códigos ainda não usados da conta (saque, troca de e-mail, redefinição). */
  static async discardPendingCodes(userId: string) {
    await prisma.emailToken.updateMany({ where: { userId, consumedAt: null }, data: { consumedAt: new Date() } });
  }

  /** Encerra todas as sessões abertas e devolve um token novo para quem pediu. */
  static async revokeSessions(userId: string) {
    const updated = await prisma.user.update({
      where: { id: userId },
      data: { tokenVersion: { increment: 1 } },
      include: { wallets: true },
    });
    forgetAccountState(userId);
    return this.issueSession(updated);
  }

  /**
   * Pedido de redefinição de senha. Nunca diz se o e-mail tem conta: a resposta é a mesma nos dois casos.
   */
  static async requestPasswordReset(emailInput: unknown): Promise<void> {
    const email = normalizeEmail(emailInput);
    if (!email) throw new AuthError(400, 'Informe um e-mail válido.', 'INVALID_EMAIL');
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || user.ethAddress || user.status === 'BLOCKED') return;
    // Sem esperar o envio: o tempo de resposta também não pode dizer se o e-mail tem conta.
    void issueCode({ user, purpose: 'RESET_PASSWORD', email }).catch(() => undefined);
  }

  /** Define a senha nova com o código recebido. Quem conclui provou acesso ao e-mail, que fica confirmado. */
  static async resetPassword(emailInput: unknown, code: unknown, newPassword: unknown) {
    const email = normalizeEmail(emailInput);
    assertPassword(newPassword);
    const user = email ? await prisma.user.findUnique({ where: { email } }) : null;
    if (!user || user.ethAddress || user.status === 'BLOCKED') {
      throw new AuthError(400, 'Código expirado ou inexistente. Peça um novo.', 'CODE_EXPIRED');
    }
    await redeemCode({ userId: user.id, purpose: 'RESET_PASSWORD', code });
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        password_hash: await bcrypt.hash(newPassword, 10),
        tokenVersion: { increment: 1 },
        emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
        lastLoginAt: new Date(),
      },
      include: { wallets: true },
    });
    forgetAccountState(user.id);
    await this.discardPendingCodes(user.id);
    return this.issueSession(updated);
  }
}
