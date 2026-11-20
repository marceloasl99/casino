import type { HouseBank, Prisma } from '@prisma/client';
import prisma from '../../utils/db';
import { JackpotService, JACKPOT_PLAYER_SHARE_PERCENT, BASE_JACKPOT_CENTS } from '../games/slots/jackpot.service';

/**
 * Banca do cassino (saldo REAL).
 *
 * Três regras, nesta ordem:
 * 1. Todo prêmio sai do saldo de prêmios (`prizePool`). Não há outra fonte.
 * 2. Uma aposta só é aceita se o maior prêmio que ela pode gerar couber no saldo livre
 *    (`prizePool - reserved`). O valor fica reservado enquanto a rodada está aberta.
 * 3. O lucro novo dos jogos (o que passa da maior marca já atingida) é repartido: `retainPercent`
 *    fica retido para o cassino e o resto volta para o saldo de prêmios.
 *
 * Nada aqui decide o resultado de um sorteio. A banca só diz se uma aposta pode ser aceita
 * e até quanto uma rodada pode pagar.
 */

type Tx = Prisma.TransactionClient;

/** Aposta recusada porque o prêmio máximo dela não cabe no saldo de prêmios livre. */
export class BankLimitError extends Error {
  status = 409;
  code = 'BANK_LIMIT';
  constructor(message: string, public maxBetCents: number | null = null) {
    super(message);
  }
}

const CENTS_PER_XNO_NUM = 100_000;

const money = (cents: bigint | number) =>
  (Number(cents) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const toXnoString = (cents: bigint | number) => (Number(cents) / CENTS_PER_XNO_NUM).toFixed(4);

const clampPercent = (value: unknown, min: number, max: number) => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`Informe um percentual inteiro entre ${min} e ${max}.`);
  return n;
};

function positiveCents(value: unknown): bigint {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > 1e13) throw new Error('Informe um valor em MXC maior que zero.');
  return BigInt(Math.round(n * 100));
}

export class BankService {
  /** Trava a linha da banca até o fim da transação. Cria a banca na primeira vez. */
  static async lock(tx: Tx): Promise<HouseBank> {
    await tx.$queryRaw`SELECT "id" FROM "HouseBank" WHERE "id" = 1 FOR UPDATE`;
    return (await tx.houseBank.findUnique({ where: { id: 1 } })) ?? this.create(tx);
  }

  /**
   * Abre a banca a partir do que o cassino já arrecadou em saldo REAL: apostas menos prêmios,
   * segundo o livro-razão. Desse valor sai primeiro o pote do jackpot, que já é uma promessa de prêmio:
   * entra só o que veio de contribuições dos giros (a semente antiga nunca foi paga por ninguém).
   * O restante é repartido pela regra de retenção.
   */
  private static async create(tx: Tx): Promise<HouseBank> {
    const sums = await tx.creditLedger.groupBy({
      by: ['eventType'],
      where: { mode: 'REAL', eventType: { in: ['GAME_STAKE', 'GAME_RESULT'] } },
      _sum: { amountDelta: true },
    });
    const sum = (type: string) => sums.find((row) => row.eventType === type)?._sum.amountDelta ?? 0n;
    const staked = -sum('GAME_STAKE');
    const paid = sum('GAME_RESULT');
    const collected = staked - paid > 0n ? staked - paid : 0n;
    const contributed = BigInt(Math.max(0, Math.round(await JackpotService.getPot('REAL')) - BASE_JACKPOT_CENTS));
    const jackpotPot = contributed < collected ? contributed : collected;
    const result = collected - jackpotPot;
    const retained = (result * 40n) / 100n;
    const bank = await tx.houseBank.create({
      data: {
        id: 1, prizePool: result - retained, retained, jackpotPot, gameResult: result, peakResult: result,
        totalStaked: staked, totalPaid: paid,
      },
    });
    await tx.bankEntry.create({
      data: {
        kind: 'INIT', amount: result, poolAfter: bank.prizePool, retainedAfter: bank.retained, actor: 'sistema',
        note: `Banca aberta com o resultado acumulado dos jogos em saldo real: apostado ${money(staked)}, pago ${money(paid)}, pote do jackpot ${money(jackpotPot)}.`,
      },
    });
    return bank;
  }

  /** Garante que a banca existe e alinha o pote do jackpot REAL exibido com o valor guardado no banco. */
  static async init() {
    const bank = await prisma.$transaction((tx) => this.lock(tx));
    await JackpotService.setPot('REAL', Number(bank.jackpotPot), false);
    return bank;
  }

  /** Quanto uma única rodada pode comprometer agora. `own` é o que a própria rodada já tem reservado. */
  static roundLimit(bank: HouseBank, own = 0n): bigint {
    const free = bank.prizePool - (bank.reserved - own);
    return free > 0n ? (free * BigInt(bank.maxRoundPercent)) / 100n : 0n;
  }

  /** Limite por rodada neste instante, com a banca travada pela transação. */
  static async limit(tx: Tx, sessionId?: string): Promise<bigint> {
    const bank = await this.lock(tx);
    const own = sessionId ? (await tx.gameSession.findUnique({ where: { id: sessionId }, select: { bankReserve: true } }))?.bankReserve ?? 0n : 0n;
    return this.roundLimit(bank, own);
  }

  /** Mensagem para o jogador. Não expõe o saldo da banca: só o limite de aposta que resulta dele. */
  static limitError(limit: bigint, exposurePerStake?: number, subject = 'Aposta'): BankLimitError {
    const maxBet = exposurePerStake && exposurePerStake > 0 ? Math.floor(Number(limit) / exposurePerStake) : null;
    if (maxBet !== null && maxBet >= 10) {
      return new BankLimitError(`${subject} acima do limite desta mesa no momento. Máximo agora: ${money(maxBet)} MXC.`, maxBet);
    }
    return new BankLimitError('Esta mesa está sem limite para apostas com saldo real no momento. Tente mais tarde ou jogue no modo demonstração.', maxBet);
  }

  /**
   * Reserva no saldo de prêmios o quanto a rodada pode custar à banca (`total` = maior prêmio possível
   * menos o que o jogador apostou). Chamar de novo com um total maior amplia a reserva (dobrar, dividir,
   * abrir mais uma casa). Sem saldo livre suficiente, lança `BankLimitError` e nada é alterado.
   */
  static async reserve(tx: Tx, sessionId: string, total: bigint, exposurePerStake?: number, subject?: string): Promise<void> {
    const bank = await this.lock(tx);
    const session = await tx.gameSession.findUniqueOrThrow({ where: { id: sessionId }, select: { bankReserve: true } });
    const own = session.bankReserve;
    if (total <= own) return;
    const limit = this.roundLimit(bank, own);
    if (total > limit) throw this.limitError(limit, exposurePerStake, subject);
    await tx.houseBank.update({ where: { id: 1 }, data: { reserved: { increment: total - own } } });
    await tx.gameSession.update({ where: { id: sessionId }, data: { bankReserve: total } });
  }

  /**
   * Fecha a rodada: libera a reserva e lança o resultado (aposta − prêmio) na banca.
   * `payout` é o prêmio comum da rodada. Em giro pago de caça-níqueis, `jackpot` informa a contribuição
   * que vai para o pote e se o giro acertou o jackpot; o prêmio do jackpot sai do pote, não do saldo de prêmios.
   */
  static async settle(
    tx: Tx,
    sessionId: string,
    stake: bigint,
    payout: bigint,
    jackpot?: { contribution: bigint; hit: boolean },
  ): Promise<{ jackpotPrize: bigint; potBefore: bigint; jackpotPot: bigint }> {
    const bank = await this.lock(tx);
    const session = await tx.gameSession.findUniqueOrThrow({ where: { id: sessionId }, select: { bankReserve: true } });

    let pot = bank.jackpotPot + (jackpot?.contribution ?? 0n);
    const potBefore = pot;
    let jackpotPrize = 0n;
    if (jackpot?.hit) {
      // O que não vai para o vencedor fica no pote e é o ponto de partida do próximo prêmio.
      jackpotPrize = (pot * BigInt(JACKPOT_PLAYER_SHARE_PERCENT)) / 100n;
      pot -= jackpotPrize;
    }

    const net = stake - payout - (jackpot?.contribution ?? 0n);
    let { prizePool, retained, peakResult } = bank;
    const gameResult = bank.gameResult + net;
    let shortfall = 0n;

    if (net >= 0n) {
      // Primeiro devolve ao saldo de prêmios o que ele pagou desde a última marca; só o que passar dela é lucro novo.
      const drawdown = peakResult - bank.gameResult;
      const recovered = net < drawdown ? net : drawdown;
      const fresh = net - recovered;
      const kept = (fresh * BigInt(bank.retainPercent)) / 100n;
      prizePool += recovered + fresh - kept;
      retained += kept;
      peakResult += fresh;
    } else {
      const loss = -net;
      const fromPool = loss < prizePool ? loss : prizePool > 0n ? prizePool : 0n;
      prizePool -= fromPool;
      shortfall = loss - fromPool;
      if (shortfall > 0n) {
        // Não deveria acontecer: toda rodada reserva o prêmio máximo antes. Se acontecer, o prêmio é pago
        // com o lucro retido e a ocorrência fica registrada para a gestão.
        const fromRetained = shortfall < retained ? shortfall : retained;
        retained -= fromRetained;
        prizePool -= shortfall - fromRetained;
      }
    }

    const reserved = bank.reserved - session.bankReserve;
    await tx.houseBank.update({
      where: { id: 1 },
      data: {
        prizePool, retained, peakResult, gameResult, jackpotPot: pot,
        reserved: reserved > 0n ? reserved : 0n,
        totalStaked: { increment: stake },
        totalPaid: { increment: payout + jackpotPrize },
      },
    });
    if (session.bankReserve !== 0n) await tx.gameSession.update({ where: { id: sessionId }, data: { bankReserve: 0n } });
    if (shortfall > 0n) {
      console.error(`[BANCA] Prêmio acima da reserva na rodada ${sessionId}: faltaram ${money(shortfall)} MXC no saldo de prêmios.`);
      await tx.bankEntry.create({
        data: {
          kind: 'SHORTFALL', amount: shortfall, poolAfter: prizePool, retainedAfter: retained, actor: 'sistema',
          note: `Rodada ${sessionId}: o prêmio passou da reserva. A diferença saiu do lucro retido.`,
        },
      });
    }
    return { jackpotPrize, potBefore, jackpotPot: pot };
  }

  /** Solta a reserva de uma rodada que não vai pagar nem cobrar nada (cancelada ou devolvida). */
  static async release(tx: Tx, sessionId: string): Promise<void> {
    await this.settle(tx, sessionId, 0n, 0n);
  }

  /** Recalcula `reserved` a partir das rodadas abertas. Usado ao iniciar o backend. */
  static async reconcile() {
    await prisma.$transaction(async (tx) => {
      await this.lock(tx);
      await tx.gameSession.updateMany({ where: { status: { not: 'ACTIVE' }, bankReserve: { not: 0n } }, data: { bankReserve: 0n } });
      const open = await tx.gameSession.aggregate({ where: { status: 'ACTIVE', mode: 'REAL' }, _sum: { bankReserve: true } });
      await tx.houseBank.update({ where: { id: 1 }, data: { reserved: open._sum.bankReserve ?? 0n } });
    });
  }

  // ── Gestão (só administradores) ───────────────────────────────────────────

  static async summary() {
    const bank = await prisma.$transaction((tx) => this.lock(tx));
    const [openRounds, entries, walletTotals] = await Promise.all([
      prisma.gameSession.count({ where: { status: 'ACTIVE', mode: 'REAL', bankReserve: { gt: 0n } } }),
      prisma.bankEntry.findMany({ orderBy: { createdAt: 'desc' }, take: 30 }),
      prisma.wallet.aggregate({ _sum: { realBalance: true, demoBalance: true } }),
    ]);
    const free = bank.prizePool - bank.reserved;
    const freeClamped = free > 0n ? free : 0n;
    const roundLimit = this.roundLimit(bank);
    const collected = bank.prizePool + bank.retained;
    const playersReal = walletTotals._sum.realBalance ?? 0n;
    const playersDemo = walletTotals._sum.demoBalance ?? 0n;
    return {
      prizePoolCents: Number(bank.prizePool),
      prizePoolXno: toXnoString(bank.prizePool),
      reservedCents: Number(bank.reserved),
      reservedXno: toXnoString(bank.reserved),
      freeCents: Number(freeClamped),
      freeXno: toXnoString(freeClamped),
      roundLimitCents: Number(roundLimit),
      roundLimitXno: toXnoString(roundLimit),
      retainedCents: Number(bank.retained),
      retainedXno: toXnoString(bank.retained),
      jackpotPotCents: Number(bank.jackpotPot),
      jackpotPotXno: toXnoString(bank.jackpotPot),
      // Tudo o que o cassino tem em caixa por causa dos jogos: prêmios + retido.
      collectedCents: Number(collected),
      collectedXno: toXnoString(collected),
      playersRealBalanceCents: Number(playersReal),
      playersRealBalanceXno: toXnoString(playersReal),
      playersDemoBalanceCents: Number(playersDemo),
      gameResultCents: Number(bank.gameResult),
      peakResultCents: Number(bank.peakResult),
      totalStakedCents: Number(bank.totalStaked),
      totalPaidCents: Number(bank.totalPaid),
      retainPercent: bank.retainPercent,
      maxRoundPercent: bank.maxRoundPercent,
      openRounds,
      startedAt: bank.startedAt,
      entries: entries.map((entry) => ({
        id: entry.id, kind: entry.kind, amountCents: Number(entry.amount), poolAfterCents: Number(entry.poolAfter),
        retainedAfterCents: Number(entry.retainedAfter), actor: entry.actor, note: entry.note, createdAt: entry.createdAt,
      })),
    };
  }

  /** Aplica um movimento da gestão com a banca travada e registra o lançamento. */
  private static async move(
    kind: string,
    actor: string,
    note: string | undefined,
    change: (bank: HouseBank) => { prizePool?: bigint; retained?: bigint; amount: bigint; data?: Prisma.HouseBankUpdateInput },
  ) {
    await prisma.$transaction(async (tx) => {
      const bank = await this.lock(tx);
      const next = change(bank);
      const prizePool = next.prizePool ?? bank.prizePool;
      const retained = next.retained ?? bank.retained;
      await tx.houseBank.update({ where: { id: 1 }, data: { prizePool, retained, ...next.data } });
      await tx.bankEntry.create({
        data: { kind, amount: next.amount, poolAfter: prizePool, retainedAfter: retained, actor, note: note?.trim().slice(0, 300) || null },
      });
    });
    return this.summary();
  }

  /** Aporte: o cassino coloca dinheiro no saldo de prêmios. */
  static allocate(amountMxc: unknown, actor: string, note?: string) {
    const amount = positiveCents(amountMxc);
    return this.move('ALLOCATE', actor, note, (bank) => ({ prizePool: bank.prizePool + amount, amount }));
  }

  /** Define o saldo de prêmios para uma base inicial informada em XNO (1 XNO = 1.000 MXC). */
  static setBaseXno(amountXno: unknown, actor: string, note?: string) {
    const n = Number(amountXno);
    if (!Number.isFinite(n) || n <= 0 || n > 1e8) {
      throw new Error('Informe uma quantidade em XNO maior que zero.');
    }
    const targetPool = BigInt(Math.round(n * CENTS_PER_XNO_NUM));
    const xnoLabel = n.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 6 });
    const resolvedNote = note?.trim() || `Base inicial definida em ${xnoLabel} XNO (${money(targetPool)} MXC).`;
    return this.move('ALLOCATE', actor, resolvedNote, (bank) => {
      if (targetPool < bank.reserved) {
        throw new Error(`A base precisa cobrir o saldo já reservado em rodadas abertas (${money(bank.reserved)} MXC).`);
      }
      return { prizePool: targetPool, amount: targetPool - bank.prizePool };
    });
  }

  /** Retirada do saldo de prêmios: só do que está livre, nunca do que rodadas abertas reservaram. */
  static withdrawPool(amountMxc: unknown, actor: string, note?: string) {
    const amount = positiveCents(amountMxc);
    return this.move('WITHDRAW_POOL', actor, note, (bank) => {
      if (amount > bank.prizePool - bank.reserved) throw new Error(`Só é possível retirar o saldo livre: ${money(bank.prizePool - bank.reserved)} MXC.`);
      return { prizePool: bank.prizePool - amount, amount };
    });
  }

  /** Passa lucro retido para o saldo de prêmios. */
  static retainedToPool(amountMxc: unknown, actor: string, note?: string) {
    const amount = positiveCents(amountMxc);
    return this.move('RETAINED_TO_POOL', actor, note, (bank) => {
      if (amount > bank.retained) throw new Error(`O lucro retido é de ${money(bank.retained)} MXC.`);
      return { prizePool: bank.prizePool + amount, retained: bank.retained - amount, amount };
    });
  }

  /** Retirada do lucro retido (o cassino saca o lucro). */
  static withdrawRetained(amountMxc: unknown, actor: string, note?: string) {
    const amount = positiveCents(amountMxc);
    return this.move('WITHDRAW_RETAINED', actor, note, (bank) => {
      if (amount > bank.retained) throw new Error(`O lucro retido é de ${money(bank.retained)} MXC.`);
      return { retained: bank.retained - amount, amount };
    });
  }

  /** Muda a retenção do lucro e o limite por rodada. Vale para o lucro e as apostas daqui em diante. */
  static configure(input: { retainPercent?: unknown; maxRoundPercent?: unknown }, actor: string) {
    const retainPercent = input.retainPercent === undefined ? undefined : clampPercent(input.retainPercent, 0, 100);
    const maxRoundPercent = input.maxRoundPercent === undefined ? undefined : clampPercent(input.maxRoundPercent, 1, 100);
    return this.move('CONFIG', actor, undefined, (bank) => ({
      amount: 0n,
      data: { retainPercent: retainPercent ?? bank.retainPercent, maxRoundPercent: maxRoundPercent ?? bank.maxRoundPercent },
    })).then(async (summary) => {
      const last = await prisma.bankEntry.findFirst({ where: { kind: 'CONFIG' }, orderBy: { createdAt: 'desc' } });
      if (last) await prisma.bankEntry.update({ where: { id: last.id }, data: { note: `Retenção do lucro: ${summary.retainPercent}%. Limite por rodada: ${summary.maxRoundPercent}% do saldo livre.` } });
      return this.summary();
    });
  }
}
