export type Move = 'Fold' | 'Check' | 'Call' | 'Raise';

export interface AdviceInput {
  /** Chance to win (win + share of ties), 0..1. */
  equity: number;
  /** 95% margin of error on equity (0 if exact). */
  margin?: number;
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
  /** Average chips won by calling compared with folding, if no more betting follows. */
  callEV: number;
  /** True when the decision is within the margin of error. */
  close: boolean;
}

const pct = (p: number) => `${(p * 100).toFixed(1)}%`;
const chips = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(1)}`;

/** "Strong" line: 62.5% heads up, 50% vs 2, 43.8% vs 3, 40% vs 4. */
export const strongLine = (opponents: number) => {
  const fair = 1 / (Math.max(1, opponents) + 1);
  return fair + (1 - fair) * 0.25;
};

/**
 * Suggest a move.
 * Calling: exact expected value. Calling `toCall` into `pot` wins `pot + toCall` with chance
 * `equity`, so EV(call) = equity × (pot + toCall) − toCall. Call when that is ≥ 0, i.e. when
 * equity ≥ toCall / (pot + toCall) (the pot odds).
 * Raising: recommended when you are a clear favourite (well above your fair share of the pot).
 */
export function suggestMove({ equity, margin = 0, opponents, toCall, pot }: AdviceInput): Advice {
  const opp = Math.max(1, opponents);
  const fair = 1 / (opp + 1);
  const strong = strongLine(opp);
  const needed = toCall > 0 ? toCall / (pot + toCall) : 0;
  const callEV = toCall > 0 ? equity * (pot + toCall) - toCall : 0;
  const vs = `vs ${opp} ${opp === 1 ? 'player' : 'players'}`;

  if (toCall <= 0) {
    const close = Math.abs(equity - strong) <= margin;
    if (equity >= strong)
      return { move: 'Raise', needed, callEV, close, reason: `You win ${pct(equity)} ${vs}, well above your fair share (${pct(fair)}). Bet for value.` };
    return { move: 'Check', needed, callEV, close, reason: `You win ${pct(equity)} ${vs}. Not strong enough to bet (${pct(strong)}+), and checking is free.` };
  }
  const close = Math.abs(equity - needed) <= margin;
  const evText = `Calling ${toCall} to win ${pot + toCall} needs ${pct(needed)}. You win ${pct(equity)}, so calling averages ${chips(callEV)} chips.`;
  if (equity >= strong && callEV > 0) return { move: 'Raise', needed, callEV, close, reason: `${evText} You're a clear favourite, so raise.` };
  if (callEV >= 0) return { move: 'Call', needed, callEV, close, reason: evText };
  return { move: 'Fold', needed, callEV, close, reason: evText };
}
