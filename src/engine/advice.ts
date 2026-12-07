import type { Card } from './cards';
import type { EquityResult, Range } from './equity';
import { bestRaise, equityVsEachHand, preflopRaiseTo, raiseEV, candidateSizes, type Spot } from './sizing';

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

// ---------------------------------------------------------------------------
// Full advice with bet sizing (runs in the worker).

export interface SizedAdvice extends Advice {
  /** Suggested "raise to" total when the move is Raise. */
  raiseTo?: number;
  /** Raise size as a share of the pot after calling (for practice mode). */
  potFraction?: number;
  /** Chance everyone folds to the suggested raise. */
  foldChance?: number;
  /** Average chips of the suggested move vs folding now. */
  moveEV?: number;
  /** Headline, e.g. "Raise to 85", "Bet 75% of pot", "Call 20". */
  label?: string;
}

/** Practice mode has no real pot: use a 100-chip pot so sizes read as percentages. */
export const PRACTICE_SPOT: Spot = { pot: 100, myBet: 0, currentBet: 0, minRaiseTo: 1, maxRaiseTo: 1_000_000, bigBlind: 10 };

const fmt = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(1)}`;

function adviseInner(hole: Card[], board: Card[], ranges: Range[], eq: EquityResult, spot: Spot, practice = false, heroRange?: Range): SizedAdvice {
  const toCall = Math.max(0, spot.currentBet - spot.myBet);
  const base: SizedAdvice = suggestMove({ equity: eq.equity, margin: eq.margin, opponents: ranges.length, toCall, pot: spot.pot });
  const canRaise = spot.maxRaiseTo > spot.currentBet;
  const sizeText = (to: number) => {
    const frac = (to - spot.currentBet) / (spot.pot + toCall);
    return practice ? `${Math.round(frac * 100)}% of the pot` : `${to}`;
  };

  // Preflop: standard sizes.
  if (board.length < 3) {
    if (base.move !== 'Raise' || !canRaise) return base;
    const to = preflopRaiseTo(spot);
    const bbs = to / spot.bigBlind;
    return {
      ...base,
      raiseTo: to,
      reason: `${base.reason} Standard size: ${practice ? `${bbs.toFixed(1)}× the big blind` : `${to} (${bbs.toFixed(1)} big blinds)`}${
        spot.currentBet > spot.bigBlind ? ', 3× the raise' : ''
      }.`,
    };
  }

  // After the flop: choose the move with the highest exact average result.
  const datas = ranges.map((r) => equityVsEachHand(hole, board, r, heroRange));
  const options: { move: 'Fold' | 'Check' | 'Call' | 'Raise'; ev: number; to?: number; fold?: number }[] = [];
  if (toCall > 0) {
    options.push({ move: 'Fold', ev: 0 });
    options.push({ move: 'Call', ev: eq.equity * (spot.pot + toCall) - toCall });
  } else {
    options.push({ move: 'Check', ev: eq.equity * spot.pot });
  }
  if (canRaise) {
    let best: { to: number; ev: number; fold: number } | null = null;
    if (datas.length === 1) {
      const b = bestRaise(datas[0], spot);
      best = { to: b.to, ev: b.ev, fold: b.foldChance };
    } else {
      // 2+ opponents (estimate): each decides independently; if anyone calls, use your overall equity.
      for (const to of candidateSizes(spot)) {
        const folds = datas.map((d) => raiseEV(d, spot, to).foldChance);
        const allFold = folds.reduce((a, f) => a * f, 1);
        const yours = to - spot.myBet;
        const callers = folds.reduce((a, f) => a + (1 - f), 0);
        const potIfCalled = spot.pot + yours + (to - spot.currentBet) * Math.max(1, callers / Math.max(1e-9, 1 - allFold));
        const ev = allFold * spot.pot + (1 - allFold) * (eq.equity * potIfCalled - yours);
        if (!best || ev > best.ev) best = { to, ev, fold: allFold };
      }
    }
    if (best) options.push({ move: 'Raise', ev: best.ev, to: best.to, fold: best.fold });
  }
  const pick = options.reduce((a, b) => (b.ev > a.ev ? b : a));
  const alt = options.filter((o) => o !== pick).sort((a, b) => b.ev - a.ev)[0];
  const multi = datas.length > 1 ? ' (estimate with 2+ opponents)' : '';
  const word = spot.currentBet === 0 ? 'Bet' : 'Raise to';
  let reason: string;
  if (pick.move === 'Raise') {
    reason = `${word} ${sizeText(pick.to!)}: averages ${fmt(pick.ev)} chips${multi}, vs ${fmt(alt.ev)} for ${alt.move.toLowerCase()}ing. They fold ${Math.round(
      (pick.fold ?? 0) * 100,
    )}% of the time.`;
  } else if (pick.move === 'Fold') {
    reason = `${base.reason} Folding beats every alternative${multi}.`;
  } else {
    reason = `${pick.move} averages ${fmt(pick.ev)} chips${multi}${alt ? `, better than ${alt.move === 'Raise' ? `raising to ${sizeText(alt.to!)} (${fmt(alt.ev)})` : `${alt.move.toLowerCase()}ing (${fmt(alt.ev)})`}` : ''}. You win ${(
      eq.equity * 100
    ).toFixed(1)}%.`;
  }
  return {
    ...base,
    move: pick.move,
    raiseTo: pick.to,
    potFraction: pick.to !== undefined ? (pick.to - spot.currentBet) / (spot.pot + toCall) : undefined,
    foldChance: pick.fold,
    moveEV: pick.ev,
    reason,
    close: alt ? Math.abs(pick.ev - alt.ev) < Math.max(0.5, eq.margin * spot.pot) : false,
  };
}

export function adviseWithSize(hole: Card[], board: Card[], ranges: Range[], eq: EquityResult, spot: Spot, practice = false, heroRange?: Range): SizedAdvice {
  const a = adviseInner(hole, board, ranges, eq, spot, practice, heroRange);
  const toCall = Math.max(0, spot.currentBet - spot.myBet);
  let label: string = a.move;
  if (a.move === 'Raise' && a.raiseTo !== undefined) {
    const word = spot.currentBet === 0 || (board.length === 0 && practice) ? 'Bet' : 'Raise to';
    if (practice) {
      label = board.length < 3 ? `Raise to ${(a.raiseTo / spot.bigBlind).toFixed(1)}× big blind` : `Bet ${Math.round(((a.raiseTo - spot.currentBet) / (spot.pot + toCall)) * 100)}% of pot`;
    } else label = `${word} ${a.raiseTo}`;
  } else if (a.move === 'Call') label = `Call ${toCall}`;
  return { ...a, label };
}
