import { type Card, fullDeck } from './cards';
import { evaluate } from './evaluator';
import { handClassIndex } from './handClass';
import type { Range } from './equity';

/**
 * Bet sizing.
 *
 * After the flop the size is chosen by expected value. For every hand the opponent could hold
 * (weighted by their range) we work out, exactly, your chance to beat that hand by the river.
 * The opponent can't see your cards, so they are assumed to call when their hand is strong enough
 * against your range (the hands you could have, given how you've bet) to justify the price, and
 * fold otherwise. Each candidate size then has an exact
 * average result:
 *
 *   EV(bet) = P(fold) × pot  +  Σ over calling hands  w × [ eq × (pot + yours + theirs) − yours ]
 *
 * and the size with the highest EV wins (from 33% to 100% of the pot). This ignores later
 * betting rounds and re-raises.
 *
 * Before the flop, standard sizes are used (open to 2.5 big blinds plus 1 per caller; re-raise
 * to 3× the raise), because the exact calculation would need millions of run-outs per hand.
 */

export interface HandVsCombo {
  /** Weight of each opponent combo (0 = not in range / blocked). Indexed by combo id 0..1325. */
  weight: Float64Array;
  /** Your equity against each combo (win + half ties). */
  eq: Float64Array;
  /**
   * How strong each opponent combo looks FROM THEIR SIDE: its average chance to beat a hand
   * from your range. The opponent can't see your cards, so they decide on this, not on `eq`.
   */
  oppStrength: Float64Array;
}

// Combo ids for all 1,326 two-card hands.
const CA = new Int32Array(1326);
const CB = new Int32Array(1326);
const COMBO_ID = new Int32Array(52 * 52).fill(-1);
{
  let k = 0;
  for (let a = 0; a < 52; a++)
    for (let b = a + 1; b < 52; b++) {
      CA[k] = a;
      CB[k] = b;
      COMBO_ID[a * 52 + b] = k;
      k++;
    }
}

/** Exact equity of `hole` against every possible opponent hand, over every run-out. */
export function equityVsEachHand(hole: Card[], board: Card[], range: Range, heroRange?: Range): HandVsCombo {
  if (board.length < 3) throw new Error('Needs a flop');
  const used = new Set([...hole, ...board]);
  const rest = fullDeck().filter((c) => !used.has(c));
  const n = rest.length;
  const need = 5 - board.length;
  const weight = new Float64Array(1326);
  const got = new Float64Array(1326);
  const cnt = new Float64Array(1326);
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const a = rest[i];
      const b = rest[j];
      weight[COMBO_ID[a * 52 + b]] = range ? range[handClassIndex(a, b)] : 1;
    }

  // Weight of each combo as one of YOUR possible hands, from the opponent's point of view.
  const heroW = new Float64Array(1326);
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) heroW[COMBO_ID[rest[i] * 52 + rest[j]]] = heroRange ? heroRange[handClassIndex(rest[i], rest[j])] : 1;
  const strengthSum = new Float64Array(1326);
  const strengthCnt = new Float64Array(1326);
  const ids = new Int32Array(1326);
  const scores = new Float64Array(1326);
  const order: number[] = [];

  const me = new Int32Array(7);
  const opp = new Int32Array(7);
  me[0] = hole[0];
  me[1] = hole[1];
  for (let i = 0; i < board.length; i++) me[2 + i] = opp[2 + i] = board[i];
  const taken = new Uint8Array(n);
  const idx = new Int32Array(need);
  for (let i = 0; i < need; i++) idx[i] = i;
  while (true) {
    for (let k = 0; k < need; k++) {
      taken[idx[k]] = 1;
      me[2 + board.length + k] = opp[2 + board.length + k] = rest[idx[k]];
    }
    const mine = evaluate(me, 7);
    // Score every two-card hand on this run-out.
    let m = 0;
    for (let i = 0; i < n; i++) {
      if (taken[i]) continue;
      opp[0] = rest[i];
      for (let j = i + 1; j < n; j++) {
        if (taken[j]) continue;
        const id = COMBO_ID[rest[i] * 52 + rest[j]];
        if (weight[id] === 0 && heroW[id] === 0) continue;
        opp[1] = rest[j];
        const theirs = evaluate(opp, 7);
        ids[m] = id;
        scores[m] = theirs;
        m++;
        if (weight[id] === 0) continue;
        cnt[id]++;
        if (mine > theirs) got[id] += 1;
        else if (mine === theirs) got[id] += 0.5;
      }
    }
    // Opponent's view: fraction of your range each of their hands beats on this run-out.
    order.length = m;
    for (let i = 0; i < m; i++) order[i] = i;
    order.sort((a, b) => scores[a] - scores[b]);
    let totalW = 0;
    for (let i = 0; i < m; i++) totalW += heroW[ids[i]];
    let below = 0;
    for (let i = 0; i < m; ) {
      let j = i;
      let tieW = 0;
      while (j < m && scores[order[j]] === scores[order[i]]) tieW += heroW[ids[order[j++]]];
      for (let t = i; t < j; t++) {
        const id = ids[order[t]];
        if (weight[id] === 0) continue;
        const self = heroW[id];
        const denom = totalW - self;
        if (denom > 0) {
          strengthSum[id] += (below + (tieW - self) / 2) / denom;
          strengthCnt[id]++;
        }
      }
      below += tieW;
      i = j;
    }
    for (let k = 0; k < need; k++) taken[idx[k]] = 0;
    if (need === 0) break;
    let k = need - 1;
    while (k >= 0 && idx[k] === n - need + k) k--;
    if (k < 0) break;
    idx[k]++;
    for (let m = k + 1; m < need; m++) idx[m] = idx[m - 1] + 1;
  }
  const eq = new Float64Array(1326);
  const oppStrength = new Float64Array(1326);
  for (let k = 0; k < 1326; k++) {
    if (cnt[k] > 0) eq[k] = got[k] / cnt[k];
    if (strengthCnt[k] > 0) oppStrength[k] = strengthSum[k] / strengthCnt[k];
  }
  return { weight, eq, oppStrength };
}

export interface Spot {
  /** All chips in the pot right now, including bets this street. */
  pot: number;
  /** Your bet this street so far. */
  myBet: number;
  /** The bet you face this street (the highest bet). */
  currentBet: number;
  /** Smallest and largest legal "raise to" totals. */
  minRaiseTo: number;
  maxRaiseTo: number;
  bigBlind: number;
  /** Players who voluntarily called this street before you (for preflop sizing). */
  callers?: number;
}

export interface SizeOption {
  /** Total bet this street ("raise to"). */
  to: number;
  /** Average chips gained vs folding right now. */
  ev: number;
  /** Chance the opponent folds. */
  foldChance: number;
}

/**
 * EV of betting/raising to `to` against one opponent described by `data`, relative to folding now.
 * `theirBet` is what that opponent already has in this street.
 */
export function raiseEV(data: HandVsCombo, spot: Spot, to: number, theirBet = spot.currentBet): SizeOption {
  const yours = to - spot.myBet;
  const theirs = to - theirBet;
  const finalPot = spot.pot + yours + theirs;
  const odds = theirs / finalPot; // what the opponent needs to call
  let total = 0;
  let foldW = 0;
  let ev = 0;
  for (let k = 0; k < 1326; k++) {
    const w = data.weight[k];
    if (w === 0) continue;
    total += w;
    const myEq = data.eq[k];
    // They call when their hand is strong enough against your range to justify the price.
    if (data.oppStrength[k] >= odds) ev += w * (myEq * finalPot - yours);
    else {
      foldW += w;
      ev += w * spot.pot;
    }
  }
  return { to, ev: ev / total, foldChance: foldW / total };
}

/**
 * Candidate sizes: 33%-100% of the pot after calling, plus the min-raise, all legal.
 * All-in is only offered when it is no more than the pot. Bigger overbets are left out: the
 * fold/call model assumes the opponent judges your range the same at every size, which makes
 * huge bets look better than they really are.
 */
export function candidateSizes(spot: Spot): number[] {
  const toCall = spot.currentBet - spot.myBet;
  const potAfterCall = spot.pot + toCall;
  const maxBySize = spot.currentBet + potAfterCall;
  const set = new Set<number>([spot.minRaiseTo]);
  if (spot.maxRaiseTo <= maxBySize) set.add(spot.maxRaiseTo);
  for (const f of [0.33, 0.5, 0.66, 0.75, 1]) {
    const to = Math.round(spot.currentBet + potAfterCall * f);
    if (to >= spot.minRaiseTo && to <= spot.maxRaiseTo) set.add(to);
  }
  return [...set].filter((t) => t >= spot.minRaiseTo && t <= spot.maxRaiseTo).sort((a, b) => a - b);
}

/** Best size against one opponent after the flop, by exact EV. */
export function bestRaise(data: HandVsCombo, spot: Spot): SizeOption & { all: SizeOption[] } {
  const all = candidateSizes(spot).map((to) => raiseEV(data, spot, to));
  const best = all.reduce((a, b) => (b.ev > a.ev ? b : a));
  return { ...best, all };
}

/** Standard preflop raise size. */
export function preflopRaiseTo(spot: Spot): number {
  const bb = spot.bigBlind;
  let to: number;
  if (spot.currentBet <= bb) to = Math.round(2.5 * bb + (spot.callers ?? 0) * bb); // open raise
  else to = spot.currentBet * 3; // re-raise to 3x
  return Math.min(Math.max(to, spot.minRaiseTo), spot.maxRaiseTo);
}
