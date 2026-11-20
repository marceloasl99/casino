import crypto from 'node:crypto';
import redis from '../../../utils/redis';
import { getIO } from '../../../utils/socket';

/**
 * Jackpot progressivo dos caça-níqueis.
 *
 * Regras internas da casa (semente, contribuição por giro e divisão do pote) ficam só neste módulo
 * e no painel administrativo. Tudo o que sai para o jogador (API pública, WebSocket e respostas de giro)
 * usa `prizeFor`, que devolve o valor que o vencedor de fato recebe. Assim o número exibido no site
 * é sempre igual ao número creditado.
 */
export const BASE_JACKPOT_CENTS = 100000; // semente do pote
export const JACKPOT_CONTRIBUTION_PERCENT = 2; // parcela de cada giro que entra no pote
export const JACKPOT_CASINO_SHARE_PERCENT = 30; // parcela do pote retida pela casa no acerto
export const JACKPOT_PLAYER_SHARE_PERCENT = 100 - JACKPOT_CASINO_SHARE_PERCENT;
export const JACKPOT_ODDS_DENOMINATOR = 10000; // 1 em 10.000 por giro pago

type Mode = 'REAL' | 'DEMO';

/** O que o público vê: apenas o prêmio em jogo. */
export interface JackpotInfo {
  mode: Mode;
  jackpotCents: number;
  jackpotMxc: number;
  jackpotXno: number;
}

/** Resultado completo de um acerto. `totalPotCents` e `casinoShareCents` são dados internos de auditoria. */
export interface JackpotClaimResult {
  totalPotCents: number;
  playerPrizeCents: number;
  casinoShareCents: number;
  newPotCents: number;
}

const memoryJackpots = new Map<string, number>([
  ['REAL', BASE_JACKPOT_CENTS],
  ['DEMO', BASE_JACKPOT_CENTS],
]);

function getKey(mode: string): string {
  return `jackpot:slots:${mode === 'REAL' ? 'REAL' : 'DEMO'}`;
}

/**
 * Prêmio pago ao vencedor para um pote deste tamanho.
 * O pote de demonstração nunca fica abaixo da semente. O pote REAL é formado só pelas contribuições
 * dos giros (ver `BankService`), então pode ser menor que a semente; por isso não há piso aqui.
 */
export function prizeFor(potCents: number): number {
  const pot = Math.max(Number.isFinite(potCents) ? Math.floor(potCents) : 0, 0);
  return Math.floor((pot * JACKPOT_PLAYER_SHARE_PERCENT) / 100);
}

function publicInfo(mode: Mode, potCents: number): JackpotInfo {
  const jackpotCents = prizeFor(potCents);
  return {
    mode,
    jackpotCents,
    jackpotMxc: parseFloat((jackpotCents / 100).toFixed(2)),
    jackpotXno: parseFloat((jackpotCents / 100000).toFixed(4)),
  };
}

export class JackpotService {
  /** Pote interno acumulado, em centavos. Não exponha este valor ao jogador: use `getPublicInfo`. */
  static async getPot(mode: Mode): Promise<number> {
    const key = getKey(mode);
    if (redis.status === 'ready') {
      try {
        const val = await redis.get(key);
        if (val !== null) {
          const parsed = parseInt(val, 10);
          if (Number.isFinite(parsed) && parsed >= (mode === 'REAL' ? 0 : BASE_JACKPOT_CENTS)) {
            memoryJackpots.set(mode, parsed);
            return parsed;
          }
        }
        // REAL: o valor de verdade fica na banca (PostgreSQL) e é copiado para cá ao iniciar e a cada giro.
        const fallback = mode === 'REAL' ? memoryJackpots.get(mode) ?? 0 : BASE_JACKPOT_CENTS;
        await redis.set(key, fallback.toString());
        memoryJackpots.set(mode, fallback);
        return fallback;
      } catch (err: any) {
        console.warn('[JACKPOT] Redis get error, fallback to memory:', err?.message);
      }
    }
    return memoryJackpots.get(mode) ?? BASE_JACKPOT_CENTS;
  }

  /**
   * Grava o pote exibido (memória e Redis) e avisa os clientes. Para o pote REAL, que vive na banca,
   * é chamado depois de cada giro pago e ao iniciar o backend.
   */
  static async setPot(mode: Mode, potCents: number, broadcast = true): Promise<void> {
    const value = Math.max(0, Math.floor(potCents));
    memoryJackpots.set(mode, value);
    if (redis.status === 'ready') {
      try {
        await redis.set(getKey(mode), value.toString());
      } catch (err: any) {
        console.warn('[JACKPOT] Redis set error:', err?.message);
      }
    }
    if (broadcast) this.broadcastJackpot(mode, value);
  }

  /** Parcela de um giro pago que vai para o pote. */
  static contributionFor(betCents: number): number {
    return betCents > 0 ? Math.max(1, Math.round(betCents * (JACKPOT_CONTRIBUTION_PERCENT / 100))) : 0;
  }

  /** Anuncia um acerto a todos os clientes: o que o vencedor recebeu e o prêmio que fica em jogo. */
  static announceWin(mode: Mode, playerPrizeCents: number, newPotCents: number): void {
    getIO()?.emit('jackpot:won', {
      mode,
      playerPrizeCents,
      playerPrizeMxc: (playerPrizeCents / 100).toFixed(2),
      playerPrizeXno: (playerPrizeCents / 100000).toFixed(3),
      jackpotCents: prizeFor(newPotCents),
      timestamp: new Date().toISOString(),
    });
  }

  /** Prêmio em jogo, como o jogador o vê. */
  static async getPublicInfo(mode: Mode): Promise<JackpotInfo> {
    return publicInfo(mode, await this.getPot(mode));
  }

  /** Soma ao pote a parcela do giro. Devolve o pote interno atualizado. */
  static async contribute(mode: Mode, betCents: number): Promise<{ contributionCents: number; newPotCents: number }> {
    if (betCents <= 0) {
      return { contributionCents: 0, newPotCents: await this.getPot(mode) };
    }

    const contributionCents = Math.max(1, Math.round(betCents * (JACKPOT_CONTRIBUTION_PERCENT / 100)));
    const key = getKey(mode);
    let newPotCents = (memoryJackpots.get(mode) ?? BASE_JACKPOT_CENTS) + contributionCents;

    if (redis.status === 'ready') {
      try {
        // Inicializa com a semente e soma em uma única operação, sem janela entre EXISTS e INCRBY.
        const total = await redis.eval(
          "if redis.call('EXISTS', KEYS[1]) == 0 then redis.call('SET', KEYS[1], ARGV[1]) end return redis.call('INCRBY', KEYS[1], ARGV[2])",
          1, key, BASE_JACKPOT_CENTS.toString(), contributionCents.toString()
        );
        const parsed = Number(total);
        if (Number.isFinite(parsed)) newPotCents = parsed;
      } catch (err: any) {
        console.warn('[JACKPOT] Redis incrby error, fallback to memory:', err?.message);
      }
    }

    memoryJackpots.set(mode, newPotCents);
    this.broadcastJackpot(mode, newPotCents);

    return { contributionCents, newPotCents };
  }

  /**
   * Sorteia o acerto: 1 em 10.000 por giro pago, com `node:crypto`.
   * O gatilho de teste (clientSeed 'FORCE_JACKPOT_TEST') só existe fora de produção e apenas em DEMO.
   */
  static checkJackpotHit(clientSeed?: string, mode?: string): boolean {
    if (clientSeed === 'FORCE_JACKPOT_TEST' && process.env.NODE_ENV !== 'production' && mode === 'DEMO') {
      return true;
    }
    const roll = crypto.randomInt(1, JACKPOT_ODDS_DENOMINATOR + 1);
    return roll === 777;
  }

  /** Paga o acerto: separa o prêmio do jogador e a parcela da casa e reinicia o pote na semente. */
  static async claimJackpot(mode: Mode): Promise<JackpotClaimResult> {
    const key = getKey(mode);
    let totalPotCents = memoryJackpots.get(mode) ?? BASE_JACKPOT_CENTS;

    // Lê e reinicia o pote em uma única operação: dois acertos simultâneos não pagam o mesmo pote.
    if (redis.status === 'ready') {
      try {
        const taken = await redis.eval(
          "local v = tonumber(redis.call('GET', KEYS[1])) or tonumber(ARGV[1]) redis.call('SET', KEYS[1], ARGV[1]) return v",
          1, key, BASE_JACKPOT_CENTS.toString()
        );
        const parsed = Number(taken);
        if (Number.isFinite(parsed)) totalPotCents = parsed;
      } catch (err: any) {
        console.warn('[JACKPOT] Redis claim error, fallback to memory:', err?.message);
      }
    }
    memoryJackpots.set(mode, BASE_JACKPOT_CENTS);

    if (totalPotCents < BASE_JACKPOT_CENTS) {
      totalPotCents = BASE_JACKPOT_CENTS;
    }

    const playerPrizeCents = prizeFor(totalPotCents);
    const casinoShareCents = totalPotCents - playerPrizeCents;

    this.broadcastJackpot(mode, BASE_JACKPOT_CENTS);

    // Anúncio público do acerto: só o prêmio pago e o novo valor em jogo.
    getIO()?.emit('jackpot:won', {
      mode,
      playerPrizeCents,
      playerPrizeMxc: (playerPrizeCents / 100).toFixed(2),
      playerPrizeXno: (playerPrizeCents / 100000).toFixed(3),
      jackpotCents: prizeFor(BASE_JACKPOT_CENTS),
      timestamp: new Date().toISOString(),
    });

    return {
      totalPotCents,
      playerPrizeCents,
      casinoShareCents,
      newPotCents: BASE_JACKPOT_CENTS,
    };
  }

  /** Envia a todos os clientes o prêmio em jogo depois de uma mudança no pote. */
  static broadcastJackpot(mode: Mode, potCents: number): void {
    getIO()?.emit('jackpot:update', publicInfo(mode, potCents));
  }
}
