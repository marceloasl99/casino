'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCasinoStore } from '../../lib/store';

/** Aviso, no alto das páginas, para quem ainda não confirmou o e-mail: sem isso o caixa não abre. */
export default function EmailBanner() {
  const pathname = usePathname();
  const token = useCasinoStore((state) => state.token);
  const user = useCasinoStore((state) => state.user);
  // Fora das mesas (para não empurrar o jogo) e das telas que já tratam do assunto.
  if (!token || !user || user.emailVerified !== false || /^\/(games|conta|login|recuperar)(\/|$)/.test(pathname)) return null;

  return (
    <div className="email-banner" role="status">
      <span>
        {user.email
          ? 'Falta confirmar seu e-mail. Depósitos e saques ficam fechados até lá.'
          : 'Cadastre um e-mail na sua conta para liberar depósitos e saques.'}
      </span>
      <Link href="/conta" className="focus-ring">{user.email ? 'Digitar o código' : 'Cadastrar e-mail'}</Link>
    </div>
  );
}
