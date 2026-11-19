import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        matrix: {
          obsidian: '#030605',
          surface: '#080E0B',
          elevated: '#0E1713',
          interactive: '#13211B',
          darkest: '#000000',
          dark: '#050807',
          card: '#08100b',
          border: '#00471b',
          green: '#00FF41',
          dimGreen: '#008F11',
          cyan: '#00D9FF',
          amber: '#FFB000',
          gold: '#F5B800',
          crimson: '#FF2A5F',
          magenta: '#FF0055',
        },
      },
      fontFamily: {
        sans: ['Space Grotesk', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['Orbitron', 'Space Grotesk', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        'neon-green': '0 0 12px rgba(0, 255, 65, 0.28), 0 4px 20px rgba(0, 0, 0, 0.5)',
        'neon-green-strong': '0 0 16px rgba(0, 255, 65, 0.55), 0 0 32px rgba(0, 255, 65, 0.22)',
        'neon-cyan': '0 0 12px rgba(0, 217, 255, 0.35), 0 4px 20px rgba(0, 0, 0, 0.45)',
        'neon-amber': '0 0 12px rgba(245, 184, 0, 0.35), 0 4px 20px rgba(0, 0, 0, 0.45)',
        'neon-gold': '0 0 15px rgba(245, 184, 0, 0.45), 0 0 28px rgba(245, 184, 0, 0.2)',
        'neon-red': '0 0 12px rgba(255, 42, 95, 0.45), 0 4px 20px rgba(0, 0, 0, 0.45)',
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
    },
  },
  plugins: [],
};

export default config;
