import Link from 'next/link';
import type { Metadata, Viewport } from 'next';
import './globals.css';
import Navbar from '../components/ui/Navbar';
import MobileBottomNav from '../components/ui/MobileBottomNav';
import MatrixRainBackground from '../components/matrix/MatrixRainBackground';
import CRTCanvasShader from '../components/matrix/CRTCanvasShader';
import AppBootstrap from '../components/ui/AppBootstrap';
import ToastContainer from '../components/ui/ToastContainer';
import LeftRail from '../components/shell/LeftRail';
import RightRail from '../components/shell/RightRail';
import QuickSearch from '../components/shell/QuickSearch';
import EmailBanner from '../components/ui/EmailBanner';

// SITE_URL (lido no build) define o endereço público usado nos links de compartilhamento.
export const metadata: Metadata = {
  metadataBase: new URL(process.env.SITE_URL || 'http://localhost:3000'),
  title: { default: 'xCyber MatriX Casino', template: '%s · xCyber MatriX Casino' },
  description: 'Cassino cripto com Nano (XNO): seis jogos, 16 mesas e sorteios que você mesmo confere.',
  applicationName: 'xCyber MatriX Casino',
  openGraph: { type: 'website', locale: 'pt_BR', siteName: 'xCyber MatriX Casino' },
  appleWebApp: { capable: true, title: 'MatriX Casino', statusBarStyle: 'black-translucent' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#030605',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="pt-BR" className="dark">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600;700;800&family=Orbitron:wght@700;900&family=Space+Grotesk:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="bg-[#030605] text-[#F2F7F4] min-h-screen selection:bg-[#00FF41] selection:text-black">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-[#00FF41] focus:text-black focus:font-bold focus:text-sm"
        >
          Ir para o conteúdo principal
        </a>
        <MatrixRainBackground />
        <CRTCanvasShader />
        <AppBootstrap />
        <ToastContainer />
        <QuickSearch />
        <div className="relative min-h-screen flex flex-col">
          <Navbar />
          <div className="app-shell">
            <LeftRail />
            <main id="main-content" className="app-main">
              <EmailBanner />
              {children}
            </main>
            <RightRail />
          </div>
          <footer className="site-footer">
            <span translate="no">xCyber MatriX Casino 6.0</span>
            <span>Jogue com responsabilidade. Proibido para menores de 18 anos.</span>
            <nav aria-label="Informações e atendimento"><Link href="/ranking">Ranking</Link><Link href="/lgpd">LGPD</Link><Link href="/disclaimer">Aviso de risco</Link><Link href="/suporte">Suporte</Link></nav>
          </footer>
          <MobileBottomNav />
        </div>
      </body>
    </html>
  );
}
