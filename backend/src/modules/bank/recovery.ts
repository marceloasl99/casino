import { Prisma } from '@prisma/client';
import prisma from '../../utils/db';
import { WalletService } from '../wallet/wallet.service';
import { MinesEngine, type MinesState } from '../games/mines/mines.engine';
import { isBlackjackSessionLive } from '../games/blackjack/blackjack.router';
import { BankService } from './bank.service';

const INTERRUPTED_AFTER_MS = 2 * 60_000;
const STALE_MINES_AFTER_MS = 24 * 3600_000;

/**
 * Rodadas que ficaram abertas porque o backend parou no meio (Plinko, roleta e caça-níqueis fecham na
 * própria requisição; as mãos de blackjack vivem na memória do processo). O jogador recebe de volta o que
 * apostou e a reserva na banca é solta. Não mexe em rodadas com menos de dois minutos nem em mãos de
 * blackjack que este processo ainda tem em andamento.
 */
export async function refundInterruptedRounds(): Promise<number> {
  const open = await prisma.gameSession.findMany({
    where: {
      status: 'ACTIVE',
      gameType: { in: ['PLINKO', 'ROULETTE', 'SLOTS', 'BLACKJACK'] },
      createdAt: { lt: new Date(Date.now() - INTERRUPTED_AFTER_MS) },
      // Rodada com resultado gravado já foi paga: nunca entra na devolução.
      rounds: { none: {} },
    },
    select: { id: true, userId: true, mode: true, gameType: true },
    take: 200,
  });
  let refunded = 0;
  for (const session of open) {
    if (session.gameType === 'BLACKJACK' && isBlackjackSessionLive(session.id)) continue;
    try {
      await prisma.$transaction(async (tx) => {
        await WalletService.lockWallet(tx, session.userId);
        const current = await tx.gameSession.findUnique({ where: { id: session.id }, select: { status: true } });
        if (current?.status !== 'ACTIVE') return;
        const sums = await tx.creditLedger.groupBy({
          by: ['eventType'], where: { gameSessionId: session.id, eventType: { in: ['GAME_STAKE', 'GAME_RESULT'] } }, _sum: { amountDelta: true },
        });
        const sum = (type: string) => sums.find((row) => row.eventType === type)?._sum.amountDelta ?? 0n;
        const staked = -sum('GAME_STAKE');
        const credited = sum('GAME_RESULT');
        const refund = staked > credited ? staked - credited : 0n;
        const mode = session.mode === 'REAL' ? 'REAL' : 'DEMO';
        if (mode === 'REAL') await BankService.settle(tx, session.id, staked, credited + refund);
        if (refund > 0n) await WalletService.creditWin(tx, session.userId, mode, refund, session.id);
        await tx.gameSession.update({ where: { id: session.id }, data: { status: 'CANCELLED' } });
        refunded++;
        console.warn(`[BANCA] Rodada interrompida ${session.id} (${session.gameType}, ${mode}): aposta de ${Number(refund) / 100} MXC devolvida.`);
      });
    } catch (error: any) {
      console.error(`[BANCA] Falha ao devolver a rodada interrompida ${session.id}:`, error?.message);
    }
  }
  return refunded;
}

/**
 * Rodadas de Mines com saldo real abertas há mais de um dia seguram reserva na banca à toa.
 * Com pelo menos uma casa aberta, a rodada é retirada pelo valor acumulado; sem nenhuma, a aposta volta.
 */
export async function settleStaleMines(): Promise<number> {
  const stale = await prisma.gameSession.findMany({
    where: {
      status: 'ACTIVE', gameType: 'MINES', mode: 'REAL', state: { not: Prisma.DbNull },
      createdAt: { lt: new Date(Date.now() - STALE_MINES_AFTER_MS) },
    },
    select: { id: true, userId: true },
    take: 100,
  });
  let settled = 0;
  for (const session of stale) {
    try {
      await prisma.$transaction(async (tx) => {
        await WalletService.lockWallet(tx, session.userId);
        const current = await tx.gameSession.findUnique({ where: { id: session.id } });
        const state = current?.state as unknown as MinesState | null;
        if (!current || current.status !== 'ACTIVE' || !state || state.isGameOver) return;
        if (state.revealedTiles.length >= 1) {
          MinesEngine.cashout(state);
        } else {
          state.status = 'CASHED_OUT';
          state.isGameOver = true;
          state.payoutCents = state.betCents;
        }
        await BankService.settle(tx, session.id, BigInt(state.betCents), BigInt(state.payoutCents));
        await WalletService.creditWin(tx, session.userId, 'REAL', BigInt(state.payoutCents), session.id);
        await tx.gameRound.create({
          data: {
            sessionId: session.id, roundData: JSON.parse(JSON.stringify({ ...state, closedByTimeout: true })),
            betAmount: BigInt(state.betCents), winAmount: BigInt(state.payoutCents),
            serverSeed: state.serverSeed, clientSeed: state.clientSeed,
          },
        });
        await tx.gameSession.update({ where: { id: session.id }, data: { status: 'COMPLETED', state: JSON.parse(JSON.stringify(state)) } });
        settled++;
      });
    } catch (error: any) {
      console.error(`[BANCA] Falha ao fechar a rodada de Mines parada ${session.id}:`, error?.message);
    }
  }
  return settled;
}

/** Ao iniciar: abre a banca, devolve rodadas interrompidas e confere a soma das reservas. Depois, de 10 em 10 minutos. */
export async function startBankHousekeeping() {
  const sweep = async () => {
    await refundInterruptedRounds();
    await settleStaleMines();
  };
  try {
    const bank = await BankService.init();
    await sweep();
    await BankService.reconcile();
    console.log(`[BANCA] Saldo de prêmios: ${(Number(bank.prizePool) / 100).toFixed(2)} MXC | retido: ${(Number(bank.retained) / 100).toFixed(2)} MXC | retenção do lucro: ${bank.retainPercent}%`);
  } catch (error: any) {
    console.error('[BANCA] Falha ao iniciar a banca:', error?.message);
  }
  setInterval(() => { sweep().catch((error) => console.error('[BANCA] Falha na limpeza periódica:', error?.message)); }, 10 * 60_000).unref();
}
