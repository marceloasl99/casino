'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Wallet } from 'lucide-react';
import { useCasinoStore } from '../../../lib/store';
import apiRequest, { ApiError } from '../../../lib/api';
import { useCountdown } from '../../../lib/useCountdown';
import { useI18n } from '../../../lib/i18n/I18nProvider';
import CodeInput from '../../../components/ui/CodeInput';

interface Issued {
  sentTo: string;
  expiresInSeconds: number;
  resendInSeconds: number;
  delivery: 'email' | 'outbox';
}

interface InjectedWallet {
  request(input: { method: string; params?: string[] }): Promise<unknown>;
}

function returnPath() {
  const next = new URLSearchParams(window.location.search).get('next');
  return next && /^\/(?:games\/[a-z]+\/[a-z0-9_-]+|wallet|history|conta|admin2?\.html)$/.test(next) ? next : '/lobby';
}

function isAdminPath(path: string) {
  return path === '/admin.html' || path === '/admin2.html';
}

export default function LoginPage() {
  const { t } = useI18n();
  const router = useRouter();
  const { setAuth, token, realBettingEnabled, mode } = useCasinoStore();
  const isRealMode = realBettingEnabled || mode === 'REAL';
  const [register, setRegister] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [walletEnabled, setWalletEnabled] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const [verify, setVerify] = useState<{ issued: Issued | null } | null>(null);
  const verifying = useRef(false);
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState('');
  const resend = useCountdown();

  useEffect(() => {
    if (!token || verifying.current) return;
    const next = returnPath();
    if (!isAdminPath(next)) { router.replace(next); return; }
    let current = true;
    apiRequest('/auth/me', {}, token).then(profile => {
      if (!current) return;
      if (profile.role === 'ADMIN') window.location.replace(next);
      else setError(t.login.adminRequiredErr);
    }).catch(() => { if (current) setError(t.common.sessionExpired); });
    return () => { current = false; };
  }, [token, router, t.login.adminRequiredErr, t.common.sessionExpired]);

  useEffect(() => {
    if (window.location.protocol !== 'https:') return;
    const controller = new AbortController();
    apiRequest<{ enabled: boolean }>('/auth/web3/config', { signal: controller.signal })
      .then((config) => setWalletEnabled(config.enabled))
      .catch(() => {});
    return () => controller.abort();
  }, []);

  async function connectWallet() {
    if (inFlight.current) return;
    const wallet = (window as Window & { ethereum?: InjectedWallet }).ethereum;
    if (!wallet) {
      setError(t.login.noWalletErr);
      return;
    }
    inFlight.current = true;
    setWaiting(true);
    setError('');
    try {
      const accounts = await wallet.request({ method: 'eth_requestAccounts' });
      const chain = await wallet.request({ method: 'eth_chainId' });
      const address = Array.isArray(accounts) ? accounts[0] : undefined;
      const chainId = typeof chain === 'string' ? Number(chain) : 0;
      if (typeof address !== 'string' || ![1, 137].includes(chainId)) {
        setError(t.login.wrongChainErr);
        return;
      }
      const query = new URLSearchParams({ address, chainId: String(chainId) });
      const { nonce, message } = await apiRequest<{ nonce: string; message: string }>(`/auth/web3/nonce?${query}`);
      const hex = Array.from(new TextEncoder().encode(message), (byte) => byte.toString(16).padStart(2, '0')).join('');
      const signature = await wallet.request({ method: 'personal_sign', params: [`0x${hex}`, address] });
      const result = await apiRequest('/auth/web3/verify', {
        method: 'POST', body: JSON.stringify({ nonce, signature }),
      });
      setAuth(result.token, result.user);
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : t.login.walletSignErr);
    } finally {
      inFlight.current = false;
      setWaiting(false);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    setWaiting(true);
    setError('');
    const data = new FormData(event.currentTarget);
    try {
      const result = await apiRequest(register ? '/auth/register' : '/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: data.get('username'), email: data.get('email') ?? undefined, password: data.get('password') }),
      });
      if (register) {
        verifying.current = true;
        setVerify({ issued: result.verification ?? null });
        if (result.verification) resend.start(result.verification.resendInSeconds);
      }
      setAuth(result.token, result.user);
    } catch (failure) {
      setError(failure instanceof ApiError && failure.status < 500 ? failure.message : t.common.connectError);
    } finally {
      inFlight.current = false;
      setWaiting(false);
    }
  }

  function proceed() {
    verifying.current = false;
    const next = returnPath();
    router.replace(isAdminPath(next) ? '/lobby' : next);
  }

  async function confirmCode(event: React.FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    setWaiting(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest('/auth/email/confirm', { method: 'POST', body: JSON.stringify({ code }) }, token);
      useCasinoStore.setState((state) => ({ user: { ...state.user, ...result.user } }));
      proceed();
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : t.common.connectError);
    } finally {
      inFlight.current = false;
      setWaiting(false);
    }
  }

  async function resendCode() {
    if (inFlight.current) return;
    inFlight.current = true;
    setWaiting(true);
    setError('');
    setNotice('');
    try {
      const issued = await apiRequest<Issued>('/auth/email/send-code', { method: 'POST' }, token);
      setVerify({ issued });
      setCode('');
      resend.start(issued.resendInSeconds);
      setNotice(`${t.account.newCodeSentPrefix} ${issued.sentTo}.`);
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : t.common.connectError);
      if (failure instanceof ApiError && typeof failure.data.retryInSeconds === 'number') resend.start(failure.data.retryInSeconds);
    } finally {
      inFlight.current = false;
      setWaiting(false);
    }
  }

  if (verify) {
    const issued = verify.issued;
    return (
      <section className="club-login mx-auto my-5 w-full max-w-md rounded-2xl border border-emerald-800 bg-[#0a1510] p-5 sm:my-12 sm:p-8">
        <h1 className="font-display text-2xl font-bold text-white">{t.login.verifyEmailTitle}</h1>
        <form onSubmit={confirmCode} className="account-form mt-3">
          <p className="account-text">
            {issued
              ? <>{t.login.verifyIntro1} <strong className="text-white">{issued.sentTo}</strong>, {t.login.verifyIntro2} {Math.round(issued.expiresInSeconds / 60)} {t.login.verifyIntroMins}</>
              : t.login.verifySendFailed}
          </p>
          {issued?.delivery === 'outbox' && (
            <p className="account-note">{t.account.outboxHint}</p>
          )}
          <label htmlFor="email-code">{t.login.codeReceivedLabel}</label>
          <CodeInput value={code} onChange={setCode} disabled={waiting} autoFocus />
          {error && <p role="alert" className="account-error">{error}</p>}
          {notice && <p role="status" className="account-done">{notice}</p>}
          <button type="submit" disabled={waiting || code.length !== 6} className="account-primary focus-ring w-full">
            {waiting ? t.login.waitBtn : t.login.confirmEmailBtn}
          </button>
          <div className="account-actions">
            <button type="button" disabled={waiting || resend.left > 0} onClick={resendCode} className="account-quiet focus-ring">
              {resend.left > 0 ? `${t.account.resendIn} ${resend.left} s` : t.account.resendCode}
            </button>
            <button type="button" disabled={waiting} onClick={proceed} className="account-quiet focus-ring">{t.login.confirmLaterBtn}</button>
          </div>
          <p className="account-note">{t.login.verifyNote}</p>
        </form>
      </section>
    );
  }

  return (
    <section className="club-login mx-auto my-5 w-full max-w-md rounded-2xl border border-emerald-800 bg-[#0a1510] p-5 sm:my-12 sm:p-8">
      <Link href="/lobby" className="focus-ring inline-flex min-h-11 items-center text-sm text-[#7afaa1]">{t.common.backToLobby}</Link>
      <h1 className="mt-2 font-display text-2xl font-bold text-white">
        {register ? (isRealMode ? t.login.titleRegisterReal : t.login.titleRegisterDemo) : t.login.titleSignIn}
      </h1>
      {register && (
        <p className="mt-2 text-sm text-[#abbeb3]">
          {isRealMode ? t.login.registerRealCopy : t.login.registerDemoCopy}
        </p>
      )}
      <form onSubmit={submit} className="mt-6 space-y-4">
        <div>
          <label htmlFor="login-username" className="text-sm">{register ? t.login.usernameLabelRegister : t.login.usernameLabelLogin}</label>
          <input id="login-username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required
            minLength={register ? 3 : undefined} maxLength={register ? 24 : 254}
            pattern={register ? '[A-Za-z0-9][A-Za-z0-9_.\\-]{2,23}' : undefined}
            title={register ? t.login.usernameTitle : undefined}
            aria-describedby={register ? 'username-hint' : undefined}
            className="focus-ring mt-1 min-h-11 w-full rounded-lg border border-emerald-800 bg-[#030605] px-3 text-base" />
          {register && <p id="username-hint" className="mt-1 text-xs text-[#abbeb3]">{t.login.usernameHint}</p>}
        </div>
        {register && (
          <div>
            <label htmlFor="login-email" className="text-sm">{t.login.emailLabel}</label>
            <input id="login-email" name="email" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} required maxLength={254}
              aria-describedby="email-hint"
              className="focus-ring mt-1 min-h-11 w-full rounded-lg border border-emerald-800 bg-[#030605] px-3 text-base" />
            <p id="email-hint" className="mt-1 text-xs text-[#abbeb3]">{t.login.emailHint}</p>
          </div>
        )}
        <div>
          <label htmlFor="login-password" className="text-sm">{t.login.passwordLabel}</label>
          <div className="relative mt-1">
            <input id="login-password" name="password" type={showPassword ? 'text' : 'password'} required
              autoComplete={register ? 'new-password' : 'current-password'} minLength={register ? 8 : undefined}
              aria-describedby={register ? 'password-hint' : undefined}
              className="focus-ring min-h-11 w-full rounded-lg border border-emerald-800 bg-[#030605] pl-3 pr-12 text-base" />
            <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? t.login.hidePassword : t.login.showPassword}
              className="focus-ring absolute inset-y-0 right-0 grid w-11 place-items-center rounded-lg text-[#abbeb3]">
              {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          </div>
          {register && <p id="password-hint" className="mt-1 text-xs text-[#abbeb3]">{t.login.passwordHint}</p>}
        </div>
        {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
        <button type="submit" disabled={waiting} className="focus-ring min-h-12 w-full rounded-lg bg-[#00ff41] px-3 font-bold text-[#04120a] disabled:opacity-50">
          {waiting ? t.login.waitBtn : register ? t.login.submitRegister : t.login.submitLogin}
        </button>
      </form>
      {walletEnabled && (
        <button type="button" disabled={waiting} onClick={connectWallet}
          className="focus-ring mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-emerald-700 px-3 text-sm font-semibold text-[#7afaa1]">
          <Wallet size={17} aria-hidden="true" /> {t.login.web3SignIn}
        </button>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4">
        <button type="button" disabled={waiting} onClick={() => { setRegister(!register); setShowPassword(false); setError(''); }}
          className="focus-ring min-h-11 text-sm font-semibold text-[#7afaa1]">
          {register ? t.login.haveAccount : (isRealMode ? t.login.createNewReal : t.login.createNewDemo)}
        </button>
        {!register && <Link href="/recuperar" className="focus-ring inline-flex min-h-11 items-center text-sm text-[#abbeb3] underline underline-offset-4">{t.login.forgotPassword}</Link>}
      </div>
    </section>
  );
}
