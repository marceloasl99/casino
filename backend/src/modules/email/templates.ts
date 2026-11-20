import { emailConfig } from '../../config/email';

export type EmailPurpose = 'VERIFY_EMAIL' | 'CHANGE_EMAIL' | 'RESET_PASSWORD' | 'WITHDRAW';
export type NoticeKind = 'EMAIL_CHANGED' | 'PASSWORD_CHANGED' | 'TEST';

const BRAND = 'xCyber MatriX Casino';

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
}

/** Moldura única dos e-mails: cabeçalho da marca, corpo e rodapé. Todo valor dinâmico chega aqui já escapado. */
function layout(title: string, bodyHtml: string) {
  return `<!doctype html><html lang="pt-BR"><body style="margin:0;padding:0;background:#06120c;font-family:Arial,Helvetica,sans-serif;color:#e9f2ec;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#06120c;padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#0a1510;border:1px solid #1f3a2b;border-radius:14px;">
<tr><td style="padding:22px 26px 6px;font-size:13px;font-weight:bold;color:#7afaa1;">${BRAND}</td></tr>
<tr><td style="padding:0 26px 8px;font-size:21px;font-weight:bold;color:#ffffff;">${title}</td></tr>
<tr><td style="padding:6px 26px 24px;font-size:15px;line-height:1.6;color:#c9d6ce;">${bodyHtml}</td></tr>
</table>
<p style="max-width:520px;margin:14px auto 0;font-size:12px;line-height:1.5;color:#7f9689;">Mensagem automática. Não responda a este e-mail.</p>
</td></tr></table></body></html>`;
}

function codeBlock(code: string) {
  return `<p style="margin:18px 0;padding:14px 0;text-align:center;font-family:'Courier New',monospace;font-size:32px;font-weight:bold;letter-spacing:8px;color:#ffffff;background:#07100c;border:1px solid #2f6a48;border-radius:10px;">${code}</p>`;
}

export interface CodeEmailInput {
  purpose: EmailPurpose;
  username: string;
  code: string;
  minutes: number;
  /** Saque: valor e destino que o código autoriza. */
  withdrawal?: { amountXno: string; destination: string };
}

/** E-mail que leva um código de uso único. */
export function codeEmail({ purpose, username, code, minutes, withdrawal }: CodeEmailInput) {
  const name = escapeHtml(username);
  const validity = `O código vale por ${minutes} minutos e só pode ser usado uma vez.`;
  const site = emailConfig().siteUrl;

  if (purpose === 'WITHDRAW' && withdrawal) {
    const destination = withdrawal.destination;
    const short = `${destination.slice(0, 12)}…${destination.slice(-8)}`;
    return {
      subject: 'Código para confirmar seu saque',
      text: `Olá, ${username}.\n\nVocê pediu um saque de ${withdrawal.amountXno} XNO para o endereço ${destination}.\n\nCódigo de confirmação: ${code}\n\n${validity}\n\nSe você não pediu este saque, não informe o código a ninguém e troque sua senha agora.\n\n${BRAND}`,
      html: layout('Confirme seu saque', `<p style="margin:0 0 6px;">Olá, ${name}. Você pediu este saque:</p>
<p style="margin:0;padding:12px 14px;background:#07100c;border-radius:8px;"><strong style="color:#ffffff;">${escapeHtml(withdrawal.amountXno)} XNO</strong><br><span style="font-family:'Courier New',monospace;font-size:13px;" title="${escapeHtml(destination)}">${escapeHtml(short)}</span></p>
${codeBlock(code)}<p style="margin:0 0 10px;">${validity}</p>
<p style="margin:0;color:#f1909f;">Se você não pediu este saque, não informe o código a ninguém e troque sua senha agora.</p>`),
    };
  }

  if (purpose === 'RESET_PASSWORD') {
    return {
      subject: 'Código para redefinir sua senha',
      text: `Olá, ${username}.\n\nUse este código para criar uma nova senha: ${code}\n\n${validity}\n\nSe você não pediu a troca de senha, ignore este e-mail: sua senha continua a mesma.\n\n${BRAND}`,
      html: layout('Redefina sua senha', `<p style="margin:0;">Olá, ${name}. Use este código para criar uma nova senha:</p>${codeBlock(code)}
<p style="margin:0 0 10px;">${validity}</p><p style="margin:0;">Se você não pediu a troca de senha, ignore este e-mail: sua senha continua a mesma.</p>`),
    };
  }

  const changing = purpose === 'CHANGE_EMAIL';
  const where = site ? `em ${site}/conta` : 'em Minha conta, no site';
  return {
    subject: changing ? 'Confirme seu novo e-mail' : `Confirme seu e-mail no ${BRAND}`,
    text: `Olá, ${username}.\n\n${changing ? 'Para concluir a troca de e-mail' : 'Para ativar sua conta'}, digite este código ${where}: ${code}\n\n${validity}\n\nSe você não ${changing ? 'pediu esta troca' : 'criou esta conta'}, ignore este e-mail.\n\n${BRAND}`,
    html: layout(changing ? 'Confirme seu novo e-mail' : 'Confirme seu e-mail', `<p style="margin:0;">Olá, ${name}. ${changing ? 'Para concluir a troca de e-mail' : 'Para ativar sua conta'}, digite este código ${escapeHtml(where)}:</p>${codeBlock(code)}
<p style="margin:0 0 10px;">${validity}</p><p style="margin:0;">Se você não ${changing ? 'pediu esta troca' : 'criou esta conta'}, ignore este e-mail.</p>`),
  };
}

/** Avisos sem código: mudança de e-mail, mudança de senha e teste de envio. */
export function noticeEmail(kind: NoticeKind, username: string, detail = '') {
  const name = escapeHtml(username);
  if (kind === 'EMAIL_CHANGED') {
    return {
      subject: 'O e-mail da sua conta foi alterado',
      text: `Olá, ${username}.\n\nO e-mail da sua conta foi trocado para ${detail}. Este endereço deixou de receber os códigos da conta.\n\nSe não foi você, fale com o suporte imediatamente.\n\n${BRAND}`,
      html: layout('E-mail da conta alterado', `<p style="margin:0 0 10px;">Olá, ${name}. O e-mail da sua conta foi trocado para <strong style="color:#ffffff;">${escapeHtml(detail)}</strong>. Este endereço deixou de receber os códigos da conta.</p><p style="margin:0;color:#f1909f;">Se não foi você, fale com o suporte imediatamente.</p>`),
    };
  }
  if (kind === 'PASSWORD_CHANGED') {
    return {
      subject: 'Sua senha foi alterada',
      text: `Olá, ${username}.\n\nA senha da sua conta acaba de ser alterada e as outras sessões foram encerradas.\n\nSe não foi você, redefina a senha em "Esqueci minha senha" e fale com o suporte.\n\n${BRAND}`,
      html: layout('Senha alterada', `<p style="margin:0 0 10px;">Olá, ${name}. A senha da sua conta acaba de ser alterada e as outras sessões foram encerradas.</p><p style="margin:0;color:#f1909f;">Se não foi você, redefina a senha em “Esqueci minha senha” e fale com o suporte.</p>`),
    };
  }
  return {
    subject: `Teste de envio do ${BRAND}`,
    text: `Este é um e-mail de teste enviado pelo painel de gestão do ${BRAND}. Se ele chegou, o envio está funcionando.`,
    html: layout('Teste de envio', `<p style="margin:0;">Este é um e-mail de teste enviado pelo painel de gestão. Se ele chegou, o envio está funcionando.</p>`),
  };
}
