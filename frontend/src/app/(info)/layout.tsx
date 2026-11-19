import Link from 'next/link';
import type { ReactNode } from 'react';

export default function InformationLayout({ children }: { children: ReactNode }) {
  return <article className="info-page">
    <Link href="/lobby" className="focus-ring">← Voltar ao lobby</Link>
    {children}
    <p className="info-contact"><a href="mailto:xcybermatrixcasino@gmail.com">xcybermatrixcasino@gmail.com</a></p>
  </article>;
}
