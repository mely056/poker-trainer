import { type Card, fullDeck } from './cards';
import { evaluate } from './evaluator';
import { handClass, handClassIndex } from './handClass';
import { PREFLOP_EQUITY } from './preflopEquity';

/**
 * Chance to win at showdown.
 * - Heads up (one opponent) after the flop: EXACT, by checking every opponent hand and every run-out.
 * - Heads up preflop vs a random hand: from a precomputed table (10 million deals per starting hand).
 * - Everything else: Monte Carlo simulation, with the 95% margin of error reported.
 *
 * Opponents can be given a "range": a weight per starting-hand class (0..1) for how likely
 * they are to hold it, based on how they have bet. Undefined means any two cards.
 */

export type Range = Float64Array | undefined; // 169 weights indexed by handClassIndex

export interface EquityResult {
  /** Win + share of ties, 0..1. */
  equity: number;
  win: number;
  tie: number;
  /** True when every possibility was counted (no sampling). */
  exact: boolean;
  /** 95% margin of error (0 when exact). */
  margin: number;
  /** How it was worked out, for display. */
  method: 'exact' | 'table' | 'simulation';
  samples: number;
}

export function equity(hole: Card[], board: Card[], ranges: Range[], samples = 300_000, rng: () => number = Math.random): EquityResult {
  const opponents = ranges.length;
  if (opponents === 1 && board.length >= 3) return exactHeadsUp(hole, board, ranges[0]);
  if (opponents === 1 && board.length === 0 && !ranges[0]) {
    const p = PREFLOP_EQUITY[handClass(hole[0], hole[1])];
    if (p !== undefined) return { equity: p, win: p, tie: 0, exact: false, margin: TABLE_MARGIN, method: 'table', samples: TABLE_SAMPLES };
  }
  return simulate(hole, board, ranges, samples, rng);
}

export const TABLE_SAMPLES = 10_000_000;
export const TABLE_MARGIN = 1.96 * Math.sqrt(0.25 / TABLE_SAMPLES); // worst case, ~0.03%

export function exactHeadsUp(hole: Card[], board: Card[], range?: Range): EquityResult {
  const used = new Set([...hole, ...board]);
  const rest = fullDeck().filter((c) => !used.has(c));
  const need = 5 - board.length;
  const me = new Int32Array(7);
  const opp = new Int32Array(7);
  me[0] = hole[0];
  me[1] = hole[1];
  for (let i = 0; i < board.length; i++) me[2 + i] = opp[2 + i] = board[i];

  // Precompute opponent hand weights.
  const n = rest.length;
  const w = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) w[i * n + j] = range ? range[handClassIndex(rest[i], rest[j])] : 1;

  let win = 0;
  let tie = 0;
  let total = 0;
  const taken = new Uint8Array(n);
  const runIdx = new Int32Array(need);
  for (let i = 0; i < need; i++) runIdx[i] = i;

  while (true) {
    for (let k = 0; k < need; k++) {
      taken[runIdx[k]] = 1;
      me[2 + board.length + k] = opp[2 + board.length + k] = rest[runIdx[k]];
    }
    const mine = evaluate(me, 7);
    for (let i = 0; i < n; i++) {
      if (taken[i]) continue;
      opp[0] = rest[i];
      for (let j = i + 1; j < n; j++) {
        if (taken[j]) continue;
        const wt = w[i * n + j];
        if (wt === 0) continue;
        opp[1] = rest[j];
        const theirs = evaluate(opp, 7);
        total += wt;
        if (mine > theirs) win += wt;
        else if (mine === theirs) tie += wt;
      }
    }
    for (let k = 0; k < need; k++) taken[runIdx[k]] = 0;
    if (need === 0) break;
    let k = need - 1;
    while (k >= 0 && runIdx[k] === n - need + k) k--;
    if (k < 0) break;
    runIdx[k]++;
    for (let m = k + 1; m < need; m++) runIdx[m] = runIdx[m - 1] + 1;
  }
  const W = win / total;
  const T = tie / total / 2;
  return { equity: W + T, win: W, tie: T, exact: true, margin: 0, method: 'exact', samples: 0 };
}

export function simulate(hole: Card[], board: Card[], ranges: Range[], samples: number, rng: () => number = Math.random): EquityResult {
  const used = new Set([...hole, ...board]);
  const deck = fullDeck().filter((c) => !used.has(c));
  const needBoard = 5 - board.length;
  const me = new Int32Array(7);
  const opp = new Int32Array(7);
  const full = new Int32Array(5);
  const oppCards = new Int32Array(ranges.length * 2);
  let win = 0;
  let tie = 0;
  let sumSq = 0;
  const L = deck.length;
  const tables = ranges.map((r) => cumulative(r ?? UNIFORM));
  const inUse = new Uint8Array(52);
  const blocked = new Uint8Array(52);
  for (const c of used) blocked[c] = 1;

  for (let s = 0; s < samples; s++) {
    let top = 0; // cards [0, top) of deck are dealt this sample
    const draw = () => {
      const j = top + Math.floor(rng() * (L - top));
      const t = deck[top];
      deck[top] = deck[j];
      deck[j] = t;
      return deck[top++];
    };
    // Deal every opponent a hand drawn by weight from their range (uniform if none). If two
    // hands share a card, redeal them all: that gives exactly the right joint probabilities.
    for (let tries = 0; ; tries++) {
      inUse.fill(0);
      let ok = true;
      for (let o = 0; o < ranges.length && ok; o++) {
        const k = pickWeighted(tables[o], rng());
        const a = COMBO_A[k];
        const b = COMBO_B[k];
        if (blocked[a] || blocked[b] || inUse[a] || inUse[b]) ok = false;
        inUse[a] = inUse[b] = 1;
        oppCards[o * 2] = a;
        oppCards[o * 2 + 1] = b;
      }
      if (ok) break;
      if (tries > 100000) throw new Error('Could not deal hands from these ranges');
    }
    // Move cards held by ranged opponents out of the deck for this sample.
    for (let i = top; i < L; i++) {
      if (inUse[deck[i]]) {
        const t2 = deck[top];
        deck[top] = deck[i];
        deck[i] = t2;
        top++;
      }
    }
    for (let i = 0; i < board.length; i++) full[i] = board[i];
    for (let i = 0; i < needBoard; i++) full[board.length + i] = draw();
    me[0] = hole[0];
    me[1] = hole[1];
    me.set(full, 2);
    const mine = evaluate(me, 7);
    let best = 0;
    let bestCount = 0;
    opp.set(full, 2);
    for (let o = 0; o < ranges.length; o++) {
      opp[0] = oppCards[o * 2];
      opp[1] = oppCards[o * 2 + 1];
      const sc = evaluate(opp, 7);
      if (sc > best) {
        best = sc;
        bestCount = 1;
      } else if (sc === best) bestCount++;
    }
    let v = 0;
    if (mine > best) {
      win++;
      v = 1;
    } else if (mine === best) {
      v = 1 / (bestCount + 1);
      tie += v;
    }
    sumSq += v * v;
  }
  const eq = (win + tie) / samples;
  const variance = Math.max(0, sumSq / samples - eq * eq);
  return {
    equity: eq,
    win: win / samples,
    tie: tie / samples,
    exact: false,
    margin: 1.96 * Math.sqrt(variance / samples),
    method: 'simulation',
    samples,
  };
}

const UNIFORM = new Float64Array(169).fill(1);

// All 1,326 two-card combos, and their class index, for weighted dealing.
const COMBO_A = new Int32Array(1326);
const COMBO_B = new Int32Array(1326);
const COMBO_CLASS = new Int32Array(1326);
{
  let k = 0;
  for (let a = 0; a < 52; a++)
    for (let b = a + 1; b < 52; b++) {
      COMBO_A[k] = a;
      COMBO_B[k] = b;
      COMBO_CLASS[k] = handClassIndex(a, b);
      k++;
    }
}

function cumulative(r: Float64Array): Float64Array {
  const c = new Float64Array(1326);
  let acc = 0;
  for (let k = 0; k < 1326; k++) {
    acc += r[COMBO_CLASS[k]];
    c[k] = acc;
  }
  return c;
}

function pickWeighted(cum: Float64Array, u: number): number {
  const x = u * cum[cum.length - 1];
  let lo = 0;
  let hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] > x) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}
