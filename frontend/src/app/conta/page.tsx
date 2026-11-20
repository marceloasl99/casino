'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { BadgeCheck, MailWarning, MailX } from 'lucide-react';
import apiRequest, { ApiError } from '../../lib/api';
import { useCasinoStore, type UserProfile } from '../../lib/store';
import { useCountdown } from '../../lib/useCountdown';
import { useI18n } from '../../lib/i18n/I18nProvider';
import CodeInput from '../../components/ui/CodeInput';

interface Issued {
  sentTo: string;
  expiresInSeconds: number;
  resendInSeconds: number;
  delivery: 'email' | 'outbox';
}

const saveUser = (user: UserProfile) => useCasinoStore.setState((state) => ({ user: { ...state.user, ...user } }));

function OutboxHint({ issued }: { issued: Issued | null }) {
  const { t } = useI18n();
  if (issued?.delivery !== 'outbox') return null;
  return <p className="account-note">{t.account.outboxHint}</p>;
}

function EmailSection({ user, token }: { user: UserProfile; token: string }) {
  const { t } = useI18n();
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
  const reason = (failure: unknown) => (failure instanceof ApiError ? failure.message : t.common.connectError);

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
    setDone(t.account.emailConfirmedMsg);
  });

  const sendAgain = () => run(async () => {
    const result = await apiRequest<Issued>('/auth/email/send-code', { method: 'POST' }, token);
    setIssued(result);
    resend.start(result.resendInSeconds);
    setDone(`${t.account.newCodeSentPrefix} ${result.sentTo}.`);
  });

  const requestChange = () => run(async () => {
    const result = await apiRequest<Issued>('/auth/email/change', { method: 'POST', body: JSON.stringify({ email, password }) }, token);
    saveUser({ ...user, pendingEmail: email.trim().toLowerCase() });
    setIssued(result);
    resend.start(result.resendInSeconds);
    setEditing(false);
    setPassword('');
    setCode('');
    setDone(`${t.account.newCodeSentPrefix} ${result.sentTo}.`);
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
        <h2 id="account-email">{t.account.emailHeading}</h2>
        {user.emailVerified && !changing
          ? <span className="account-chip" data-state="ok"><BadgeCheck size={15} aria-hidden="true" /> {t.account.statusVerified}</span>
          : user.email || changing
            ? <span className="account-chip" data-state="wait"><MailWarning size={15} aria-hidden="true" /> {t.account.statusPending}</span>
            : <span className="account-chip" data-state="none"><MailX size={15} aria-hidden="true" /> {t.account.statusMissing}</span>}
      </div>

      {user.email
        ? <p className="account-value">{user.email}</p>
        : <p className="account-text">{t.account.missingEmailCopy}</p>}
      {user.emailVerified && !changing && !editing && (
        <p className="account-text">{t.account.verifiedEmailCopy}</p>
      )}

      {awaiting && !editing && (
        <form className="account-form" onSubmit={(event) => { event.preventDefault(); void confirm(); }}>
          <label htmlFor="email-code">
            {changing ? `${t.account.codeSentToPrefix} ${target}` : t.account.codeInputLabel}
          </label>
          <CodeInput value={code} onChange={setCode} disabled={busy} />
          <OutboxHint issued={issued} />
          <div className="account-actions">
            <button type="submit" className="account-primary focus-ring" disabled={busy || code.length !== 6}>
              {busy ? t.account.confirmingBtn : t.account.confirmEmailBtn}
            </button>
            {!changing && (
              <button type="button" className="account-quiet focus-ring" disabled={busy || resend.left > 0} onClick={sendAgain}>
                {resend.left > 0 ? `${t.account.resendIn} ${resend.left} s` : t.account.resendCode}
              </button>
            )}
            {changing
              ? <button type="button" className="account-quiet focus-ring" disabled={busy} onClick={cancelChange}>{t.account.cancelChange}</button>
              : <button type="button" className="account-quiet focus-ring" disabled={busy} onClick={() => { setEditing(true); setEmail(user.email ?? ''); setError(''); }}>{t.account.fixEmail}</button>}
          </div>
        </form>
      )}

      {(editing || (!user.email && !changing)) && (
        <form className="account-form" onSubmit={(event) => { event.preventDefault(); void requestChange(); }}>
          <label htmlFor="new-email">{user.email ? t.account.newEmailLabel : t.account.yourEmailLabel}</label>
          <input id="new-email" className="account-input focus-ring" type="email" autoComplete="email" required
            value={email} onChange={(event) => setEmail(event.target.value)} disabled={busy} />
          {user.hasPassword !== false && (
            <>
              <label htmlFor="email-password">{t.account.currentPassLabel}</label>
              <input id="email-password" className="account-input focus-ring" type="password" autoComplete="current-password" required
                value={password} onChange={(event) => setPassword(event.target.value)} disabled={busy} />
            </>
          )}
          <p className="account-note">{t.account.emailChangeNote}</p>
          <div className="account-actions">
            <button type="submit" className="account-primary focus-ring" disabled={busy}>{busy ? t.account.sendingBtn : t.account.sendCodeBtn}</button>
            {editing && <button type="button" className="account-quiet focus-ring" disabled={busy} onClick={() => { setEditing(false); setError(''); }}>{t.common.back}</button>}
          </div>
        </form>
      )}

      {user.emailVerified && !changing && !editing && (
        <div className="account-actions">
          <button type="button" className="account-quiet focus-ring" onClick={() => { setEditing(true); setEmail(''); setDone(''); setError(''); }}>{t.account.changeEmailBtn}</button>
        </div>
      )}

      {error && <p role="alert" className="account-error">{error}</p>}
      {done && <p role="status" className="account-done">{done}</p>}
    </section>
  );
}

function PasswordSection({ user, token }: { user: UserProfile; token: string }) {
  const { t } = useI18n();
  const setAuth = useCasinoStore((state) => state.setAuth);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const reason = (failure: unknown) => (failure instanceof ApiError ? failure.message : t.common.connectError);

  if (user.hasPassword === false) {
    return (
      <section className="account-card" aria-labelledby="account-password">
        <div className="account-card-head"><h2 id="account-password">{t.account.passwordHeading}</h2></div>
        <p className="account-text">{t.account.web3NoPassword}</p>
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
      setDone(t.account.passwordUpdatedMsg);
    } catch (failure) {
      setError(reason(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="account-card" aria-labelledby="account-password">
      <div className="account-card-head"><h2 id="account-password">{t.account.passwordHeading}</h2></div>
      <form className="account-form" onSubmit={submit}>
        <label htmlFor="current-password">{t.account.currentPassLabel}</label>
        <input id="current-password" className="account-input focus-ring" type="password" autoComplete="current-password" required
          value={current} onChange={(event) => setCurrent(event.target.value)} disabled={busy} />
        <label htmlFor="next-password">{t.account.newPasswordLabel}</label>
        <input id="next-password" className="account-input focus-ring" type="password" autoComplete="new-password" required minLength={8}
          aria-describedby="next-password-hint" value={next} onChange={(event) => setNext(event.target.value)} disabled={busy} />
        <p id="next-password-hint" className="account-note">{t.account.passwordHint}</p>
        <div className="account-actions">
          <button type="submit" className="account-primary focus-ring" disabled={busy}>{busy ? t.account.changingPasswordBtn : t.account.changePasswordBtn}</button>
        </div>
      </form>
      {error && <p role="alert" className="account-error">{error}</p>}
      {done && <p role="status" className="account-done">{done}</p>}
    </section>
  );
}

function SessionSection({ token }: { token: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const setAuth = useCasinoStore((state) => state.setAuth);
  const logout = useCasinoStore((state) => state.logout);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const reason = (failure: unknown) => (failure instanceof ApiError ? failure.message : t.common.connectError);

  async function revoke() {
    if (busy) return;
    setBusy(true);
    setError('');
    setDone('');
    try {
      const result = await apiRequest('/auth/sessions/revoke', { method: 'POST' }, token);
      setAuth(result.token, result.user);
      setDone(t.account.othersRevokedMsg);
    } catch (failure) {
      setError(reason(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="account-card" aria-labelledby="account-sessions">
      <div className="account-card-head"><h2 id="account-sessions">{t.account.sessionsHeading}</h2></div>
      <p className="account-text">{t.account.sessionsCopy}</p>
      <div className="account-actions">
        <button type="button" className="account-quiet focus-ring" disabled={busy} onClick={revoke}>{busy ? t.account.revokingOthersBtn : t.account.revokeOthersBtn}</button>
        <button type="button" className="account-danger focus-ring" onClick={() => { logout(); router.push('/lobby'); }}>{t.account.logoutBtn}</button>
      </div>
      {error && <p role="alert" className="account-error">{error}</p>}
      {done && <p role="status" className="account-done">{done}</p>}
    </section>
  );
}

export default function AccountPage() {
  const { t, formatDate, formatDateTime } = useI18n();
  const token = useCasinoStore((state) => state.token);
  const user = useCasinoStore((state) => state.user);

  return (
    <section className="mx-auto max-w-3xl space-y-4">
      <header className="club-page-title">
        <h1 className="font-display text-2xl font-bold text-white sm:text-3xl">{t.account.title}</h1>
        <p className="mt-1 max-w-xl text-sm text-[#c5d3ca]">{t.account.subtitle}</p>
      </header>

      {!token && (
        <Link href="/login?next=/conta" className="focus-ring inline-flex min-h-11 items-center font-semibold text-[#7afaa1]">{t.account.signInPrompt}</Link>
      )}
      {token && !user && <p role="status" className="account-text">{t.account.loadingAccount}</p>}

      {token && user && (
        <>
          <section className="account-card" aria-labelledby="account-id">
            <div className="account-card-head">
              <h2 id="account-id">{t.account.idHeading}</h2>
              {user.role === 'ADMIN' && (
                <div className="flex items-center gap-2">
                  <a href="/admin.html" className="account-chip focus-ring" data-state="ok">{t.shell.adminPanel}</a>
                  <a href="/admin2.html" className="account-chip focus-ring" data-state="ok">{t.shell.adminPanel2}</a>
                </div>
              )}
            </div>
            <dl className="account-facts">
              <div><dt>{t.account.usernameLabel}</dt><dd translate="no">{user.username}</dd></div>
              {user.createdAt && <div><dt>{t.account.createdLabel}</dt><dd>{formatDate(user.createdAt)}</dd></div>}
              {user.lastLoginAt && <div><dt>{t.account.lastLoginLabel}</dt><dd>{formatDateTime(user.lastLoginAt)}</dd></div>}
              <div>
                <dt>{t.account.cashierLabel}</dt>
                <dd>{user.emailVerified ? <Link href="/wallet" className="account-link focus-ring">{t.account.cashierUnlocked}</Link> : t.account.cashierLocked}</dd>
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
