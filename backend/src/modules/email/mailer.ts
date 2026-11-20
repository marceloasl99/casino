import nodemailer, { type Transporter } from 'nodemailer';
import prisma from '../../utils/db';
import { emailConfig } from '../../config/email';

export type DeliveryStatus = 'SENT' | 'STORED' | 'FAILED';

interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
  purpose: string;
  userId?: string | null;
}

let transporter: Transporter | null | undefined;

function transport(): Transporter | null {
  if (transporter !== undefined) return transporter;
  const config = emailConfig();
  if (!config.host) return (transporter = null);
  const loopback = ['127.0.0.1', 'localhost', '::1'].includes(config.host);
  transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.user ? { user: config.user, pass: config.pass } : undefined,
    // Servidor de e-mail na própria máquina: sem TLS, o certificado local costuma ser autoassinado.
    ignoreTLS: loopback && !config.secure,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 15000,
  });
  return transporter;
}

/** Descarta a conexão em uso: a próxima mensagem lê a configuração de novo. */
export function resetTransport() {
  transporter?.close();
  transporter = undefined;
}

/** Confere conexão e login em um servidor SMTP, sem enviar nada. Usado antes de gravar uma configuração nova. */
export async function probeSmtp(settings: { host: string; port: number; secure: boolean; user: string; pass: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const loopback = ['127.0.0.1', 'localhost', '::1'].includes(settings.host);
  const probe = nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.secure,
    auth: settings.user ? { user: settings.user, pass: settings.pass } : undefined,
    ignoreTLS: loopback && !settings.secure,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 12000,
  });
  try {
    await probe.verify();
    return { ok: true };
  } catch (failure: any) {
    const code = String(failure?.code || '');
    if (code === 'EAUTH') return { ok: false, error: 'o servidor recusou o usuário ou a senha' };
    if (['ECONNECTION', 'ECONNREFUSED', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'ENOTFOUND', 'EAI_AGAIN'].includes(code)) {
      return { ok: false, error: `não foi possível conectar a ${settings.host}:${settings.port} (confira servidor, porta e a opção de TLS)` };
    }
    return { ok: false, error: String(failure?.message || failure).slice(0, 200) };
  } finally {
    probe.close();
  }
}

/** Situação do envio para o painel de gestão. Nunca inclui a senha do SMTP. */
export function emailStatus() {
  const config = emailConfig();
  return {
    transport: config.host ? 'smtp' : 'outbox',
    host: config.host || null,
    port: config.host ? config.port : null,
    secure: config.secure,
    authenticated: Boolean(config.user),
    user: config.user || null,
    hasPassword: Boolean(config.pass),
    from: config.from,
    keepBody: config.keepBody,
    siteUrl: config.siteUrl || null,
  };
}

/**
 * Envia um e-mail e registra a tentativa na caixa de saída.
 * SENT: o servidor de e-mail aceitou a mensagem. STORED: não há SMTP configurado, a mensagem ficou
 * só registrada. FAILED: o servidor recusou ou não respondeu.
 */
export async function sendEmail(message: OutgoingEmail): Promise<{ status: DeliveryStatus; error?: string }> {
  const config = emailConfig();
  const mailer = transport();
  let status: DeliveryStatus = 'STORED';
  let error: string | undefined;

  if (mailer) {
    try {
      await mailer.sendMail({ from: config.from, to: message.to, subject: message.subject, text: message.text, html: message.html });
      status = 'SENT';
    } catch (failure: any) {
      status = 'FAILED';
      error = String(failure?.message || failure).slice(0, 300);
      console.error('[EMAIL] Falha ao enviar para', message.to.replace(/^(.).*(@.*)$/, '$1***$2'), '-', error);
    }
  }

  try {
    await prisma.emailMessage.create({
      data: {
        userId: message.userId ?? null,
        to: message.to,
        purpose: message.purpose,
        subject: message.subject,
        status,
        error,
        body: config.keepBody ? message.text : null,
      },
    });
  } catch (failure: any) {
    console.error('[EMAIL] Falha ao registrar a mensagem na caixa de saída:', failure?.message);
  }
  return { status, error };
}

/**
 * Limpeza periódica: o texto guardado dos e-mails (que em ambiente de teste inclui os códigos) some depois
 * de um dia, os códigos depois de uma semana e o registro das mensagens depois de 90 dias.
 */
export async function purgeEmailData(now = Date.now()) {
  const day = 86_400_000;
  await prisma.emailMessage.updateMany({ where: { body: { not: null }, createdAt: { lt: new Date(now - day) } }, data: { body: null } });
  await prisma.emailToken.deleteMany({ where: { createdAt: { lt: new Date(now - 7 * day) } } });
  await prisma.emailMessage.deleteMany({ where: { createdAt: { lt: new Date(now - 90 * day) } } });
}

/** Mostra só o começo do nome e o domínio: j***@gmail.com. */
export function maskEmail(email: string) {
  const [name, domain] = email.split('@');
  if (!domain) return '***';
  return `${name.slice(0, 1)}${'*'.repeat(Math.max(2, Math.min(6, name.length - 1)))}@${domain}`;
}
