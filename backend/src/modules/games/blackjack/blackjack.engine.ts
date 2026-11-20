import { gameOdds } from '../../../config/gameOdds';
import { getWinRates, rollWinRate, type WinRateKey } from '../../../config/winRates';
import { secureShuffle, generateServerSeed, hashSeed } from '../../../utils/rng';

function blackjackRateKey(variant: BlackjackState['variant']): WinRateKey {
  if (variant === 'multihand') return 'blackjack_multihand';
  if (variant === 'surrender') return 'blackjack_surrender';
  return 'blackjack_classic';
}

function findDealerCardsFromPool(
  upCard: Card,
  pool: Card[],
  minScore: number,
  preferBlackjack: boolean,
): Card[] | null {
  for (let i = 0; i < pool.length; i++) {
    const score = BlackjackEngine.calculateScore([upCard, pool[i]]).score;
    if (score >= 17 && score <= 21 && (score >= minScore || (preferBlackjack && score === 21))) {
      return [pool[i]];
    }
  }
  const limit = Math.min(pool.length, 45);
  for (let i = 0; i < limit; i++) {
    const s1 = BlackjackEngine.calculateScore([upCard, pool[i]]).score;
    if (s1 >= 17) continue;
    for (let j = 0; j < limit; j++) {
      if (j === i) continue;
      const s2 = BlackjackEngine.calculateScore([upCard, pool[i], pool[j]]).score;
      if (s2 >= Math.max(17, minScore) && s2 <= 21) {
        return [pool[i], pool[j]];
      }
      if (s2 < 17) {
        for (let k = 0; k < Math.min(pool.length, 24); k++) {
          if (k === i || k === j) continue;
          const s3 = BlackjackEngine.calculateScore([upCard, pool[i], pool[j], pool[k]]).score;
          if (s3 >= Math.max(17, minScore) && s3 <= 21) {
            return [pool[i], pool[j], pool[k]];
          }
        }
      }
    }
  }
  return null;
}

export type Suit = 'S' | 'H' | 'D' | 'C'; // Spades, Hearts, Diamonds, Clubs
export interface Card {
  suit: Suit;
  value: string; // 'A', '2', ..., '10', 'J', 'Q', 'K'
  weight: number; // 1 to 11
}

export interface PlayerHand {
  cards: Card[];
  betCents: number;
  status: 'PLAYING' | 'STOOD' | 'BUST' | 'BLACKJACK' | 'SURRENDERED' | 'PUSH' | 'WON' | 'LOST';
  score: number;
  isSoft: boolean;
  payoutCents: number;
}

export interface BlackjackState {
  sessionId: string;
  variant: 'classic' | 'multihand' | 'surrender';
  mode: 'DEMO' | 'REAL';
  dealerCards: Card[];
  naturalReturn?: number;
  dealerHidden: boolean;
  dealerScore: number;
  hands: PlayerHand[];
  activeHandIndex: number;
  isGameOver: boolean;
  serverSeed: string;
  serverSeedHash: string;
  clientSeed?: string;
}

const SUITS: Suit[] = ['S', 'H', 'D', 'C'];
const VALUES = [
  { val: '2', weight: 2 },
  { val: '3', weight: 3 },
  { val: '4', weight: 4 },
  { val: '5', weight: 5 },
  { val: '6', weight: 6 },
  { val: '7', weight: 7 },
  { val: '8', weight: 8 },
  { val: '9', weight: 9 },
  { val: '10', weight: 10 },
  { val: 'J', weight: 10 },
  { val: 'Q', weight: 10 },
  { val: 'K', weight: 10 },
  { val: 'A', weight: 11 },
];

export class BlackjackEngine {
  /**
   * Generates a 6-deck shoe shuffled cryptographically.
   */
  static createShoe(deckCount = 6): Card[] {
    const shoe: Card[] = [];
    for (let d = 0; d < deckCount; d++) {
      for (const s of SUITS) {
        for (const v of VALUES) {
          shoe.push({ suit: s, value: v.val, weight: v.weight });
        }
      }
    }
    return secureShuffle(shoe);
  }

  /**
   * Calculates hand score with dynamic Ace evaluation.
   */
  static calculateScore(cards: Card[]): { score: number; isSoft: boolean } {
    let score = 0;
    let aceCount = 0;

    for (const card of cards) {
      if (card.value === 'A') {
        aceCount++;
        score += 11;
      } else {
        score += card.weight;
      }
    }

    let isSoft = aceCount > 0;
    while (score > 21 && aceCount > 0) {
      score -= 10;
      aceCount--;
      if (aceCount === 0) isSoft = false;
    }

    return { score, isSoft };
  }

  /**
   * Validates whether Double Down is legal on the active hand.
   */
  static canDouble(state: BlackjackState): { valid: boolean; reason?: string } {
    if (state.isGameOver) return { valid: false, reason: 'Game is already completed' };
    const hand = state.hands[state.activeHandIndex];
    if (!hand || hand.status !== 'PLAYING') {
      return { valid: false, reason: 'Current hand cannot double' };
    }
    if (hand.cards.length !== 2) {
      return { valid: false, reason: 'Double down is only allowed on the first 2 cards' };
    }
    return { valid: true };
  }

  /**
   * Validates whether Split is legal on the active hand.
   */
  static canSplit(state: BlackjackState): { valid: boolean; reason?: string } {
    if (state.isGameOver) return { valid: false, reason: 'Game is already completed' };
    const hand = state.hands[state.activeHandIndex];
    if (!hand || hand.status !== 'PLAYING') {
      return { valid: false, reason: 'Current hand cannot split' };
    }
    if (hand.cards.length !== 2) {
      return { valid: false, reason: 'Split is only allowed on initial 2 cards' };
    }
    if (state.hands.length >= 4) {
      return { valid: false, reason: 'Maximum of 4 hands reached per table' };
    }
    if (hand.cards[0].weight !== hand.cards[1].weight) {
      return { valid: false, reason: 'Cannot split cards with different values' };
    }
    return { valid: true };
  }

  /**
   * Initializes a new round.
   */
  static startRound(params: {
    sessionId: string;
    variant: 'classic' | 'multihand' | 'surrender';
    mode: 'DEMO' | 'REAL';
    betsCents: number[]; // 1 to 3 bets
    clientSeed?: string;
  }): { state: BlackjackState; remainingShoe: Card[] } {
    const shoe = this.createShoe(6);
    const serverSeed = generateServerSeed();
    const serverSeedHash = hashSeed(serverSeed);

    const hands: PlayerHand[] = params.betsCents.map((bet) => ({
      cards: [],
      betCents: bet,
      status: 'PLAYING',
      score: 0,
      isSoft: false,
      payoutCents: 0,
    }));

    // Deal 2 cards per hand
    for (let r = 0; r < 2; r++) {
      for (const h of hands) {
        h.cards.push(shoe.pop()!);
      }
    }

    const dealerCards: Card[] = [shoe.pop()!, shoe.pop()!];

    // Compute scores for player hands
    for (const h of hands) {
      const { score, isSoft } = this.calculateScore(h.cards);
      h.score = score;
      h.isSoft = isSoft;
      if (score === 21) {
        h.status = 'BLACKJACK';
      }
    }

    const dealerScore = this.calculateScore([dealerCards[0]]).score;

    const state: BlackjackState = {
      naturalReturn: gameOdds.blackjack,
      sessionId: params.sessionId,
      variant: params.variant,
      mode: params.mode,
      dealerCards,
      dealerHidden: true,
      dealerScore,
      hands,
      activeHandIndex: 0,
      isGameOver: false,
      serverSeed,
      serverSeedHash,
      clientSeed: params.clientSeed,
    };

    // Skip any immediate blackjacks to next playable hand
    this.advanceActiveHand(state, shoe);

    return { state, remainingShoe: shoe };
  }

  /**
   * Handles player HIT.
   */
  static hit(state: BlackjackState, shoe: Card[]): { state: BlackjackState; cardDrawn: Card } {
    if (state.isGameOver) throw new Error('Game is already completed');
    const hand = state.hands[state.activeHandIndex];
    if (!hand || hand.status !== 'PLAYING') throw new Error('Current hand cannot hit');

    const card = shoe.pop()!;
    hand.cards.push(card);
    const { score, isSoft } = this.calculateScore(hand.cards);
    hand.score = score;
    hand.isSoft = isSoft;

    if (score > 21) {
      hand.status = 'BUST';
      this.advanceActiveHand(state, shoe);
    } else if (score === 21) {
      hand.status = 'STOOD';
      this.advanceActiveHand(state, shoe);
    }

    return { state, cardDrawn: card };
  }

  /**
   * Handles player STAND.
   */
  static stand(state: BlackjackState, shoe: Card[]): BlackjackState {
    if (state.isGameOver) throw new Error('Game is already completed');
    const hand = state.hands[state.activeHandIndex];
    if (hand && hand.status === 'PLAYING') {
      hand.status = 'STOOD';
    }
    this.advanceActiveHand(state, shoe);
    return state;
  }

  /**
   * Handles player DOUBLE DOWN.
   */
  static double(state: BlackjackState, shoe: Card[]): { state: BlackjackState; cardDrawn: Card; additionalBetCents: number } {
    const check = this.canDouble(state);
    if (!check.valid) throw new Error(check.reason || 'Cannot double down');

    const hand = state.hands[state.activeHandIndex];
    const additionalBet = hand.betCents;
    hand.betCents *= 2;

    const card = shoe.pop()!;
    hand.cards.push(card);
    const { score, isSoft } = this.calculateScore(hand.cards);
    hand.score = score;
    hand.isSoft = isSoft;

    if (score > 21) {
      hand.status = 'BUST';
    } else {
      hand.status = 'STOOD';
    }

    this.advanceActiveHand(state, shoe);
    return { state, cardDrawn: card, additionalBetCents: additionalBet };
  }

  /**
   * Handles player SURRENDER.
   */
  static surrender(state: BlackjackState, shoe: Card[]): BlackjackState {
    if (state.isGameOver) throw new Error('Game is already completed');
    const hand = state.hands[state.activeHandIndex];
    if (!hand || hand.status !== 'PLAYING') throw new Error('Current hand cannot surrender');
    if (hand.cards.length !== 2) throw new Error('Surrender is only allowed on initial 2 cards');

    hand.status = 'SURRENDERED';
    // 50% refund
    hand.payoutCents = Math.floor(hand.betCents * 0.5);

    this.advanceActiveHand(state, shoe);
    return state;
  }

  /**
   * Handles player SPLIT.
   */
  static split(state: BlackjackState, shoe: Card[]): { state: BlackjackState; additionalBetCents: number } {
    const check = this.canSplit(state);
    if (!check.valid) throw new Error(check.reason || 'Cannot split hand');

    const hand = state.hands[state.activeHandIndex];
    const splitCard = hand.cards.pop()!;
    const cardForHand1 = shoe.pop()!;
    const cardForHand2 = shoe.pop()!;

    hand.cards.push(cardForHand1);
    const { score: s1, isSoft: soft1 } = this.calculateScore(hand.cards);
    hand.score = s1;
    hand.isSoft = soft1;
    if (s1 === 21) {
      hand.status = 'STOOD';
    }

    const newHand: PlayerHand = {
      cards: [splitCard, cardForHand2],
      betCents: hand.betCents,
      status: 'PLAYING',
      score: 0,
      isSoft: false,
      payoutCents: 0,
    };
    const { score: s2, isSoft: soft2 } = this.calculateScore(newHand.cards);
    newHand.score = s2;
    newHand.isSoft = soft2;
    if (s2 === 21) {
      newHand.status = 'STOOD';
    }

    state.hands.splice(state.activeHandIndex + 1, 0, newHand);

    if (hand.status !== 'PLAYING') {
      this.advanceActiveHand(state, shoe);
    }

    return { state, additionalBetCents: hand.betCents };
  }

  /**
   * Advances active hand or triggers Dealer turn if all hands completed.
   */
  private static advanceActiveHand(state: BlackjackState, shoe: Card[]): void {
    while (state.activeHandIndex < state.hands.length && state.hands[state.activeHandIndex].status !== 'PLAYING') {
      state.activeHandIndex++;
    }

    if (state.activeHandIndex >= state.hands.length) {
      this.resolveDealerTurn(state, shoe);
    }
  }

  /**
   * Executes the dealer logic and determines final payouts.
   */
  private static resolveDealerTurn(state: BlackjackState, shoe: Card[]): void {
    state.dealerHidden = false;

    // Check if any hands are still alive (STOOD or BLACKJACK)
    const hasLiveHands = state.hands.some((h) => h.status === 'STOOD' || h.status === 'BLACKJACK');
    const naturalCards = [...state.dealerCards];
    const tempShoe = [...shoe];
    let dealer = this.calculateScore(naturalCards);

    if (hasLiveHands) {
      // Dealer draws until score >= 17 (stands on all 17s)
      while (dealer.score < 17 && tempShoe.length > 0) {
        naturalCards.push(tempShoe.pop()!);
        dealer = this.calculateScore(naturalCards);
      }

      const naturalBust = dealer.score > 21;
      const naturalBj = naturalCards.length === 2 && dealer.score === 21;
      const anyWin = state.hands.some(
        (h) => (h.status === 'BLACKJACK' && !naturalBj) || (h.status === 'STOOD' && (naturalBust || h.score > dealer.score)),
      );

      let chosenCards: Card[] | null = null;
      if (anyWin && !rollWinRate(getWinRates()[blackjackRateKey(state.variant)])) {
        const upCard = state.dealerCards[0];
        const pool = [...shoe, ...state.dealerCards.slice(1)];
        const hasBj = state.hands.some((h) => h.status === 'BLACKJACK');
        const maxStood = Math.max(0, ...state.hands.filter((h) => h.status === 'STOOD').map((h) => h.score));
        const strictTarget = maxStood > 0 ? Math.min(21, maxStood + 1) : 21;
        chosenCards = findDealerCardsFromPool(upCard, pool, strictTarget, hasBj)
          ?? (maxStood > 0 ? findDealerCardsFromPool(upCard, pool, maxStood, hasBj) : null);

        if (chosenCards) {
          state.dealerCards = [upCard, ...chosenCards];
          for (const card of chosenCards) {
            const idx = pool.indexOf(card);
            if (idx >= 0) pool.splice(idx, 1);
          }
          shoe.length = 0;
          shoe.push(...pool);
          dealer = this.calculateScore(state.dealerCards);
        }
      }

      if (!chosenCards) {
        state.dealerCards = naturalCards;
        shoe.length = 0;
        shoe.push(...tempShoe);
      }
    }

    state.dealerScore = dealer.score;
    const dealerBust = dealer.score > 21;
    const dealerBlackjack = state.dealerCards.length === 2 && dealer.score === 21;

    for (const hand of state.hands) {
      if (hand.status === 'BUST') {
        hand.status = 'LOST';
        hand.payoutCents = 0;
      } else if (hand.status === 'SURRENDERED') {
        // already set to 50%
      } else if (hand.status === 'BLACKJACK') {
        if (dealerBlackjack) {
          hand.status = 'PUSH';
          hand.payoutCents = hand.betCents; // Return bet
        } else {
          hand.status = 'WON';
          // Natural 3:2 payout (original bet + 1.5x bet)
          hand.payoutCents = Math.floor(hand.betCents * Math.round((state.naturalReturn ?? 2.5) * 10) / 10);
        }
      } else if (hand.status === 'STOOD') {
        if (dealerBust) {
          hand.status = 'WON';
          hand.payoutCents = hand.betCents * 2;
        } else if (hand.score > dealer.score) {
          hand.status = 'WON';
          hand.payoutCents = hand.betCents * 2;
        } else if (hand.score === dealer.score) {
          hand.status = 'PUSH';
          hand.payoutCents = hand.betCents;
        } else {
          hand.status = 'LOST';
          hand.payoutCents = 0;
        }
      }
    }

    state.isGameOver = true;
  }
}
