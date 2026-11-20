import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { EmailToken, Prisma } from '@prisma/client';
import prisma from '../../utils/db';
import { JWT_SECRET } from '../../config/auth';
import { sendEmail, maskEmail } from '../email/mailer';
import { codeEmail, type EmailPurpose } from '../email/templates';

/** Erro de fluxo com código por e-mail. `code` identifica o caso para a interface. */
export class CodeError extends Error {
  constructor(public status: number, message: string, public code: string, public extra: Record<string, unknown> = {}) {
    super(message);
  }
}

const VALID_MINUTES: Record<EmailPurpose, number> = { VERIFY_EMAIL: 30, CHANGE_EMAIL: 30, RESET_PASSWORD: 15, WITHDRAW: 10 };
const MAX_ATTEMPTS = 5;
const RESEND_SECONDS = 60;
const MAX_PER_HOUR = 6;
// Teto diário por conta e tipo: com 5 tentativas por código, limita a 100 palpites por dia em 1.000.000 de códigos.
const MAX_PER_DAY = 20;

/** Só o HMAC do código vai para o banco, preso ao id do registro: um mesmo código não serve para outro pedido. */
function hashCode(tokenId: string, code: string) {
  return createHmac('sha256', JWT_SECRET).update(`email-code:${tokenId}:${code}`).digest('hex');
}

export interface IssuedCode {
  /** Endereço mascarado, para a interface dizer para onde o código foi. */
  sentTo: string;
  expiresInSeconds: number;
  resendInSeconds: number;
  /** "outbox": o ambiente não envia e-mails; o código está na caixa de saída do painel de gestão. */
  delivery: 'email' | 'outbox';
}

/**
 * Gera um código de 6 dígitos, invalida os anteriores do mesmo tipo e envia por e-mail.
 * Limites por conta e tipo: um envio a cada 60 s, seis por hora e vinte por dia.
 */
export async function issueCode(input: {
  user: { id: string; username: string };
  purpose: EmailPurpose;
  email: string;
  payload?: Prisma.InputJsonValue;
  withdrawal?: { amountXno: string; destination: string };
}): Promise<IssuedCode> {
  const { user, purpose, email } = input;
  const now = Date.now();
  const today = await prisma.emailToken.findMany({
    where: { userId: user.id, purpose, createdAt: { gte: new Date(now - 86_400_000) } },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  const sinceLast = today[0] ? (now - today[0].createdAt.getTime()) / 1000 : Infinity;
  if (sinceLast < RESEND_SECONDS) {
    const wait = Math.ceil(RESEND_SECONDS - sinceLast);
    throw new CodeError(429, `Aguarde ${wait} s para pedir outro código.`, 'CODE_COOLDOWN', { retryInSeconds: wait });
  }
  const lastHour = today.filter((token) => token.createdAt.getTime() >= now - 3600_000).length;
  if (lastHour >= MAX_PER_HOUR) {
    throw new CodeError(429, 'Muitos códigos pedidos nesta hora. Tente de novo mais tarde.', 'CODE_LIMIT');
  }
  if (today.length >= MAX_PER_DAY) {
    throw new CodeError(429, 'Muitos códigos pedidos hoje. Tente de novo amanhã ou fale com o suporte.', 'CODE_LIMIT');
  }

  const id = randomUUID();
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const minutes = VALID_MINUTES[purpose];
  await prisma.$transaction([
    prisma.emailToken.updateMany({ where: { userId: user.id, purpose, consumedAt: null }, data: { consumedAt: new Date() } }),
    prisma.emailToken.create({
      data: { id, userId: user.id, purpose, email, codeHash: hashCode(id, code), payload: input.payload, expiresAt: new Date(now + minutes * 60_000) },
    }),
  ]);

  const delivery = await sendEmail({
    to: email,
    purpose,
    userId: user.id,
    ...codeEmail({ purpose, username: user.username, code, minutes, withdrawal: input.withdrawal }),
  });
  if (delivery.status === 'FAILED') {
    // Sem e-mail não há como usar o código: apaga o pedido para a pessoa poder tentar de novo na hora.
    await prisma.emailToken.delete({ where: { id } }).catch(() => undefined);
    throw new CodeError(502, 'Não foi possível enviar o e-mail agora. Tente de novo em instantes.', 'EMAIL_FAILED');
  }
  return {
    sentTo: maskEmail(email),
    expiresInSeconds: minutes * 60,
    resendInSeconds: RESEND_SECONDS,
    delivery: delivery.status === 'STORED' ? 'outbox' : 'email',
  };
}

/**
 * Simula o envio de um código de 6 dígitos para testes pelo painel de gestão: ignora o intervalo
 * de reenvio, grava o token válido no banco e registra a mensagem na caixa de saída com o código visível.
 */
export async function issueSimulatedCode(input: {
  user: { id: string; username: string };
  purpose: EmailPurpose;
  email: string;
  payload?: Prisma.InputJsonValue;
}): Promise<{ code: string; purpose: EmailPurpose; email: string; expiresAt: Date }> {
  const { user, purpose, email } = input;
  const now = Date.now();
  const id = randomUUID();
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const minutes = VALID_MINUTES[purpose];
  const expiresAt = new Date(now + minutes * 60_000);
  const mail = codeEmail({
    purpose,
    username: user.username,
    code,
    minutes,
    withdrawal: purpose === 'WITHDRAW' ? { amountXno: '0', destination: 'simulação de painel' } : undefined,
  });

  await prisma.$transaction([
    prisma.emailToken.updateMany({ where: { userId: user.id, purpose, consumedAt: null }, data: { consumedAt: new Date() } }),
    prisma.emailToken.create({
      data: { id, userId: user.id, purpose, email, codeHash: hashCode(id, code), payload: input.payload, expiresAt },
    }),
    prisma.emailMessage.create({
      data: {
        userId: user.id,
        to: email,
        purpose,
        subject: mail.subject,
        status: 'STORED',
        error: null,
        body: mail.text,
      },
    }),
  ]);

  return { code, purpose, email, expiresAt };
}

/**
 * Confere e consome o código mais recente do tipo pedido. Cada conferência conta como tentativa;
 * na quinta errada o código é descartado. `matches` recusa (sem gastar tentativa) um código pedido
 * para outra operação, como um saque de outro valor.
 */
export async function redeemCode(input: {
  userId: string;
  purpose: EmailPurpose;
  code: unknown;
  matches?: (payload: Prisma.JsonValue | null) => boolean;
}): Promise<EmailToken> {
  const code = typeof input.code === 'string' || typeof input.code === 'number' ? String(input.code).replace(/\D/g, '') : '';
  if (code.length !== 6) throw new CodeError(400, 'Digite os 6 números do código.', 'CODE_FORMAT');

  const token = await prisma.emailToken.findFirst({
    where: { userId: input.userId, purpose: input.purpose, consumedAt: null },
    orderBy: { createdAt: 'desc' },
  });
  if (!token || token.expiresAt.getTime() <= Date.now()) {
    throw new CodeError(400, 'Código expirado ou inexistente. Peça um novo.', 'CODE_EXPIRED');
  }
  if (input.matches && !input.matches(token.payload)) {
    throw new CodeError(409, 'Este código foi pedido para outra operação. Peça um novo código.', 'CODE_MISMATCH');
  }

  const counted = await prisma.emailToken.updateMany({
    where: { id: token.id, consumedAt: null, attempts: { lt: MAX_ATTEMPTS } },
    data: { attempts: { increment: 1 } },
  });
  if (counted.count !== 1) {
    await prisma.emailToken.updateMany({ where: { id: token.id, consumedAt: null }, data: { consumedAt: new Date() } });
    throw new CodeError(429, 'Muitas tentativas. Peça um novo código.', 'CODE_LOCKED');
  }

  const expected = Buffer.from(token.codeHash, 'hex');
  const received = Buffer.from(hashCode(token.id, code), 'hex');
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
    const left = MAX_ATTEMPTS - (token.attempts + 1);
    if (left <= 0) {
      await prisma.emailToken.updateMany({ where: { id: token.id, consumedAt: null }, data: { consumedAt: new Date() } });
      throw new CodeError(429, 'Código incorreto. Peça um novo código.', 'CODE_LOCKED');
    }
    throw new CodeError(400, `Código incorreto. ${left === 1 ? 'Resta 1 tentativa' : `Restam ${left} tentativas`}.`, 'CODE_WRONG', { attemptsLeft: left });
  }

  const consumed = await prisma.emailToken.updateMany({ where: { id: token.id, consumedAt: null }, data: { consumedAt: new Date() } });
  if (consumed.count !== 1) throw new CodeError(409, 'Este código já foi usado. Peça um novo.', 'CODE_USED');
  return token;
}
