import { Router, Request, Response } from 'express';
import type { Prisma } from '@prisma/client';
import prisma from '../../utils/db';
import { AuthError, AuthService, normalizeEmail } from '../auth/auth.service';
import { CodeError, issueCode, issueSimulatedCode } from '../auth/email-code.service';
import type { EmailPurpose } from '../email/templates';
import { forgetAccountState } from '../auth/account-state';
import { emailStatus, probeSmtp, resetTransport, sendEmail } from '../email/mailer';
import { emailConfig } from '../../config/email';
import { persistEnvKey, quoteEnvValue } from '../../utils/env-file';
import type { AuthenticatedRequest } from '../auth/auth.middleware';
import { noticeEmail } from '../email/templates';
import { configuredNetwork } from '../nano/cashier';
import { recordAdminAction as record } from './audit';

/**
 * Gestão de contas para o painel (`admin.html`): lista e busca, e-mail e confirmação, bloqueio,
 * sessões, redefinição de senha, caixa de saída de e-mails e trilha das ações.
 * É montado dentro de `/api/crypto-admin`, depois da exigência de sessão ADMIN.
 */
const router = Router();

const formatMxc = (cents: bigint) => `${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`;

function fail(res: Response, error: unknown) {
  if (error instanceof CodeError) return res.status(error.status).json({ error: error.message, code: error.code, ...error.extra });
  if (error instanceof AuthError) return res.status(error.status).json({ error: error.message, code: error.code });
  console.error('[ADMIN] Erro na gestão de contas:', error);
  return res.status(500).json({ error: 'Não foi possível concluir a operação.' });
}

async function target(id: string) {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) throw new AuthError(404, 'Conta não encontrada.', 'NOT_FOUND');
  return user;
}

const FILTERS: Record<string, Prisma.UserWhereInput> = {
  verified: { emailVerifiedAt: { not: null } },
  unverified: { email: { not: null }, emailVerifiedAt: null },
  noemail: { email: null },
  blocked: { status: 'BLOCKED' },
  admins: { role: 'ADMIN' },
};

// ── Contas ───────────────────────────────────────────────────────────────────

router.get('/users', async (req: Request, res: Response) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase().slice(0, 80) : '';
    const filter = typeof req.query.filter === 'string' && Object.hasOwn(FILTERS, req.query.filter) ? req.query.filter : 'all';
    const pageSize = Math.min(100, Math.max(5, Number.parseInt(String(req.query.pageSize), 10) || 25));
    const page = Math.max(1, Number.parseInt(String(req.query.page), 10) || 1);
    const where: Prisma.UserWhereInput = {
      ...(filter === 'all' ? {} : FILTERS[filter]),
      ...(search ? { OR: [{ username: { contains: search, mode: 'insensitive' } }, { email: { contains: search, mode: 'insensitive' } }] } : {}),
    };
    const network = configuredNetwork() ?? 'live';

    const [total, users, all, verified, unverified, noEmail, blocked] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          wallets: { select: { demoBalance: true, realBalance: true } },
          nanoAccounts: { where: { network }, select: { address: true, network: true } },
        },
      }),
      prisma.user.count(),
      prisma.user.count({ where: FILTERS.verified }),
      prisma.user.count({ where: FILTERS.unverified }),
      prisma.user.count({ where: FILTERS.noemail }),
      prisma.user.count({ where: FILTERS.blocked }),
    ]);

    return res.json({
      total,
      page,
      pageSize,
      filter,
      search,
      summary: { all, verified, unverified, noEmail, blocked },
      users: users.map((user) => ({
        id: user.id,
        username: user.username,
        role: user.role,
        email: user.email,
        emailVerified: user.emailVerifiedAt !== null,
        emailVerifiedAt: user.emailVerifiedAt,
        pendingEmail: user.pendingEmail,
        status: user.status,
        blockedReason: user.blockedReason,
        web3: Boolean(user.ethAddress),
        createdAt: user.createdAt,
        lastLoginAt: user.lastLoginAt,
        realBalanceMxc: formatMxc(user.wallets?.realBalance ?? 0n),
        demoBalanceMxc: formatMxc(user.wallets?.demoBalance ?? 0n),
        nanoAddress: user.nanoAccounts[0]?.address ?? null,
        nanoNetwork: user.nanoAccounts[0]?.network ?? null,
      })),
    });
  } catch (error) {
    return fail(res, error);
  }
});

/** Ficha da conta: e-mails enviados, código pendente (sem o código) e ações de gestão. */
router.get('/users/:id', async (req: Request, res: Response) => {
  try {
    const user = await target(req.params.id);
    const [emails, actions, pending, rounds] = await Promise.all([
      prisma.emailMessage.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 10 }),
      prisma.adminAction.findMany({ where: { targetUserId: user.id }, orderBy: { createdAt: 'desc' }, take: 10 }),
      prisma.emailToken.findMany({
        where: { userId: user.id, consumedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' },
        select: { purpose: true, email: true, attempts: true, expiresAt: true, createdAt: true },
      }),
      prisma.gameRound.count({ where: { session: { userId: user.id } } }),
    ]);
    return res.json({
      user: {
        id: user.id, username: user.username, role: user.role, email: user.email, emailVerifiedAt: user.emailVerifiedAt,
        pendingEmail: user.pendingEmail, status: user.status, blockedReason: user.blockedReason, blockedAt: user.blockedAt,
        web3: Boolean(user.ethAddress), createdAt: user.createdAt, lastLoginAt: user.lastLoginAt, rounds,
      },
      pendingCodes: pending,
      emails,
      actions,
    });
  } catch (error) {
    return fail(res, error);
  }
});

/** Marca o e-mail cadastrado (ou pendente de troca) como confirmado ou não confirmado. */
router.post('/users/:id/verify-email', async (req: Request, res: Response) => {
  try {
    const user = await target(req.params.id);
    const verified = req.body?.verified !== false;
    const resolvedEmail = user.pendingEmail || user.email;
    if (verified && !resolvedEmail) throw new AuthError(400, 'Esta conta não tem e-mail cadastrado.', 'NO_EMAIL');
    if (verified && user.pendingEmail) {
      const owner = await prisma.user.findUnique({ where: { email: user.pendingEmail }, select: { id: true } });
      if (owner && owner.id !== user.id) throw new AuthError(409, 'Este e-mail já está em uso por outra conta.', 'EMAIL_TAKEN');
      await prisma.user.update({
        where: { id: user.id },
        data: { email: user.pendingEmail, pendingEmail: null, emailVerifiedAt: new Date() },
      });
      await AuthService.discardPendingCodes(user.id);
    } else {
      await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: verified ? user.emailVerifiedAt ?? new Date() : null } });
    }
    forgetAccountState(user.id);
    await record(req, verified ? 'EMAIL_MARKED_VERIFIED' : 'EMAIL_MARKED_UNVERIFIED', user.id, { email: resolvedEmail });
    return res.json({ ok: true, email: resolvedEmail });
  } catch (error) {
    return fail(res, error);
  }
});

const SIM_PURPOSES: ReadonlySet<EmailPurpose> = new Set(['VERIFY_EMAIL', 'CHANGE_EMAIL', 'RESET_PASSWORD', 'WITHDRAW']);

/** Simula o envio de um código de 6 dígitos na tela do painel (para testes sem SMTP). */
router.post('/users/:id/simulate-code', async (req: Request, res: Response) => {
  try {
    const user = await target(req.params.id);
    const rawPurpose = typeof req.body?.purpose === 'string' ? req.body.purpose.trim().toUpperCase() : 'VERIFY_EMAIL';
    if (!SIM_PURPOSES.has(rawPurpose as EmailPurpose)) {
      throw new AuthError(400, 'Finalidade inválida. Use VERIFY_EMAIL, CHANGE_EMAIL, RESET_PASSWORD ou WITHDRAW.', 'INVALID_PURPOSE');
    }
    const purpose = rawPurpose as EmailPurpose;
    const explicitEmail = req.body?.email !== undefined && req.body?.email !== '' ? normalizeEmail(req.body.email) : null;
    if (req.body?.email !== undefined && req.body?.email !== '' && !explicitEmail) {
      throw new AuthError(400, 'Informe um e-mail válido.', 'INVALID_EMAIL');
    }
    const targetEmail = explicitEmail
      || (purpose === 'CHANGE_EMAIL' ? (user.pendingEmail || user.email) : (user.email || user.pendingEmail));
    if (!targetEmail) {
      throw new AuthError(400, 'Esta conta não tem e-mail cadastrado. Informe um e-mail ou cadastre na ficha da conta.', 'NO_EMAIL');
    }
    if (purpose === 'CHANGE_EMAIL' && user.pendingEmail !== targetEmail) {
      const owner = await prisma.user.findUnique({ where: { email: targetEmail }, select: { id: true } });
      if (owner && owner.id !== user.id) throw new AuthError(409, 'Este e-mail já está em uso por outra conta.', 'EMAIL_TAKEN');
      await prisma.user.update({ where: { id: user.id }, data: { pendingEmail: targetEmail } });
    }
    const simulated = await issueSimulatedCode({ user, purpose, email: targetEmail });
    await record(req, 'CODE_SIMULATED', user.id, { purpose, email: targetEmail });
    return res.json({ ok: true, username: user.username, ...simulated });
  } catch (error) {
    return fail(res, error);
  }
});

/** Gera uma sessão JWT da conta para o operador entrar diretamente pelo painel de testes. */
router.post('/users/:id/login-session', async (req: Request, res: Response) => {
  try {
    const user = await target(req.params.id);
    const session = await AuthService.issueSessionForUser(user.id);
    await record(req, 'OPERATOR_SESSION_ISSUED', user.id, { role: user.role });
    return res.json(session);
  } catch (error) {
    return fail(res, error);
  }
});

router.post('/users/:id/resend-verification', async (req: Request, res: Response) => {
  try {
    const user = await target(req.params.id);
    if (!user.email) throw new AuthError(400, 'Esta conta não tem e-mail cadastrado.', 'NO_EMAIL');
    if (user.emailVerifiedAt) throw new AuthError(409, 'O e-mail desta conta já está confirmado.', 'ALREADY_VERIFIED');
    const issued = await issueCode({ user, purpose: 'VERIFY_EMAIL', email: user.email });
    await record(req, 'VERIFICATION_RESENT', user.id, { email: user.email });
    return res.json(issued);
  } catch (error) {
    return fail(res, error);
  }
});

/** Corrige o e-mail da conta. `verified: true` já o deixa confirmado; sem isso a pessoa confirma pelo código. */
router.post('/users/:id/email', async (req: Request, res: Response) => {
  try {
    const user = await target(req.params.id);
    const email = normalizeEmail(req.body?.email);
    if (!email) throw new AuthError(400, 'Informe um e-mail válido.', 'INVALID_EMAIL');
    const owner = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (owner && owner.id !== user.id) throw new AuthError(409, 'Este e-mail já está em uso por outra conta.', 'EMAIL_TAKEN');
    const verified = req.body?.verified === true;
    await prisma.user.update({
      where: { id: user.id },
      data: { email, emailVerifiedAt: verified ? new Date() : null, pendingEmail: null },
    });
    await AuthService.discardPendingCodes(user.id);
    forgetAccountState(user.id);
    await record(req, 'EMAIL_SET', user.id, { from: user.email, to: email, verified });
    return res.json({ ok: true });
  } catch (error) {
    return fail(res, error);
  }
});

/** Bloqueia a conta: as sessões abertas param de funcionar e novos logins são recusados. */
router.post('/users/:id/block', async (req: Request, res: Response) => {
  try {
    const user = await target(req.params.id);
    if (user.role === 'ADMIN') throw new AuthError(400, 'Contas administradoras não podem ser bloqueadas pelo painel.', 'ADMIN_TARGET');
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
    if (!reason) throw new AuthError(400, 'Informe o motivo do bloqueio.', 'REASON_REQUIRED');
    await prisma.user.update({ where: { id: user.id }, data: { status: 'BLOCKED', blockedReason: reason, blockedAt: new Date() } });
    await AuthService.discardPendingCodes(user.id);
    forgetAccountState(user.id);
    await record(req, 'ACCOUNT_BLOCKED', user.id, { reason });
    return res.json({ ok: true });
  } catch (error) {
    return fail(res, error);
  }
});

router.post('/users/:id/unblock', async (req: Request, res: Response) => {
  try {
    const user = await target(req.params.id);
    await prisma.user.update({ where: { id: user.id }, data: { status: 'ACTIVE', blockedReason: null, blockedAt: null } });
    forgetAccountState(user.id);
    await record(req, 'ACCOUNT_UNBLOCKED', user.id, { previousReason: user.blockedReason });
    return res.json({ ok: true });
  } catch (error) {
    return fail(res, error);
  }
});

/**
 * Torna a conta administradora ou comum. Vale na hora, sem novo login. Nunca fica sem nenhuma
 * administradora ativa, e ninguém remove a própria administração.
 */
router.post('/users/:id/role', async (req: Request, res: Response) => {
  try {
    const user = await target(req.params.id);
    const role = req.body?.role === 'ADMIN' ? 'ADMIN' : req.body?.role === 'USER' ? 'USER' : null;
    if (!role) throw new AuthError(400, 'Informe o papel: ADMIN ou USER.', 'INVALID_ROLE');
    if (user.role === role) return res.json({ ok: true, role });
    if (role === 'ADMIN') {
      if (user.status === 'BLOCKED') throw new AuthError(400, 'Desbloqueie a conta antes de torná-la administradora.', 'BLOCKED_TARGET');
      if (user.ethAddress) throw new AuthError(400, 'Contas que entram por carteira Web3 não podem ser administradoras.', 'WEB3_TARGET');
    } else {
      if ((req as AuthenticatedRequest).user?.userId === user.id) {
        throw new AuthError(400, 'Você não pode remover a própria administração. Peça a outra conta administradora.', 'SELF_DEMOTE');
      }
      const others = await prisma.user.count({ where: { role: 'ADMIN', status: 'ACTIVE', id: { not: user.id } } });
      if (others === 0) throw new AuthError(400, 'É preciso manter pelo menos uma conta administradora ativa.', 'LAST_ADMIN');
    }
    await prisma.user.update({ where: { id: user.id }, data: { role } });
    forgetAccountState(user.id);
    await record(req, 'ROLE_CHANGED', user.id, { from: user.role, to: role });
    return res.json({ ok: true, role });
  } catch (error) {
    return fail(res, error);
  }
});

/** Encerra todas as sessões abertas da conta: a pessoa precisa entrar de novo. */
router.post('/users/:id/revoke-sessions', async (req: Request, res: Response) => {
  try {
    const user = await target(req.params.id);
    await prisma.user.update({ where: { id: user.id }, data: { tokenVersion: { increment: 1 } } });
    forgetAccountState(user.id);
    await record(req, 'SESSIONS_REVOKED', user.id);
    return res.json({ ok: true });
  } catch (error) {
    return fail(res, error);
  }
});

/** Envia ao e-mail da conta o código de redefinição de senha (a pessoa conclui em /recuperar). */
router.post('/users/:id/send-password-reset', async (req: Request, res: Response) => {
  try {
    const user = await target(req.params.id);
    if (!user.email) throw new AuthError(400, 'Esta conta não tem e-mail cadastrado.', 'NO_EMAIL');
    if (user.ethAddress) throw new AuthError(400, 'Esta conta entra por carteira e não tem senha.', 'NO_PASSWORD');
    const issued = await issueCode({ user, purpose: 'RESET_PASSWORD', email: user.email });
    await record(req, 'PASSWORD_RESET_SENT', user.id, { email: user.email });
    return res.json(issued);
  } catch (error) {
    return fail(res, error);
  }
});

// ── E-mails ──────────────────────────────────────────────────────────────────

router.get('/email-config', (_req: Request, res: Response) => res.json(emailStatus()));

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const HOSTNAME = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;

function setting(value: unknown, label: string, max: number) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || value.length > max || CONTROL_CHARS.test(value)) {
    throw new AuthError(400, `${label}: valor inválido.`, 'INVALID_SETTING');
  }
  return value.trim();
}

/** Aceita "Nome <endereco@dominio>" ou só o endereço, e devolve na forma normalizada. */
function parseSender(input: string) {
  const match = input.match(/^(.*)<([^<>]+)>$/);
  const address = normalizeEmail(match ? match[2] : input);
  const name = match ? match[1].trim().replace(/^"|"$/g, '') : '';
  if (!address || /[<>"]/.test(name) || name.length > 80) return null;
  return name ? `${name} <${address}>` : address;
}

/** Grava as chaves no .env e aplica na hora, sem reiniciar o backend. */
function applyEmailSettings(values: Record<string, string>) {
  for (const value of Object.values(values)) {
    if (quoteEnvValue(value) === null) {
      throw new AuthError(400, 'Um dos valores tem uma combinação de aspas e barras que não pode ser gravada. Troque a senha por outra sem aspas simples, crase e aspas duplas ao mesmo tempo.', 'INVALID_SETTING');
    }
  }
  for (const [key, value] of Object.entries(values)) {
    persistEnvKey(key, value);
    process.env[key] = value;
  }
  resetTransport();
}

/**
 * Configura o envio de e-mails pelo painel. Com `host`, a conexão e o login são conferidos no servidor
 * SMTP antes de gravar: uma configuração que não funciona não substitui a atual. Sem `host`, o envio é
 * desligado e as mensagens voltam a ficar só na caixa de saída. A senha nunca é devolvida nem registrada.
 */
router.post('/email-config', async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const current = emailConfig();
    const host = setting(body.host, 'Servidor', 253).toLowerCase();
    const siteUrl = setting(body.siteUrl, 'Endereço do site', 200).replace(/\/+$/, '');
    if (siteUrl && !/^https?:\/\/[^\s]+$/.test(siteUrl)) throw new AuthError(400, 'O endereço do site precisa começar com http:// ou https://.', 'INVALID_SETTING');

    if (!host) {
      // Sem servidor não há quem entregue: o texto precisa ficar guardado para os códigos poderem ser lidos no painel.
      applyEmailSettings({ SMTP_HOST: '', SMTP_PORT: '', SMTP_SECURE: 'false', SMTP_USER: '', SMTP_PASS: '', EMAIL_KEEP_BODY: 'true', ...(body.siteUrl !== undefined ? { SITE_URL: siteUrl } : {}) });
      await record(req, 'EMAIL_SENDING_DISABLED', null);
      return res.json({ ...emailStatus(), verified: false });
    }

    if (!HOSTNAME.test(host)) throw new AuthError(400, 'Servidor inválido. Use o nome do servidor SMTP, como smtp.seuprovedor.com.', 'INVALID_SETTING');
    const secure = body.secure === true;
    const port = body.port === undefined || body.port === null || body.port === '' ? (secure ? 465 : 587) : Number(body.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new AuthError(400, 'Porta inválida.', 'INVALID_SETTING');
    const user = setting(body.user, 'Usuário', 320);
    const typed = setting(body.pass, 'Senha', 500);
    // Senha em branco mantém a que já está gravada (ela nunca volta para o painel).
    const pass = user ? typed || current.pass : '';
    if (user && !pass) throw new AuthError(400, 'Informe a senha do SMTP.', 'INVALID_SETTING');
    const from = parseSender(setting(body.from, 'Remetente', 400));
    if (!from) throw new AuthError(400, 'Informe o remetente, como Nome do site <no-reply@seudominio.com>.', 'INVALID_SETTING');
    const keepBody = body.keepBody === true;

    const probe = await probeSmtp({ host, port, secure, user, pass });
    if (!probe.ok) {
      return res.status(400).json({ error: `Nada foi alterado: ${probe.error}.`, code: 'SMTP_REJECTED' });
    }
    applyEmailSettings({
      SMTP_HOST: host, SMTP_PORT: String(port), SMTP_SECURE: secure ? 'true' : 'false', SMTP_USER: user, SMTP_PASS: pass,
      EMAIL_FROM: from, EMAIL_KEEP_BODY: keepBody ? 'true' : 'false', ...(body.siteUrl !== undefined ? { SITE_URL: siteUrl } : {}),
    });
    await record(req, 'EMAIL_CONFIG_CHANGED', null, { host, port, secure, user, from, keepBody, passwordChanged: Boolean(typed) });
    return res.json({ ...emailStatus(), verified: true });
  } catch (error) {
    return fail(res, error);
  }
});

/** Caixa de saída: o que o sistema tentou enviar. O texto só aparece quando EMAIL_KEEP_BODY está ativo. */
router.get('/emails', async (req: Request, res: Response) => {
  try {
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit), 10) || 30));
    const messages = await prisma.emailMessage.findMany({ orderBy: { createdAt: 'desc' }, take: limit });
    const ids = Array.from(new Set(messages.map((message) => message.userId).filter((id): id is string => !!id)));
    const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, username: true } });
    const names = new Map(users.map((user) => [user.id, user.username]));
    return res.json({
      config: emailStatus(),
      messages: messages.map((message) => ({ ...message, username: message.userId ? names.get(message.userId) ?? null : null })),
    });
  } catch (error) {
    return fail(res, error);
  }
});

router.post('/email-test', async (req: Request, res: Response) => {
  try {
    const to = normalizeEmail(req.body?.to);
    if (!to) throw new AuthError(400, 'Informe um e-mail válido para o teste.', 'INVALID_EMAIL');
    const result = await sendEmail({ to, purpose: 'TEST', ...noticeEmail('TEST', '') });
    await record(req, 'EMAIL_TEST', null, { to, status: result.status });
    return res.json(result);
  } catch (error) {
    return fail(res, error);
  }
});

router.get('/actions', async (req: Request, res: Response) => {
  try {
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit), 10) || 30));
    const actions = await prisma.adminAction.findMany({ orderBy: { createdAt: 'desc' }, take: limit });
    const ids = Array.from(new Set(actions.map((action) => action.targetUserId).filter((id): id is string => !!id)));
    const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, username: true } });
    const names = new Map(users.map((user) => [user.id, user.username]));
    return res.json({ actions: actions.map((action) => ({ ...action, targetUsername: action.targetUserId ? names.get(action.targetUserId) ?? null : null })) });
  } catch (error) {
    return fail(res, error);
  }
});

export default router;
