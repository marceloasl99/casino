export type GameGroup = 'mesa' | 'instantaneo' | 'slots';

export interface CatalogGame {
  id: 'mines' | 'blackjack' | 'roulette' | 'slots' | 'crash' | 'plinko';
  name: string;
  group: GameGroup;
  description: string;
  detail: string;
  variants: { name: string; href: string }[];
}

export const groups: { id: GameGroup; label: string }[] = [
  { id: 'instantaneo', label: 'Instantâneos' },
  { id: 'mesa', label: 'Mesa' },
  { id: 'slots', label: 'Caça-níqueis' },
];

export const catalog: CatalogGame[] = [
  { id: 'mines', name: 'Mines', group: 'instantaneo', detail: 'Grade 5×5, de 1 a 24 minas',
    description: 'Abra casas seguras e retire o saldo da rodada antes de encontrar uma mina.', variants: [
      { name: 'Matrix Mines (ICE Breaker)', href: '/games/mines/sentinel' },
      { name: 'Sentinel High-Risk Mines', href: '/games/mines/highrisk' },
    ] },
  { id: 'blackjack', name: 'Blackjack', group: 'mesa', detail: 'Sapato de 6 baralhos',
    description: 'Aproxime sua mão de 21 sem ultrapassar esse total.', variants: [
      { name: 'Classic Cyber-21', href: '/games/blackjack/classic' },
      { name: 'Multi-Hand Matrix', href: '/games/blackjack/multihand' },
      { name: "Neo's Surrender", href: '/games/blackjack/surrender' },
    ] },
  { id: 'roulette', name: 'Roleta', group: 'mesa', detail: 'Europeia, americana e rápida',
    description: 'Escolha números ou grupos e acompanhe a bola na roda.', variants: [
      { name: 'Zion European Roulette', href: '/games/roulette/european' },
      { name: 'Agent American Roulette', href: '/games/roulette/american' },
      { name: 'Trinity Speed Roulette', href: '/games/roulette/speed' },
    ] },
  { id: 'slots', name: 'Caça-níqueis', group: 'slots', detail: 'Jackpot progressivo em todas as máquinas',
    description: 'Gire os rolos e consulte as combinações da máquina.', variants: [
      { name: 'Red Pill / Blue Pill', href: '/games/slots/red_pill' },
      { name: 'Matrix Code Stream', href: '/games/slots/matrix_code' },
      { name: 'The Oracle', href: '/games/slots/oracle' },
      { name: 'Morpheus MegaWays', href: '/games/slots/morpheus' },
      { name: 'Cyber Fruits', href: '/games/slots/cyber_fruits' },
      { name: 'Neon Vault', href: '/games/slots/neon_vault' },
    ] },
  { id: 'crash', name: 'Crash', group: 'instantaneo', detail: 'Retirada manual ou automática',
    description: 'Retire a aposta enquanto o multiplicador está subindo.', variants: [
      { name: 'Bullet Time Crash', href: '/games/crash/bullet_time' },
    ] },
  { id: 'plinko', name: 'Plinko', group: 'instantaneo', detail: 'Fileiras e risco ajustáveis',
    description: 'Escolha o risco e lance a peça em direção à faixa de multiplicadores.', variants: [
      { name: 'Katakana Plinko (Cascade)', href: '/games/plinko/12_medium' },
    ] },
];

const number = (value: number) => value.toLocaleString('pt-BR');

/** Regra de pagamento ativa no servidor, em uma frase curta. Vazio enquanto o servidor não respondeu. */
export function payoutFact(id: string, odds: Record<string, number>): string {
  const value = odds[id];
  if (value === undefined) return '';
  if (id === 'mines') return `Retorno teórico de ${number(value)}%`;
  if (id === 'roulette') return `Número pleno devolve ${number(value)}×`;
  if (id === 'blackjack') return `Blackjack natural devolve ${number(value)}×`;
  if (id === 'crash') return `Multiplicador de até ${number(value)}×`;
  return value === 100 ? 'Tabela de prêmios integral' : `Tabela de prêmios a ${number(value)}%`;
}

const labels: Record<string, string> = {
  MINES: 'Mines', BLACKJACK: 'Blackjack', ROULETTE: 'Roleta', SLOTS: 'Caça-níqueis', CRASH: 'Crash', PLINKO: 'Plinko',
};
export function gameLabel(gameType: string) {
  return labels[gameType.toUpperCase()] ?? gameType;
}
export function gameHref(gameType: string) {
  return catalog.find((game) => game.id === gameType.toLowerCase())?.variants[0].href ?? '/lobby';
}
