import React from 'react';
export interface SymbolMeta {
  label: string;
  bg: string;
  iconColor: string;
  tier?: 'JACKPOT' | 'WILD' | 'SCATTER' | 'HIGH' | 'LOW';
  glyphText?: string;
}

export const SYMBOL_METADATA: Record<string, SymbolMeta> = {
  // 1. Red Pill / Blue Pill
  JACKPOT: { label: 'MATRIX 7', bg: 'bg-amber-500/20 border-amber-400', iconColor: 'text-amber-300', tier: 'JACKPOT', glyphText: '7' },
  RED_PILL: { label: 'RED PILL', bg: 'bg-rose-600/20 border-rose-500', iconColor: 'text-rose-400', tier: 'HIGH' },
  BLUE_PILL: { label: 'BLUE PILL', bg: 'bg-blue-600/20 border-blue-400', iconColor: 'text-blue-400', tier: 'HIGH' },
  SUNGLASSES: { label: 'SHADES', bg: 'bg-emerald-950/90 border-emerald-500', iconColor: 'text-emerald-300', tier: 'HIGH' },
  TELEPHONE: { label: 'HARDLINE', bg: 'bg-amber-950/70 border-amber-500/80', iconColor: 'text-amber-300', tier: 'LOW' },
  KATAKANA_CODE: { label: 'CODE', bg: 'bg-[#03160a] border-[#008F11]', iconColor: 'text-[#00FF41]', tier: 'LOW', glyphText: 'ﾊﾐ' },

  // 2. Matrix Code
  NEO_CYPHER: { label: 'THE ONE', bg: 'bg-emerald-500/20 border-[#00FF41]', iconColor: 'text-white', tier: 'JACKPOT' },
  WILD_AGENT: { label: 'SMITH WILD', bg: 'bg-purple-900/45 border-purple-400', iconColor: 'text-purple-300', tier: 'WILD' },
  KATAKANA_NE: { label: 'CODE: NE', bg: 'bg-[#031a0c] border-emerald-500/70', iconColor: 'text-[#00FF41]', tier: 'HIGH', glyphText: 'ネ' },
  KATAKANA_O: { label: 'CODE: O', bg: 'bg-[#031a0c] border-emerald-600/70', iconColor: 'text-emerald-300', tier: 'HIGH', glyphText: 'オ' },
  KATAKANA_SHI: { label: 'CODE: SHI', bg: 'bg-[#021208] border-emerald-700/70', iconColor: 'text-emerald-400', tier: 'LOW', glyphText: 'シ' },
  BINARY_STREAM: { label: '01101', bg: 'bg-black border-[#00471b]', iconColor: 'text-emerald-400', tier: 'LOW' },
  TERMINAL_PROMPT: { label: 'PROMPT', bg: 'bg-black border-zinc-600', iconColor: 'text-gray-200', tier: 'LOW' },

  // 3. The Oracle
  ORACLE_COOKIE: { label: 'WILD COOKIE', bg: 'bg-amber-500/25 border-amber-300', iconColor: 'text-amber-200', tier: 'WILD' },
  GOLDEN_KEY: { label: 'SCATTER KEY', bg: 'bg-yellow-500/25 border-yellow-400', iconColor: 'text-yellow-300', tier: 'SCATTER' },
  BENDING_SPOON: { label: 'SPOON', bg: 'bg-slate-800/80 border-slate-400', iconColor: 'text-slate-200', tier: 'HIGH' },
  VASE_PROPHECY: { label: 'THE VASE', bg: 'bg-cyan-950/80 border-cyan-500', iconColor: 'text-cyan-300', tier: 'HIGH' },
  RED_CANDY: { label: 'RED CANDY', bg: 'bg-rose-950/70 border-rose-500', iconColor: 'text-rose-300', tier: 'LOW' },
  GREEN_DOOR: { label: 'BACKDOOR', bg: 'bg-emerald-950/70 border-emerald-500', iconColor: 'text-emerald-300', tier: 'LOW' },
  KITCHEN_FLAME: { label: 'SPARK', bg: 'bg-orange-950/70 border-orange-500', iconColor: 'text-orange-300', tier: 'LOW' },

  // 4. Morpheus MegaWays
  MORPHEUS_AVATAR: { label: 'MORPHEUS', bg: 'bg-emerald-950 border-[#00FF41]', iconColor: 'text-[#00FF41]', tier: 'JACKPOT' },
  NEBUCHADNEZZAR: { label: 'THE SHIP', bg: 'bg-cyan-950 border-[#00D9FF]', iconColor: 'text-cyan-300', tier: 'HIGH' },
  EMP_CHARGE: { label: 'EMP BLAST', bg: 'bg-indigo-950 border-indigo-400', iconColor: 'text-indigo-300', tier: 'HIGH' },
  BATTERY_POD: { label: 'HUMAN POD', bg: 'bg-rose-950/70 border-rose-500/80', iconColor: 'text-rose-300', tier: 'LOW' },
  OPERATOR_CHAIR: { label: 'JACK CHAIR', bg: 'bg-zinc-900 border-zinc-500', iconColor: 'text-zinc-200', tier: 'LOW' },
  ZION_CORE: { label: 'ZION CORE', bg: 'bg-amber-950/60 border-amber-500', iconColor: 'text-amber-300', tier: 'LOW' },

  // 5. Cyber Fruits
  NEON_SEVEN: { label: 'NEON 7', bg: 'bg-pink-600/20 border-pink-400', iconColor: 'text-pink-300', tier: 'JACKPOT', glyphText: '7' },
  NEON_DIAMOND: { label: 'WILD GEM', bg: 'bg-cyan-500/25 border-[#00D9FF]', iconColor: 'text-cyan-200', tier: 'WILD' },
  NEON_BELL: { label: 'CYBER BELL', bg: 'bg-yellow-600/20 border-yellow-400', iconColor: 'text-yellow-300', tier: 'HIGH' },
  NEON_BAR: { label: 'LASER BAR', bg: 'bg-purple-950 border-purple-400', iconColor: 'text-purple-200', tier: 'HIGH', glyphText: 'BAR' },
  NEON_CHERRY: { label: 'LED CHERRY', bg: 'bg-red-950/80 border-red-500', iconColor: 'text-red-300', tier: 'LOW' },
  NEON_LEMON: { label: 'CITRUS', bg: 'bg-lime-950/70 border-lime-400', iconColor: 'text-lime-300', tier: 'LOW' },

  // 6. Neon Vault
  VAULT_MASTERKEY: { label: 'MASTER KEY', bg: 'bg-amber-500/25 border-amber-300', iconColor: 'text-amber-200', tier: 'JACKPOT' },
  DATA_CORE: { label: 'WILD CORE', bg: 'bg-cyan-500/25 border-[#00D9FF]', iconColor: 'text-cyan-200', tier: 'WILD' },
  ICE_BREAKER: { label: 'ICE BREAKER', bg: 'bg-sky-950 border-sky-400', iconColor: 'text-sky-300', tier: 'HIGH' },
  HEX_FIREWALL: { label: 'FIREWALL', bg: 'bg-rose-950/70 border-rose-400', iconColor: 'text-rose-300', tier: 'HIGH' },
  CREDIT_TOKEN: { label: 'MXC CHIP', bg: 'bg-emerald-950/80 border-[#00FF41]/70', iconColor: 'text-[#00FF41]', tier: 'LOW' },
  CIRCUIT_TRACE: { label: 'BUS TRACE', bg: 'bg-zinc-900 border-zinc-600', iconColor: 'text-gray-300', tier: 'LOW' },
};

export function getSymbolMeta(symbolId: string): SymbolMeta {
  return (
    SYMBOL_METADATA[symbolId] || {
      label: symbolId.replace(/_/g, ' '),
      bg: 'bg-black border-[#00471b]',
      iconColor: 'text-gray-300',
    }
  );
}

// Columns run left to right through the six rows of the photographic symbol sheet.
const spriteIndex: Record<string, number> = {
  JACKPOT: 0, RED_PILL: 1, BLUE_PILL: 2, SUNGLASSES: 3, TELEPHONE: 4,
  NEO_CYPHER: 6, WILD_AGENT: 7, BINARY_STREAM: 11, TERMINAL_PROMPT: 12,
  ORACLE_COOKIE: 13, GOLDEN_KEY: 14, BENDING_SPOON: 15, VASE_PROPHECY: 16,
  RED_CANDY: 17, GREEN_DOOR: 18, KITCHEN_FLAME: 19, MORPHEUS_AVATAR: 20,
  NEBUCHADNEZZAR: 21, EMP_CHARGE: 22, BATTERY_POD: 23, OPERATOR_CHAIR: 24,
  ZION_CORE: 25, NEON_SEVEN: 26, NEON_DIAMOND: 27, NEON_BELL: 28,
  NEON_BAR: 29, NEON_CHERRY: 30, NEON_LEMON: 31, VAULT_MASTERKEY: 32,
  DATA_CORE: 33, ICE_BREAKER: 34, HEX_FIREWALL: 35, CREDIT_TOKEN: 10, CIRCUIT_TRACE: 11,
};

export default function SlotGlyph({ symbolId, size = 'md' }: { symbolId: string; size?: 'sm' | 'md' }) {
  const index = spriteIndex[symbolId];
  if (index === undefined) {
    const meta = getSymbolMeta(symbolId);
    return <span aria-hidden="true" className={`font-display font-bold ${meta.iconColor}`}>{meta.glyphText || '◇'}</span>;
  }
  return <span aria-hidden="true" className={`slot-art slot-art--${size}`}
    style={{ backgroundPosition: `${(index % 6) * 20}% ${Math.floor(index / 6) * 20}%` }} />;
}
