'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import apiRequest, { ApiError } from '../../lib/api';
import { useCasinoStore } from '../../lib/store';
import { useI18n } from '../../lib/i18n/I18nProvider';
import CodeInput from '../../components/ui/CodeInput';

export default function RecoverPage() {
  const { t } = useI18n();
  const router = useRouter();
  const setAuth = useCasinoStore((state) => state.setAuth);
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reason = (errorVal: unknown) => (errorVal instanceof ApiError ? errorVal.message : t.common.connectError);

  async function requestCode(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest('/auth/password/forgot', { method: 'POST', body: JSON.stringify({ email }) }, null);
      setStep('code');
    } catch (failure) {
      setError(reason(failure));
    } finally {
      setBusy(false);
    }
  }

  async function reset(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await apiRequest('/auth/password/reset', { method: 'POST', body: JSON.stringify({ email, code, newPassword: password }) }, null);
      setAuth(result.token, result.user);
      router.replace('/conta');
    } catch (failure) {
      setError(reason(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="club-login mx-auto my-5 w-full max-w-md rounded-2xl border border-emerald-800 bg-[#0a1510] p-5 sm:my-12 sm:p-8">
      <Link href="/login" className="focus-ring inline-flex min-h-11 items-center text-sm text-[#7afaa1]">{t.recover.backToLogin}</Link>
      <h1 className="mt-2 font-display text-2xl font-bold text-white">{t.recover.title}</h1>

      {step === 'email' ? (
        <form onSubmit={requestCode} className="account-form mt-4">
          <p className="account-text">{t.recover.step1Copy}</p>
          <label htmlFor="recover-email">{t.recover.emailLabel}</label>
          <input id="recover-email" className="account-input focus-ring" type="email" autoComplete="email" required
            value={email} onChange={(event) => setEmail(event.target.value)} disabled={busy} />
          {error && <p role="alert" className="account-error">{error}</p>}
          <button type="submit" disabled={busy} className="account-primary focus-ring w-full">{busy ? t.recover.sending : t.recover.sendCode}</button>
        </form>
      ) : (
        <form onSubmit={reset} className="account-form mt-4">
          <p className="account-text">
            {t.recover.step2Copy1} <strong className="text-white">{email}</strong>, {t.recover.step2Copy2}
          </p>
          <label htmlFor="email-code">{t.recover.codeLabel}</label>
          <CodeInput value={code} onChange={setCode} disabled={busy} autoFocus />
          <label htmlFor="recover-password">{t.recover.newPassLabel}</label>
          <input id="recover-password" className="account-input focus-ring" type="password" autoComplete="new-password" required minLength={8}
            value={password} onChange={(event) => setPassword(event.target.value)} disabled={busy} aria-describedby="recover-hint" />
          <p id="recover-hint" className="account-note">{t.recover.hint}</p>
          {error && <p role="alert" className="account-error">{error}</p>}
          <button type="submit" disabled={busy || code.length !== 6} className="account-primary focus-ring w-full">{busy ? t.recover.saving : t.recover.submitReset}</button>
          <button type="button" disabled={busy} className="account-quiet focus-ring" onClick={() => { setStep('email'); setCode(''); setError(''); }}>{t.recover.useAnotherEmail}</button>
        </form>
      )}
    </section>
  );
}
