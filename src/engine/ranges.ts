import { HAND_CLASSES, classCombos } from './handClass';
import { PREFLOP_EQUITY } from './preflopEquity';
import type { Range } from './equity';

/** Starting-hand classes from strongest to weakest (by chance to win vs a random hand). */
export const CLASSES_BY_STRENGTH = [...HAND_CLASSES].sort((a, b) => PREFLOP_EQUITY[b] - PREFLOP_EQUITY[a]);

/**
 * A range holding the strongest `fraction` of all 1,326 starting hands. Hands outside it keep
 * a small weight (`floor`) because players sometimes bluff or misplay.
 */
export function topRange(fraction: number, floor = 0.03): Float64Array {
  const w = new Float64Array(HAND_CLASSES.length).fill(floor);
  const target = fraction * 1326;
  let combos = 0;
  for (const cls of CLASSES_BY_STRENGTH) {
    if (combos >= target) break;
    w[HAND_CLASSES.indexOf(cls)] = 1;
    combos += classCombos(cls);
  }
  return w;
}

export interface BettingHistory {
  /** Bets or raises this player made this hand. */
  raises: number;
  /** Calls this player made this hand (blinds don't count). */
  calls: number;
}

/** Share of starting hands a player usually holds, given how they have bet. */
export function rangeFraction(h: BettingHistory): number {
  if (h.raises >= 2) return 0.07;
  if (h.raises === 1) return 0.18;
  if (h.calls >= 1) return 0.45;
  return 1;
}

export function rangeFor(h: BettingHistory): Range {
  const f = rangeFraction(h);
  return f >= 1 ? undefined : topRange(f);
}

export function describeRange(h: BettingHistory): string {
  const f = rangeFraction(h);
  if (f >= 1) return 'any two cards';
  return `top ${Math.round(f * 100)}% of hands`;
}
