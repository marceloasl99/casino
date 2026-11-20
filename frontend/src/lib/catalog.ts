export type GameGroup = 'mesa' | 'instantaneo' | 'slots';
export type GameId = 'mines' | 'blackjack' | 'roulette' | 'slots' | 'crash' | 'plinko';

export interface CatalogTable {
  /** Identificador na URL: /games/<jogo>/<id> */
  id: string;
  game: GameId;
  name: string;
  href: string;
  /** Capa sem extensão: `${art}.webp` (1200×900) e `${art}-sm.webp` (600×450). */
  art: string;
  /** O que distingue esta mesa das outras do mesmo jogo. */
  blurb: string;
}

export interface CatalogGame {
  id: GameId;
  name: string;
  group: GameGroup;
  /** Cor de destaque do jogo, a mesma usada na tela da mesa. */
  accent: string;
  description: string;
  detail: string;
  variants: CatalogTable[];
}

export const groups: { id: GameGroup; label: string }[] = [
  { id: 'instantaneo', label: 'Instantâneos' },
  { id: 'mesa', label: 'Mesa' },
  { id: 'slots', label: 'Caça-níqueis' },
];

function game(
  id: GameId, name: string, group: GameGroup, accent: string, description: string, detail: string,
  tables: [id: string, name: string, blurb: string][],
): CatalogGame {
  return {
    id, name, group, accent, description, detail,
    variants: tables.map(([table, tableName, blurb]) => ({
      id: table, game: id, name: tableName, blurb,
      href: `/games/${id}/${table}`,
      art: `/matrix/tables/${id}-${table}`,
    })),
  };
}

export const catalog: CatalogGame[] = [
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

export const tables: CatalogTable[] = catalog.flatMap((item) => item.variants);
const byHref = new Map(tables.map((table) => [table.href, table]));
const byGame = new Map(catalog.map((item) => [item.id as string, item]));

export function tableByHref(href: string) {
  return byHref.get(href);
}
export function gameById(id: string) {
  return byGame.get(id);
}
/** Mesa de uma URL de jogo. Variantes livres do Plinko (ex.: 16_high) caem na mesa única do jogo. */
export function tableFor(gameId: string, variant: string) {
  const found = byGame.get(gameId);
  return found?.variants.find((table) => table.id === variant) ?? (found?.variants.length === 1 ? found.variants[0] : undefined);
}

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
  return byGame.get(gameType.toLowerCase())?.variants[0].href ?? '/lobby';
}
