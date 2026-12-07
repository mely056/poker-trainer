export type Move = 'Fold' | 'Check' | 'Call' | 'Raise';

export interface AdviceInput {
  /** Chance to win (win + share of ties), 0..1. */
  equity: number;
  /** Opponents still in the hand. */
  opponents: number;
  /** Chips you must put in to continue (0 if you can check). */
  toCall: number;
  /** Chips already in the pot, including all bets this street. */
  pot: number;
}

export interface Advice {
  move: Move;
  reason: string;
  /** Equity you need to call profitably (pot odds), 0..1. */
  needed: number;
}

const pct = (p: number) => `${Math.round(p * 100)}%`;

/**
 * Suggest a move from your chance to win and the price you're being offered.
 * - Raise when you are a clear favourite (well above your fair share of the pot).
 * - Call when your chance to win beats the pot odds.
 * - Fold when calling costs more than it is worth on average.
 */
export function suggestMove({ equity, opponents, toCall, pot }: AdviceInput): Advice {
  const opp = Math.max(1, opponents);
  const fair = 1 / (opp + 1);
  // "Strong": 62% heads up, 50% vs 2, 44% vs 3, 40% vs 4...
  const strong = fair + (1 - fair) * 0.25;
  const needed = toCall > 0 ? toCall / (pot + toCall) : 0;
  const vs = `vs ${opp} ${opp === 1 ? 'player' : 'players'}`;

  if (toCall <= 0) {
    if (equity >= strong) return { move: 'Raise', needed, reason: `You win ${pct(equity)} ${vs}, well above your fair share (${pct(fair)}). Bet for value.` };
    return { move: 'Check', needed, reason: `You win ${pct(equity)} ${vs}. Checking is free, so see the next card.` };
  }
  if (equity >= strong && equity > needed) {
    return { move: 'Raise', needed, reason: `You win ${pct(equity)} ${vs}. You're a favourite, so raise to build the pot.` };
  }
  if (equity >= needed) {
    return { move: 'Call', needed, reason: `Calling ${toCall} to win ${pot + toCall} needs ${pct(needed)}. You win ${pct(equity)}, so the call pays off.` };
  }
  return { move: 'Fold', needed, reason: `Calling ${toCall} to win ${pot + toCall} needs ${pct(needed)}, but you only win ${pct(equity)}.` };
}
