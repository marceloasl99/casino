import { DEFAULT_LOCALE, type Locale } from './i18n/types';

export type GameGroup = 'mesa' | 'instantaneo' | 'slots';
export type GameId = 'mines' | 'blackjack' | 'roulette' | 'slots' | 'crash' | 'plinko';

export interface CatalogTable {
  id: string;
  game: GameId;
  name: string;
  href: string;
  art: string;
  blurb: string;
}

export interface CatalogGame {
  id: GameId;
  name: string;
  group: GameGroup;
  accent: string;
  description: string;
  detail: string;
  variants: CatalogTable[];
}

export function getGroups(locale: Locale = DEFAULT_LOCALE): { id: GameGroup; label: string }[] {
  return locale === 'pt-BR'
    ? [
        { id: 'instantaneo', label: 'Instantâneos' },
        { id: 'mesa', label: 'Mesa' },
        { id: 'slots', label: 'Caça-níqueis' },
      ]
    : [
        { id: 'instantaneo', label: 'Instant' },
        { id: 'mesa', label: 'Table' },
        { id: 'slots', label: 'Slots' },
      ];
}

function game(
  id: GameId,
  name: string,
  group: GameGroup,
  accent: string,
  description: string,
  detail: string,
  tablesList: [id: string, name: string, blurb: string][]
): CatalogGame {
  return {
    id,
    name,
    group,
    accent,
    description,
    detail,
    variants: tablesList.map(([table, tableName, blurb]) => ({
      id: table,
      game: id,
      name: tableName,
      blurb,
      href: `/games/${id}/${table}`,
      art: `/matrix/tables/${id}-${table}`,
    })),
  };
}

const CATALOG_EN: CatalogGame[] = [
  game('mines', 'Mines', 'instantaneo', '#67ff93',
    'Open safe tiles and cash out before uncovering a mine.', '5×5 grid, 1 to 24 mines', [
      ['sentinel', 'Matrix Mines', 'Starts with 3 mines'],
      ['highrisk', 'Sentinel High-Risk', 'Starts with 10 mines'],
    ]),
  game('blackjack', 'Blackjack', 'mesa', '#84ffa9',
    'Get closer to 21 than the dealer without going over.', '6-deck shoe', [
      ['classic', 'Classic Cyber-21', 'Single hand vs dealer'],
      ['multihand', 'Multi-Hand Matrix', 'Up to 3 hands per round'],
      ['surrender', "Neo's Surrender", 'Surrender and recover half'],
    ]),
  game('roulette', 'Roulette', 'mesa', '#ffc871',
    'Pick numbers or outside groups and follow the ball on the wheel.', 'European, American & Speed', [
      ['european', 'Zion European', 'Single zero'],
      ['american', 'Agent American', 'Zero and double zero'],
      ['speed', 'Trinity Speed', 'Single zero, fast spin'],
    ]),
  game('slots', 'Slots', 'slots', '#dbb0ff',
    'Spin the reels and match symbols across paylines.', 'Progressive jackpot on every machine', [
      ['red_pill', 'Red Pill / Blue Pill', '3 reels, 5 paylines'],
      ['matrix_code', 'Matrix Code Stream', '5 reels, 20 paylines'],
      ['oracle', 'The Oracle', 'Expanding wild & free spins'],
      ['morpheus', 'Morpheus MegaWays', 'Cascades from 1× to 8×'],
      ['cyber_fruits', 'Cyber Fruits', '5 reels, 20 paylines'],
      ['neon_vault', 'Neon Vault', 'Master Key: highest line prize'],
    ]),
  game('crash', 'Crash', 'instantaneo', '#56e8fa',
    'Cash out while the live multiplier climbs.', 'Manual or auto cashout', [
      ['bullet_time', 'Bullet Time Crash', 'Cash out before crash'],
    ]),
  game('plinko', 'Plinko', 'instantaneo', '#ffd074',
    'Set risk and drop the chip down toward multiplier slots.', 'Adjustable rows & risk', [
      ['12_medium', 'Katakana Plinko', '8, 12 or 16 rows'],
    ]),
];

const CATALOG_PT: CatalogGame[] = [
  game('mines', 'Mines', 'instantaneo', '#67ff93',
    'Abra casas seguras e retire o saldo da rodada antes de encontrar uma mina.', 'Grade 5×5, de 1 a 24 minas', [
      ['sentinel', 'Matrix Mines', 'Começa com 3 minas'],
      ['highrisk', 'Sentinel High-Risk', 'Começa com 10 minas'],
    ]),
  game('blackjack', 'Blackjack', 'mesa', '#84ffa9',
    'Aproxime sua mão de 21 sem ultrapassar esse total.', 'Sapato de 6 baralhos', [
      ['classic', 'Classic Cyber-21', 'Uma mão contra a mesa'],
      ['multihand', 'Multi-Hand Matrix', 'Até 3 mãos por rodada'],
      ['surrender', "Neo's Surrender", 'Desista e recupere metade'],
    ]),
  game('roulette', 'Roleta', 'mesa', '#ffc871',
    'Escolha números ou grupos e acompanhe a bola na roda.', 'Europeia, americana e rápida', [
      ['european', 'Zion European', 'Um zero'],
      ['american', 'Agent American', 'Zero e duplo zero'],
      ['speed', 'Trinity Speed', 'Um zero, giro rápido'],
    ]),
  game('slots', 'Caça-níqueis', 'slots', '#dbb0ff',
    'Gire os rolos e consulte as combinações da máquina.', 'Jackpot progressivo em todas as máquinas', [
      ['red_pill', 'Red Pill / Blue Pill', '3 rolos, 5 linhas'],
      ['matrix_code', 'Matrix Code Stream', '5 rolos, 20 linhas'],
      ['oracle', 'The Oracle', 'Curinga expansivo e giros grátis'],
      ['morpheus', 'Morpheus MegaWays', 'Cascatas de 1× a 8×'],
      ['cyber_fruits', 'Cyber Fruits', '5 rolos, 20 linhas'],
      ['neon_vault', 'Neon Vault', 'Chave Mestra: maior prêmio por linha'],
    ]),
  game('crash', 'Crash', 'instantaneo', '#56e8fa',
    'Retire a aposta enquanto o multiplicador está subindo.', 'Retirada manual ou automática', [
      ['bullet_time', 'Bullet Time Crash', 'Retire antes de parar'],
    ]),
  game('plinko', 'Plinko', 'instantaneo', '#ffd074',
    'Escolha o risco e lance a peça em direção à faixa de multiplicadores.', 'Fileiras e risco ajustáveis', [
      ['12_medium', 'Katakana Plinko', '8, 12 ou 16 fileiras'],
    ]),
];

export function getCatalog(locale: Locale = DEFAULT_LOCALE): CatalogGame[] {
  return locale === 'pt-BR' ? CATALOG_PT : CATALOG_EN;
}

export function getTables(locale: Locale = DEFAULT_LOCALE): CatalogTable[] {
  return getCatalog(locale).flatMap((item) => item.variants);
}

export const groups = getGroups(DEFAULT_LOCALE);
export const catalog = CATALOG_EN;
export const tables: CatalogTable[] = CATALOG_EN.flatMap((item) => item.variants);

export function tableByHref(href: string, locale: Locale = DEFAULT_LOCALE) {
  return getTables(locale).find((table) => table.href === href);
}

export function gameById(id: string, locale: Locale = DEFAULT_LOCALE) {
  return getCatalog(locale).find((item) => item.id === id);
}

export function tableFor(gameId: string, variant: string, locale: Locale = DEFAULT_LOCALE) {
  const found = gameById(gameId, locale);
  return found?.variants.find((table) => table.id === variant) ?? (found?.variants.length === 1 ? found.variants[0] : undefined);
}

export function payoutFact(id: string, odds: Record<string, number>, locale: Locale = DEFAULT_LOCALE): string {
  const value = odds[id];
  if (value === undefined) return '';
  const fmt = (n: number) => n.toLocaleString(locale === 'pt-BR' ? 'pt-BR' : 'en-US');
  if (locale === 'pt-BR') {
    if (id === 'mines') return `Retorno teórico de ${fmt(value)}%`;
    if (id === 'roulette') return `Número pleno devolve ${fmt(value)}×`;
    if (id === 'blackjack') return `Blackjack natural devolve ${fmt(value)}×`;
    if (id === 'crash') return `Multiplicador de até ${fmt(value)}×`;
    return value === 100 ? 'Tabela de prêmios integral' : `Tabela de prêmios a ${fmt(value)}%`;
  }
  if (id === 'mines') return `Theoretical return ${fmt(value)}%`;
  if (id === 'roulette') return `Straight-up pays ${fmt(value)}×`;
  if (id === 'blackjack') return `Natural Blackjack pays ${fmt(value)}×`;
  if (id === 'crash') return `Max multiplier ${fmt(value)}×`;
  return value === 100 ? 'Full 100% paytable' : `Paytable scaled to ${fmt(value)}%`;
}

const LABELS_EN: Record<string, string> = {
  MINES: 'Mines', BLACKJACK: 'Blackjack', ROULETTE: 'Roulette', SLOTS: 'Slots', CRASH: 'Crash', PLINKO: 'Plinko',
};
const LABELS_PT: Record<string, string> = {
  MINES: 'Mines', BLACKJACK: 'Blackjack', ROULETTE: 'Roleta', SLOTS: 'Caça-níqueis', CRASH: 'Crash', PLINKO: 'Plinko',
};

export function gameLabel(gameType: string, locale: Locale = DEFAULT_LOCALE) {
  const map = locale === 'pt-BR' ? LABELS_PT : LABELS_EN;
  return map[gameType.toUpperCase()] ?? gameType;
}

export function gameHref(gameType: string) {
  return CATALOG_EN.find((item) => item.id === gameType.toLowerCase())?.variants[0].href ?? '/lobby';
}
