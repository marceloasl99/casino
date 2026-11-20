import 'dotenv/config';

/**
 * Envio de e-mail. Sem SMTP_HOST nada é enviado: as mensagens ficam só na caixa de saída
 * do painel de gestão (útil em homologação). Com SMTP_HOST, o texto das mensagens deixa de
 * ser guardado, a menos que EMAIL_KEEP_BODY=true.
 */
export function emailConfig() {
  const host = (process.env.SMTP_HOST || '').trim();
  const secure = process.env.SMTP_SECURE === 'true';
  return {
    host,
    port: Number(process.env.SMTP_PORT) || (secure ? 465 : 587),
    secure, // true = TLS desde a conexão (porta 465); false = STARTTLS quando o servidor oferece
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.EMAIL_FROM || 'xCyber MatriX Casino <no-reply@localhost>',
    keepBody: process.env.EMAIL_KEEP_BODY ? process.env.EMAIL_KEEP_BODY === 'true' : !host,
    siteUrl: (process.env.SITE_URL || process.env.FRONTEND_URL || '').replace(/\/+$/, ''),
  };
}
