'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Wallet } from 'lucide-react';
import { useCasinoStore } from '../../../lib/store';
import apiRequest, { ApiError } from '../../../lib/api';
import { useCountdown } from '../../../lib/useCountdown';
import CodeInput from '../../../components/ui/CodeInput';

/** Resposta do servidor ao enviar um código por e-mail. */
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
  return next && /^\/(?:games\/[a-z]+\/[a-z0-9_-]+|wallet|history|conta|admin\.html)$/.test(next) ? next : '/lobby';
}

export default function LoginPage() {
  const router = useRouter();
  const { setAuth, token, realBettingEnabled, mode } = useCasinoStore();
  const isRealMode = realBettingEnabled || mode === 'REAL';
  const [register, setRegister] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [walletEnabled, setWalletEnabled] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  // Depois do cadastro a tela pede o código do e-mail antes de seguir para o destino.
  const [verify, setVerify] = useState<{ issued: Issued | null } | null>(null);
  const verifying = useRef(false);
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState('');
  const resend = useCountdown();

  useEffect(() => {
    if (!token || verifying.current) return;
    const next = returnPath();
    if (next !== '/admin.html') { router.replace(next); return; }
    let current = true;
    apiRequest('/auth/me', {}, token).then(profile => {
      if (!current) return;
      if (profile.role === 'ADMIN') window.location.replace(next);
      else setError('Entre com uma conta administradora para abrir o painel.');
    }).catch(() => { if (current) setError('Sua sessão expirou. Entre novamente.'); });
    return () => { current = false; };
  }, [token, router]);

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
      setError('Abra esta página no navegador da sua carteira ou use uma extensão compatível.');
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
        setError('Selecione uma conta na rede Ethereum ou Polygon.');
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
      setError(failure instanceof ApiError ? failure.message : 'Não foi possível obter a assinatura da carteira.');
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
      // O servidor já responde em português e sem revelar se a conta existe.
      setError(failure instanceof ApiError && failure.status < 500 ? failure.message : 'Não foi possível conectar. Tente novamente.');
    } finally {
      inFlight.current = false;
      setWaiting(false);
    }
  }

  /** Sai da etapa do código e segue para onde a pessoa queria ir. Conta recém-criada nunca é administradora. */
  function proceed() {
    verifying.current = false;
    const next = returnPath();
    router.replace(next === '/admin.html' ? '/lobby' : next);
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
      setError(failure instanceof ApiError ? failure.message : 'Não foi possível conectar. Tente novamente.');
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
      setNotice(`Código novo enviado para ${issued.sentTo}.`);
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : 'Não foi possível conectar. Tente novamente.');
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
        <h1 className="font-display text-2xl font-bold text-white">Confirme seu e-mail</h1>
        <form onSubmit={confirmCode} className="account-form mt-3">
          <p className="account-text">
            {issued
              ? <>Conta criada. Enviamos um código de 6 números para <strong className="text-white">{issued.sentTo}</strong>, válido por {Math.round(issued.expiresInSeconds / 60)} minutos.</>
              : 'Conta criada, mas não conseguimos enviar o e-mail agora. Peça o código de novo em instantes.'}
          </p>
          {issued?.delivery === 'outbox' && (
            <p className="account-note">Este ambiente não envia e-mails. O código está na caixa de saída do painel de gestão.</p>
          )}
          <label htmlFor="email-code">Código recebido</label>
          <CodeInput value={code} onChange={setCode} disabled={waiting} autoFocus />
          {error && <p role="alert" className="account-error">{error}</p>}
          {notice && <p role="status" className="account-done">{notice}</p>}
          <button type="submit" disabled={waiting || code.length !== 6} className="account-primary focus-ring w-full">
            {waiting ? 'Aguarde…' : 'Confirmar e-mail'}
          </button>
          <div className="account-actions">
            <button type="button" disabled={waiting || resend.left > 0} onClick={resendCode} className="account-quiet focus-ring">
              {resend.left > 0 ? `Reenviar em ${resend.left} s` : 'Reenviar código'}
            </button>
            <button type="button" disabled={waiting} onClick={proceed} className="account-quiet focus-ring">Confirmar depois</button>
          </div>
          <p className="account-note">Sem a confirmação, depósitos e saques ficam fechados. Você pode confirmar a qualquer momento em Minha conta.</p>
        </form>
      </section>
    );
  }

  return (
    <section className="club-login mx-auto my-5 w-full max-w-md rounded-2xl border border-emerald-800 bg-[#0a1510] p-5 sm:my-12 sm:p-8">
      <Link href="/lobby" className="focus-ring inline-flex min-h-11 items-center text-sm text-[#7afaa1]">Voltar ao lobby</Link>
      <h1 className="mt-2 font-display text-2xl font-bold text-white">{register ? (isRealMode ? 'Criar conta' : 'Criar conta demo') : 'Entrar'}</h1>
      {register && (
        <p className="mt-2 text-sm text-[#abbeb3]">
          {isRealMode
            ? 'Crie sua conta para depositar e sacar XNO e jogar com saldo real em MXC.'
            : 'Sua conta começa com 10.000,00 MXC em créditos de demonstração.'}
        </p>
      )}
      <form onSubmit={submit} className="mt-6 space-y-4">
        <div>
          <label htmlFor="login-username" className="text-sm">{register ? 'Nome de usuário' : 'Usuário ou e-mail'}</label>
          <input id="login-username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required
            minLength={register ? 3 : undefined} maxLength={register ? 24 : 254}
            pattern={register ? '[A-Za-z0-9][A-Za-z0-9_.\\-]{2,23}' : undefined}
            title={register ? 'De 3 a 24 caracteres: letras, números, ponto, hífen ou sublinhado' : undefined}
            aria-describedby={register ? 'username-hint' : undefined}
            className="focus-ring mt-1 min-h-11 w-full rounded-lg border border-emerald-800 bg-[#030605] px-3 text-base" />
          {register && <p id="username-hint" className="mt-1 text-xs text-[#abbeb3]">De 3 a 24 caracteres: letras, números, ponto, hífen ou sublinhado. Aparece no ranking.</p>}
        </div>
        {register && (
          <div>
            <label htmlFor="login-email" className="text-sm">E-mail</label>
            <input id="login-email" name="email" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} required maxLength={254}
              aria-describedby="email-hint"
              className="focus-ring mt-1 min-h-11 w-full rounded-lg border border-emerald-800 bg-[#030605] px-3 text-base" />
            <p id="email-hint" className="mt-1 text-xs text-[#abbeb3]">Enviamos um código para confirmar. É neste endereço que chegam os códigos de saque.</p>
          </div>
        )}
        <div>
          <label htmlFor="login-password" className="text-sm">Senha</label>
          <div className="relative mt-1">
            <input id="login-password" name="password" type={showPassword ? 'text' : 'password'} required
              autoComplete={register ? 'new-password' : 'current-password'} minLength={register ? 8 : undefined}
              aria-describedby={register ? 'password-hint' : undefined}
              className="focus-ring min-h-11 w-full rounded-lg border border-emerald-800 bg-[#030605] pl-3 pr-12 text-base" />
            <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
              className="focus-ring absolute inset-y-0 right-0 grid w-11 place-items-center rounded-lg text-[#abbeb3]">
              {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          </div>
          {register && <p id="password-hint" className="mt-1 text-xs text-[#abbeb3]">Use pelo menos 8 caracteres.</p>}
        </div>
        {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
        <button type="submit" disabled={waiting} className="focus-ring min-h-12 w-full rounded-lg bg-[#00ff41] px-3 font-bold text-[#04120a] disabled:opacity-50">
          {waiting ? 'Aguarde…' : register ? 'Criar conta' : 'Entrar'}
        </button>
      </form>
      {walletEnabled && (
        <button type="button" disabled={waiting} onClick={connectWallet}
          className="focus-ring mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-emerald-700 px-3 text-sm font-semibold text-[#7afaa1]">
          <Wallet size={17} aria-hidden="true" /> Entrar com carteira
        </button>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4">
        <button type="button" disabled={waiting} onClick={() => { setRegister(!register); setShowPassword(false); setError(''); }}
          className="focus-ring min-h-11 text-sm font-semibold text-[#7afaa1]">
          {register ? 'Já tenho conta' : (isRealMode ? 'Criar nova conta' : 'Criar conta de demonstração')}
        </button>
        {!register && <Link href="/recuperar" className="focus-ring inline-flex min-h-11 items-center text-sm text-[#abbeb3] underline underline-offset-4">Esqueci minha senha</Link>}
      </div>
    </section>
  );
}
