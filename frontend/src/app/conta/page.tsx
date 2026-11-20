'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { BadgeCheck, MailWarning, MailX } from 'lucide-react';
import apiRequest, { ApiError } from '../../lib/api';
import { useCasinoStore, type UserProfile } from '../../lib/store';
import { useCountdown } from '../../lib/useCountdown';
import CodeInput from '../../components/ui/CodeInput';

interface Issued {
  sentTo: string;
  expiresInSeconds: number;
  resendInSeconds: number;
  delivery: 'email' | 'outbox';
}

const day = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long' });
const moment = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const reason = (error: unknown) => (error instanceof ApiError ? error.message : 'Não foi possível conectar. Tente de novo.');
const saveUser = (user: UserProfile) => useCasinoStore.setState((state) => ({ user: { ...state.user, ...user } }));

function OutboxHint({ issued }: { issued: Issued | null }) {
  if (issued?.delivery !== 'outbox') return null;
  return <p className="account-note">Este ambiente não envia e-mails. O código está na caixa de saída do painel de gestão.</p>;
}

/** E-mail da conta: confirmar com o código, reenviar, cadastrar ou trocar o endereço. */
function EmailSection({ user, token }: { user: UserProfile; token: string }) {
  const [editing, setEditing] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [issued, setIssued] = useState<Issued | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const resend = useCountdown();
  const changing = Boolean(user.pendingEmail);
  const awaiting = changing || (Boolean(user.email) && !user.emailVerified);
  const target = user.pendingEmail || user.email || '';

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setDone('');
    try {
      await action();
    } catch (failure) {
      setError(reason(failure));
      if (failure instanceof ApiError && typeof failure.data.retryInSeconds === 'number') resend.start(failure.data.retryInSeconds);
    } finally {
      setBusy(false);
    }
  }

  const confirm = () => run(async () => {
    const result = await apiRequest(changing ? '/auth/email/change/confirm' : '/auth/email/confirm', { method: 'POST', body: JSON.stringify({ code }) }, token);
    saveUser(result.user);
    setCode('');
    setIssued(null);
    setDone('E-mail confirmado. O caixa está liberado.');
  });

  const sendAgain = () => run(async () => {
    const result = await apiRequest<Issued>('/auth/email/send-code', { method: 'POST' }, token);
    setIssued(result);
    resend.start(result.resendInSeconds);
    setDone(`Código novo enviado para ${result.sentTo}.`);
  });

  const requestChange = () => run(async () => {
    const result = await apiRequest<Issued>('/auth/email/change', { method: 'POST', body: JSON.stringify({ email, password }) }, token);
    saveUser({ ...user, pendingEmail: email.trim().toLowerCase() });
    setIssued(result);
    resend.start(result.resendInSeconds);
    setEditing(false);
    setPassword('');
    setCode('');
    setDone(`Enviamos um código para ${result.sentTo}.`);
  });

  const cancelChange = () => run(async () => {
    const result = await apiRequest('/auth/email/change/cancel', { method: 'POST' }, token);
    saveUser(result.user);
    setCode('');
    setIssued(null);
  });

  return (
    <section className="account-card" aria-labelledby="account-email">
      <div className="account-card-head">
        <h2 id="account-email">E-mail</h2>
        {user.emailVerified && !changing
          ? <span className="account-chip" data-state="ok"><BadgeCheck size={15} aria-hidden="true" /> Confirmado</span>
          : user.email || changing
            ? <span className="account-chip" data-state="wait"><MailWarning size={15} aria-hidden="true" /> Aguardando confirmação</span>
            : <span className="account-chip" data-state="none"><MailX size={15} aria-hidden="true" /> Sem e-mail</span>}
      </div>

      {user.email
        ? <p className="account-value">{user.email}</p>
        : <p className="account-text">Esta conta foi criada antes do cadastro com e-mail. Cadastre um endereço para usar o caixa e recuperar a senha.</p>}
      {user.emailVerified && !changing && !editing && (
        <p className="account-text">Os códigos de saque e de recuperação de senha chegam neste endereço.</p>
      )}

      {awaiting && !editing && (
        <form className="account-form" onSubmit={(event) => { event.preventDefault(); void confirm(); }}>
          <label htmlFor="email-code">
            {changing ? `Código enviado para ${target}` : 'Código de 6 números enviado para o seu e-mail'}
          </label>
          <CodeInput value={code} onChange={setCode} disabled={busy} />
          <OutboxHint issued={issued} />
          <div className="account-actions">
            <button type="submit" className="account-primary focus-ring" disabled={busy || code.length !== 6}>
              {busy ? 'Conferindo…' : 'Confirmar e-mail'}
            </button>
            {!changing && (
              <button type="button" className="account-quiet focus-ring" disabled={busy || resend.left > 0} onClick={sendAgain}>
                {resend.left > 0 ? `Reenviar em ${resend.left} s` : 'Reenviar código'}
              </button>
            )}
            {changing
              ? <button type="button" className="account-quiet focus-ring" disabled={busy} onClick={cancelChange}>Cancelar a troca</button>
              : <button type="button" className="account-quiet focus-ring" disabled={busy} onClick={() => { setEditing(true); setEmail(user.email ?? ''); setError(''); }}>Corrigir o endereço</button>}
          </div>
        </form>
      )}

      {(editing || (!user.email && !changing)) && (
        <form className="account-form" onSubmit={(event) => { event.preventDefault(); void requestChange(); }}>
          <label htmlFor="new-email">{user.email ? 'Novo e-mail' : 'Seu e-mail'}</label>
          <input id="new-email" className="account-input focus-ring" type="email" autoComplete="email" required
            value={email} onChange={(event) => setEmail(event.target.value)} disabled={busy} />
          {user.hasPassword !== false && (
            <>
              <label htmlFor="email-password">Senha atual</label>
              <input id="email-password" className="account-input focus-ring" type="password" autoComplete="current-password" required
                value={password} onChange={(event) => setPassword(event.target.value)} disabled={busy} />
            </>
          )}
          <p className="account-note">Enviamos um código para o endereço informado. Ele só passa a valer depois de confirmado.</p>
          <div className="account-actions">
            <button type="submit" className="account-primary focus-ring" disabled={busy}>{busy ? 'Enviando…' : 'Enviar código'}</button>
            {editing && <button type="button" className="account-quiet focus-ring" disabled={busy} onClick={() => { setEditing(false); setError(''); }}>Voltar</button>}
          </div>
        </form>
      )}

      {user.emailVerified && !changing && !editing && (
        <div className="account-actions">
          <button type="button" className="account-quiet focus-ring" onClick={() => { setEditing(true); setEmail(''); setDone(''); setError(''); }}>Trocar e-mail</button>
        </div>
      )}

      {error && <p role="alert" className="account-error">{error}</p>}
      {done && <p role="status" className="account-done">{done}</p>}
    </section>
  );
}

function PasswordSection({ user, token }: { user: UserProfile; token: string }) {
  const setAuth = useCasinoStore((state) => state.setAuth);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  if (user.hasPassword === false) {
    return (
      <section className="account-card" aria-labelledby="account-password">
        <div className="account-card-head"><h2 id="account-password">Senha</h2></div>
        <p className="account-text">Esta conta entra pela carteira Web3 e não tem senha própria.</p>
      </section>
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setDone('');
    try {
      const result = await apiRequest('/auth/password/change', { method: 'POST', body: JSON.stringify({ currentPassword: current, newPassword: next }) }, token);
      setAuth(result.token, result.user);
      setCurrent('');
      setNext('');
      setDone('Senha alterada. As outras sessões foram encerradas.');
    } catch (failure) {
      setError(reason(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="account-card" aria-labelledby="account-password">
      <div className="account-card-head"><h2 id="account-password">Senha</h2></div>
      <form className="account-form" onSubmit={submit}>
        <label htmlFor="current-password">Senha atual</label>
        <input id="current-password" className="account-input focus-ring" type="password" autoComplete="current-password" required
          value={current} onChange={(event) => setCurrent(event.target.value)} disabled={busy} />
        <label htmlFor="next-password">Nova senha</label>
        <input id="next-password" className="account-input focus-ring" type="password" autoComplete="new-password" required minLength={8}
          aria-describedby="next-password-hint" value={next} onChange={(event) => setNext(event.target.value)} disabled={busy} />
        <p id="next-password-hint" className="account-note">Pelo menos 8 caracteres. Ao trocar, as outras sessões abertas são encerradas.</p>
        <div className="account-actions">
          <button type="submit" className="account-primary focus-ring" disabled={busy}>{busy ? 'Trocando…' : 'Trocar senha'}</button>
        </div>
      </form>
      {error && <p role="alert" className="account-error">{error}</p>}
      {done && <p role="status" className="account-done">{done}</p>}
    </section>
  );
}

function SessionSection({ token }: { token: string }) {
  const router = useRouter();
  const setAuth = useCasinoStore((state) => state.setAuth);
  const logout = useCasinoStore((state) => state.logout);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  async function revoke() {
    if (busy) return;
    setBusy(true);
    setError('');
    setDone('');
    try {
      const result = await apiRequest('/auth/sessions/revoke', { method: 'POST' }, token);
      setAuth(result.token, result.user);
      setDone('As outras sessões foram encerradas. Esta continua aberta.');
    } catch (failure) {
      setError(reason(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="account-card" aria-labelledby="account-sessions">
      <div className="account-card-head"><h2 id="account-sessions">Sessões</h2></div>
      <p className="account-text">Se você entrou em um aparelho que não usa mais, encerre as outras sessões. Quem estiver nelas precisa entrar de novo.</p>
      <div className="account-actions">
        <button type="button" className="account-quiet focus-ring" disabled={busy} onClick={revoke}>{busy ? 'Encerrando…' : 'Encerrar as outras sessões'}</button>
        <button type="button" className="account-danger focus-ring" onClick={() => { logout(); router.push('/lobby'); }}>Sair desta conta</button>
      </div>
      {error && <p role="alert" className="account-error">{error}</p>}
      {done && <p role="status" className="account-done">{done}</p>}
    </section>
  );
}

export default function AccountPage() {
  const token = useCasinoStore((state) => state.token);
  const user = useCasinoStore((state) => state.user);

  return (
    <section className="mx-auto max-w-3xl space-y-4">
      <header className="club-page-title">
        <h1 className="font-display text-2xl font-bold text-white sm:text-3xl">Minha conta</h1>
        <p className="mt-1 max-w-xl text-sm text-[#c5d3ca]">Seus dados de acesso, o e-mail que recebe os códigos e a segurança da conta.</p>
      </header>

      {!token && (
        <Link href="/login?next=/conta" className="focus-ring inline-flex min-h-11 items-center font-semibold text-[#7afaa1]">Entre para ver sua conta</Link>
      )}
      {token && !user && <p role="status" className="account-text">Carregando sua conta…</p>}

      {token && user && (
        <>
          <section className="account-card" aria-labelledby="account-id">
            <div className="account-card-head">
              <h2 id="account-id">Identificação</h2>
              {user.role === 'ADMIN' && <a href="/admin.html" className="account-chip focus-ring" data-state="ok">Administração</a>}
            </div>
            <dl className="account-facts">
              <div><dt>Usuário</dt><dd translate="no">{user.username}</dd></div>
              {user.createdAt && <div><dt>Conta criada em</dt><dd>{day.format(new Date(user.createdAt))}</dd></div>}
              {user.lastLoginAt && <div><dt>Último acesso</dt><dd>{moment.format(new Date(user.lastLoginAt))}</dd></div>}
              <div>
                <dt>Caixa</dt>
                <dd>{user.emailVerified ? <Link href="/wallet" className="account-link focus-ring">Liberado, abrir carteira</Link> : 'Fechado até o e-mail ser confirmado'}</dd>
              </div>
            </dl>
          </section>
          <EmailSection user={user} token={token} />
          <PasswordSection user={user} token={token} />
          <SessionSection token={token} />
        </>
      )}
    </section>
  );
}
