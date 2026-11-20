import type { MetadataRoute } from 'next';

/** Permite instalar o site como aplicativo no celular e no computador. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'xCyber MatriX Casino',
    short_name: 'MatriX Casino',
    description: 'Cassino cripto com Nano (XNO) e jogos com sorteio verificável.',
    lang: 'pt-BR',
    start_url: '/lobby',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#030605',
    theme_color: '#030605',
    icons: [
      { src: '/brand/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/brand/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/brand/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Carteira', url: '/wallet' },
      { name: 'Histórico', url: '/history' },
      { name: 'Ranking', url: '/ranking' },
    ],
  };
}
